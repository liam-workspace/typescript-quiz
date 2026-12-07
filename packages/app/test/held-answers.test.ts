import "fake-indexeddb/auto"
import { describe, expect, it, vi } from "vitest"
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
