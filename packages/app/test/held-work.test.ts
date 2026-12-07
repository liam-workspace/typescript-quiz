import { describe, expect, it, vi } from "vitest"
import { ApiError } from "../src/lib/api-client.js"
import {
  heldAnswersModuleCount,
  resumeHeldWork,
  retryAccess,
  type HeldWorkDeps,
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
  // B6: held-answers.ts exists after it lands, so this stops failing; then
  // flip `it.fails` to `it` and replace the glob with a literal import.
  it.fails("finds exactly one held-answers module (b6 must flip this)", () => {
    expect(heldAnswersModuleCount).toBe(1)
  })
})
