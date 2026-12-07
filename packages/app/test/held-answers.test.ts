import "fake-indexeddb/auto"
import { describe, expect, it, vi } from "vitest"
import type { FlushHttp } from "../src/lib/flushController.js"
import { AnswerQueue } from "../src/lib/answerQueue.js"
import { drainHeldAnswers } from "../src/lib/held-answers.js"

const NOW = new Date("2026-12-02T09:00:00.000Z")
const answer = (attemptId: string, sectionId: string, questionId: string) => ({
  attemptId,
  sectionId,
  questionId,
  selectedChoiceIds: ["c1"],
  timeSpentMs: null,
})
const applied = (...ids: string[]) => ({
  kind: "ok" as const,
  status: 200,
  body: {
    results: ids.map((questionId) => ({
      questionId,
      status: "applied" as const,
    })),
  },
})
const as = (sub: string | null) => ({ currentSub: () => sub })

async function seeded(name: string) {
  const queue = await AnswerQueue.open(name, as("kid"))

  await queue.recordAnswer(answer("remote", "s1", "q1"), NOW)
  await queue.recordAnswer(answer("remote", "s2", "q2"), NOW)
  await queue.recordAnswer(answer("local", "s1", "q3"), NOW)

  return queue
}

describe("drainHeldAnswers", () => {
  it("sends each pending section of an attempt the server knows, and leaves a phone-only attempt to the journal", async () => {
    const queue = await seeded("pp-drain-1")
    const patch = vi
      .fn()
      .mockResolvedValueOnce(applied("q1"))
      .mockResolvedValueOnce(applied("q2"))
    const result = await drainHeldAnswers({
      openQueue: () => AnswerQueue.open("pp-drain-1", as("kid")),
      http: { patch },
      scheduler: () => Promise.resolve(),
      journalOwner: () => Promise.resolve(null),
      currentSub: () => "kid",
      isLocalOnly: (id) => Promise.resolve(id === "local"),
    })

    expect(result).toEqual({ sections: 2, sent: 2, held: false })
    expect(patch.mock.calls.map((c: unknown[]) => c[0])).toEqual([
      "/attempts/remote/responses",
      "/attempts/remote/responses",
    ])
    expect((await queue.snapshotForAttempt("remote")).length).toBe(0)
    expect((await queue.snapshotForAttempt("local")).length).toBe(1)
  })

  it("stops at the first refusal and keeps everything", async () => {
    const queue = await seeded("pp-drain-2")
    const patch = vi.fn().mockResolvedValue({
      kind: "http-error",
      status: 403,
      body: { type: "student_disabled", title: "x", status: 403 },
    })
    const result = await drainHeldAnswers({
      openQueue: () => AnswerQueue.open("pp-drain-2", as("kid")),
      http: { patch },
      scheduler: () => Promise.resolve(),
      journalOwner: () => Promise.resolve(null),
      currentSub: () => "kid",
      isLocalOnly: () => Promise.resolve(false),
    })

    expect(result).toEqual({ sections: 0, sent: 0, held: true })
    expect(patch).toHaveBeenCalledTimes(1)
    expect((await queue.snapshotForAttempt("remote")).length).toBe(2)
  })

  it("is a quiet no-op for an empty queue", async () => {
    const patch = vi.fn()

    expect(
      await drainHeldAnswers({
        openQueue: () => AnswerQueue.open("pp-drain-3", as("kid")),
        http: { patch },
        scheduler: () => Promise.resolve(),
        journalOwner: () => Promise.resolve(null),
        currentSub: () => "kid",
        isLocalOnly: () => Promise.resolve(false),
      }),
    ).toEqual({ sections: 0, sent: 0, held: false })
    expect(patch).not.toHaveBeenCalled()
  })

  it("never sends or drops learner A's answers when learner B signs in; they go out when A is back", async () => {
    const queue = await seeded("pp-drain-sub")
    const patch = vi.fn().mockResolvedValue({
      kind: "http-error",
      status: 403,
      body: { type: "not_your_attempt", title: "x", status: 403 },
    })
    const deps = (sub: string) => ({
      openQueue: () => AnswerQueue.open("pp-drain-sub", as(sub)),
      http: { patch },
      scheduler: () => Promise.resolve(),
      journalOwner: () => Promise.resolve(null),
      currentSub: () => sub,
      isLocalOnly: () => Promise.resolve(false),
    })

    expect(await drainHeldAnswers(deps("sibling"))).toEqual({
      sections: 0,
      sent: 0,
      held: false,
    })
    expect(patch).not.toHaveBeenCalled()
    expect((await queue.snapshotForAttempt("remote")).length).toBe(2)
    expect((await queue.snapshotForAttempt("local")).length).toBe(1)
    expect(await queue.terminalRejectionsForAttempt("remote")).toEqual([])

    patch.mockReset()
    patch
      .mockResolvedValueOnce(applied("q3"))
      .mockResolvedValueOnce(applied("q1"))
      .mockResolvedValueOnce(applied("q2"))
    expect(await drainHeldAnswers(deps("kid"))).toEqual({
      sections: 3,
      sent: 3,
      held: false,
    })
    expect((await queue.snapshotForAttempt("remote")).length).toBe(0)
  })
})

describe("drainHeldAnswers: answers that name no owner", () => {
  const forbidden = {
    kind: "http-error" as const,
    status: 403,
    body: { type: "not_your_attempt", title: "x", status: 403 },
  }
  const gone = {
    kind: "http-error" as const,
    status: 410,
    body: { type: "attempt_expired", title: "x", status: 410 },
  }

  async function orphans(name: string) {
    const queue = await AnswerQueue.open(name, as(null))

    await queue.recordAnswer(answer("att", "s1", "q1"), NOW)
    await queue.recordAnswer(answer("att", "s1", "q2"), NOW)

    return queue
  }

  const run = (
    name: string,
    patch: FlushHttp["patch"],
    who: { journalOwner?: string | null; me?: string | null } = {},
  ) =>
    drainHeldAnswers({
      openQueue: () =>
        AnswerQueue.open(name, as(who.me === undefined ? "kid" : who.me)),
      http: { patch },
      scheduler: () => Promise.resolve(),
      isLocalOnly: () => Promise.resolve(false),
      journalOwner: () => Promise.resolve(who.journalOwner ?? null),
      currentSub: () => (who.me === undefined ? "kid" : who.me),
    })

  it("upgrade case: sent under the current sub, acked, and no owner is written first", async () => {
    const queue = await orphans("pp-orphan-ok")
    const patch = vi.fn().mockResolvedValue(applied("q1", "q2"))

    expect(await run("pp-orphan-ok", patch)).toEqual({
      sections: 1,
      sent: 2,
      held: false,
    })
    expect(await queue.snapshotForAttempt("att")).toEqual([])
  })

  it("works with no readable sub (dev bearer mode)", async () => {
    const queue = await orphans("pp-orphan-dev")
    const patch = vi.fn().mockResolvedValue(applied("q1", "q2"))

    expect(await run("pp-orphan-dev", patch, { me: null })).toEqual({
      sections: 1,
      sent: 2,
      held: false,
    })
    expect(await queue.snapshotForAttempt("att")).toEqual([])
  })

  it("not_your_attempt: kept, unowned, one request per drain, never marked terminal", async () => {
    const queue = await orphans("pp-orphan-403")
    const patch = vi.fn().mockResolvedValue(forbidden)

    expect(await run("pp-orphan-403", patch)).toEqual({
      sections: 1,
      sent: 0,
      held: false,
    })
    expect(patch).toHaveBeenCalledTimes(1)
    const kept = await queue.snapshotForAttempt("att")

    expect(kept).toHaveLength(2)
    expect(kept.every((r) => r.ownerSub === null)).toBe(true)
    expect(await queue.terminalRejectionsForAttempt("att")).toEqual([])

    patch.mockResolvedValue(applied("q1", "q2"))
    expect(await run("pp-orphan-403", patch, { me: "owner" })).toEqual({
      sections: 1,
      sent: 2,
      held: false,
    })
  })

  it("the journal's owner decides: this learner's are sent, another's are left alone", async () => {
    const queue = await orphans("pp-orphan-journal")
    const patch = vi.fn().mockResolvedValue(applied("q1", "q2"))

    expect(
      await run("pp-orphan-journal", patch, { journalOwner: "sibling" }),
    ).toEqual({
      sections: 0,
      sent: 0,
      held: false,
    })
    expect(patch).not.toHaveBeenCalled()
    expect(await queue.snapshotForAttempt("att")).toHaveLength(2)
    expect(
      await run("pp-orphan-journal", patch, { journalOwner: "kid" }),
    ).toEqual({
      sections: 1,
      sent: 2,
      held: false,
    })
  })

  it("410: the attempt is over, so they are marked terminal and not re-sent", async () => {
    const queue = await orphans("pp-orphan-410")
    const patch = vi.fn().mockResolvedValue(gone)

    await run("pp-orphan-410", patch)
    expect(await queue.snapshotForAttempt("att")).toEqual([])
    expect((await queue.terminalRejectionsForAttempt("att")).sort()).toEqual([
      "q1",
      "q2",
    ])
    await run("pp-orphan-410", patch)
    expect(patch).toHaveBeenCalledTimes(1)
  })

  it("410 marks only the unowned records of the section, not another sub's", async () => {
    const queue = await orphans("pp-orphan-410-mixed")
    const other = await AnswerQueue.open("pp-orphan-410-mixed", as("sibling"))

    await other.recordAnswer(answer("att", "s1", "q9"), NOW)
    await run("pp-orphan-410-mixed", vi.fn().mockResolvedValue(gone))
    expect((await queue.terminalRejectionsForAttempt("att")).sort()).toEqual([
      "q1",
      "q2",
    ])
    expect(
      (await queue.snapshotForAttempt("att")).map((r) => r.questionId),
    ).toEqual(["q9"])
  })

  it.each([
    [
      "a 5xx",
      {
        kind: "http-error",
        status: 503,
        body: { type: "x", title: "x", status: 503 },
      },
    ],
    ["a network error", { kind: "network-error" }],
    [
      "a 401",
      {
        kind: "http-error",
        status: 401,
        body: { type: "unauthorized", title: "x", status: 401 },
      },
    ],
  ])(
    "%s keeps the orphans queued, unowned and unmarked",
    async (_label, response) => {
      const name = `pp-orphan-keep-${_label.replace(/\W/gu, "")}`
      const queue = await orphans(name)

      await run(name, vi.fn().mockResolvedValue(response))
      const kept = await queue.snapshotForAttempt("att")

      expect(kept).toHaveLength(2)
      expect(kept.every((r) => r.ownerSub === null)).toBe(true)
      expect(await queue.terminalRejectionsForAttempt("att")).toEqual([])
    },
  )

  it("a paused account holds the drain, answers kept", async () => {
    const queue = await orphans("pp-orphan-held")
    const patch = vi.fn().mockResolvedValue({
      kind: "http-error",
      status: 403,
      body: { type: "student_disabled", title: "x", status: 403 },
    })

    expect(await run("pp-orphan-held", patch)).toEqual({
      sections: 0,
      sent: 0,
      held: true,
    })
    expect(await queue.snapshotForAttempt("att")).toHaveLength(2)
  })
})
