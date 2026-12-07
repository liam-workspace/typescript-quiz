import "fake-indexeddb/auto"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "../src/lib/api-client.js"
import { tokenStore } from "../src/lib/tokenStore.js"
import { accessHold } from "../src/lib/access-hold.js"
import {
  hasHeldWork,
  resumeHeldWork,
  retryAccess,
  type HeldWorkDeps,
  type HeldWorkProbe,
} from "../src/lib/held-work.js"

function deps(
  over: Partial<HeldWorkDeps> = {},
): HeldWorkDeps & { order: string[] } {
  const order: string[] = []

  return {
    order,
    release: () => void order.push("release"),
    syncAll: () => {
      order.push("sync")

      return Promise.resolve()
    },
    drainQueue: () => {
      order.push("drain")

      return Promise.resolve({ sections: 1, sent: 2, held: false })
    },
    hasSession: () => true,
    establishSession: () => {
      order.push("session")

      return Promise.resolve()
    },
    startSignIn: () => {
      order.push("sign-in")

      return Promise.resolve()
    },
    onSent: vi.fn(),
    ...over,
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

vi.mock("../src/lib/held-answers.js", () => ({ drainHeldAnswers: vi.fn() }))

describe("resumeHeldWork", () => {
  it("releases the hold first, then sends the journal, then the answer queue", async () => {
    const d = deps()

    await resumeHeldWork(d)
    expect(d.order).toEqual(["release", "sync", "drain"])
    expect(d.onSent).toHaveBeenCalledWith(2)
  })

  it("keeps going when one half fails, and says nothing when nothing was sent", async () => {
    const d = deps({
      syncAll: () => Promise.reject(new Error("offline")),
      drainQueue: () => Promise.resolve({ sections: 0, sent: 0, held: false }),
    })

    await expect(resumeHeldWork(d)).resolves.toBeUndefined()
    expect(d.onSent).not.toHaveBeenCalled()
  })
})

describe("retryAccess", () => {
  it("with no session, starts a fresh sign-in", async () => {
    const d = deps({ hasSession: () => false })

    expect(await retryAccess(d)).toBe("sign-in")
    expect(d.order).toEqual(["sign-in"])
  })

  it("with a session that is let back in, restores and sends held work", async () => {
    const d = deps()

    expect(await retryAccess(d)).toBe("restored")
    expect(d.order).toEqual(["session", "release", "sync", "drain"])
  })

  it("is 'blocked' while the server still refuses, and sends nothing", async () => {
    const d = deps({
      establishSession: () =>
        Promise.reject(
          new ApiError({ type: "student_disabled", title: "x", status: 403 }),
        ),
    })

    expect(await retryAccess(d)).toBe("blocked")
    expect(d.order).toEqual([])
  })

  it("lets a network failure through so the screen can say so", async () => {
    await expect(
      retryAccess(
        deps({
          establishSession: () => Promise.reject(new TypeError("offline")),
        }),
      ),
    ).rejects.toThrow("offline")
  })
})

describe("the held-answers seam", () => {
  it("the default drainQueue reaches drainHeldAnswers through a literal import", async () => {
    const { drainHeldAnswers } = await import("../src/lib/held-answers.js")

    vi.mocked(drainHeldAnswers).mockResolvedValueOnce({
      sections: 1,
      sent: 1,
      held: false,
    })
    vi.spyOn(accessHold, "release").mockImplementation(() => undefined)

    const sync = await import("../src/lib/attempt/runtime.js")

    vi.spyOn(sync, "getAttemptRuntime").mockResolvedValue({
      sync: { syncAll: () => Promise.resolve() },
    } as never)
    await resumeHeldWork()
    expect(drainHeldAnswers).toHaveBeenCalledTimes(1)
  })
})

describe("hasHeldWork and answers that name no owner", () => {
  it("does not count them: they would show a sibling work that is not theirs", async () => {
    const { AnswerQueue } = await import("../src/lib/answerQueue.js")
    const queue = await AnswerQueue.open("pp-answer-queue", {
      currentSub: () => null,
    })

    await queue.recordAnswer(
      {
        attemptId: "a1",
        sectionId: "s1",
        questionId: "q1",
        selectedChoiceIds: ["c1"],
        timeSpentMs: null,
      },
      new Date(),
    )
    expect(await queue.orphanSections()).toHaveLength(1)
    const payload = btoa(JSON.stringify({ sub: "kid" })).replace(/=+$/u, "")

    tokenStore.set("access_token", `h.${payload}.s`)
    expect(await hasHeldWork()).toBe(false)
    tokenStore.clear()
  })
})

describe("hasHeldWork", () => {
  const attempt = (
    over: Partial<{
      attemptId: string
      ownerSub: string | null
      serverKnown: boolean
      syncError: string | null
    }> = {},
  ) => ({
    attemptId: "x",
    ownerSub: "kid",
    serverKnown: true,
    syncError: null,
    ...over,
  })
  const probe = (over: Partial<HeldWorkProbe> = {}): HeldWorkProbe => ({
    sub: () => "kid",
    attempts: () => Promise.resolve([]),
    pendingEvents: () => Promise.resolve(0),
    queuedSections: () => Promise.resolve([]),
    ...over,
  })

  it("is false with nothing unsynced, and with nobody signed in", async () => {
    expect(
      await hasHeldWork(
        probe({ attempts: () => Promise.resolve([attempt()]) }),
      ),
    ).toBe(false)
    expect(
      await hasHeldWork(
        probe({ sub: () => null, queuedSections: () => Promise.resolve([{}]) }),
      ),
    ).toBe(false)
  })

  it("counts this learner's unsynced attempt, pending events and queued (a final sync error is not held work) answers", async () => {
    expect(
      await hasHeldWork(
        probe({
          attempts: () => Promise.resolve([attempt({ serverKnown: false })]),
        }),
      ),
    ).toBe(true)
    expect(
      await hasHeldWork(
        probe({
          attempts: () => Promise.resolve([attempt({ syncError: "x" })]),
        }),
      ),
    ).toBe(false)
    expect(
      await hasHeldWork(
        probe({
          attempts: () => Promise.resolve([attempt()]),
          pendingEvents: () => Promise.resolve(2),
        }),
      ),
    ).toBe(true)
    expect(
      await hasHeldWork(probe({ queuedSections: () => Promise.resolve([{}]) })),
    ).toBe(true)
  })

  it("does not count another learner's unsynced attempt", async () => {
    expect(
      await hasHeldWork(
        probe({
          attempts: () =>
            Promise.resolve([
              attempt({
                ownerSub: "sibling",
                serverKnown: false,
                syncError: "x",
              }),
            ]),
          pendingEvents: () => Promise.resolve(3),
        }),
      ),
    ).toBe(false)
  })
})
