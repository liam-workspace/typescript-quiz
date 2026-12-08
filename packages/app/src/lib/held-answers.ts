import { AnswerQueue } from "./answerQueue.js"
import {
  FlushController,
  type FlushHttp,
  type Scheduler,
} from "./flushController.js"
import { currentSubject } from "./attempt/owner.js"
import { apiFlushHttp } from "./flushHttp.js"
import type { DrainResult } from "./held-work.js"

export interface DrainDeps {
  readonly openQueue: () => Promise<AnswerQueue>
  readonly http: FlushHttp
  readonly scheduler: Scheduler
  /** True for an attempt only this phone knows: the journal sync carries its answers. */
  readonly isLocalOnly: (attemptId: string) => Promise<boolean>
  /** The owner the local journal recorded for the attempt; null when unknown. */
  readonly journalOwner: (attemptId: string) => Promise<string | null>
  /** The signed-in learner's sub; null in dev bearer mode. */
  readonly currentSub: () => string | null
}

function browserDeps(): DrainDeps {
  return {
    openQueue: () => AnswerQueue.open(),
    http: apiFlushHttp,
    scheduler: (ms) =>
      new Promise((resolve) => {
        setTimeout(resolve, ms)
      }),
    journalOwner: async (attemptId) => {
      const { getAttemptRuntime } = await import("./attempt/runtime.js")

      return (
        (await (await getAttemptRuntime()).journal.getAttempt(attemptId))
          ?.ownerSub ?? null
      )
    },
    currentSub: currentSubject,
    isLocalOnly: async (attemptId) => {
      const { getAttemptRuntime } = await import("./attempt/runtime.js")

      return (await getAttemptRuntime()).gateway.isLocalOnly(attemptId)
    },
  }
}

/**
 * After a hold is lifted: send every answer that was kept, section by section,
 * through the same `FlushController` the runner uses (so acks, stale answers
 * and rejections are settled exactly as in a live flush). Stops at the first
 * `held` (still refused: everything stays queued). An attempt only this phone
 * holds is skipped, its answers travel in the offline journal.
 *
 * Only the signed-in learner's answers are walked (`pendingSections` is keyed
 * by `sub`): another account's queue is neither sent under this token nor
 * touched, so it is still there when that account signs back in.
 */
export async function drainHeldAnswers(
  deps: DrainDeps = browserDeps(),
): Promise<DrainResult> {
  const queue = await deps.openQueue()

  try {
    const result = { sections: 0, sent: 0, held: false }
    const done = new Set<string>()
    const me = deps.currentSub()

    for (const group of await queue.pendingSections()) {
      // eslint-disable-next-line no-await-in-loop
      const outcome = await drainGroup({ queue, deps }, group)

      done.add(`${group.attemptId}:${group.sectionId}`)

      if (outcome === "held") {
        return { ...result, held: true }
      }

      if (outcome !== "skipped") {
        result.sections += 1
        result.sent += outcome === "sent" ? group.count : 0
      }
    }

    // Answers that name no owner: sent only where the journal says they are
    // this learner's, or says nothing. Another learner's are left alone.
    for (const group of await queue.orphanSections()) {
      const key = `${group.attemptId}:${group.sectionId}`

      // eslint-disable-next-line no-await-in-loop
      const owner = await deps.journalOwner(group.attemptId).catch(() => null)

      if (done.has(key) || (owner !== null && owner !== me)) {
        continue
      }

      // eslint-disable-next-line no-await-in-loop
      const outcome = await drainGroup({ queue, deps }, group, true)

      if (outcome === "held") {
        return { ...result, held: true }
      }

      if (outcome !== "skipped") {
        result.sections += 1
        result.sent += outcome === "sent" ? group.count : 0
      }
    }

    return result
  } finally {
    void queue.close()
  }
}

type GroupOutcome = "sent" | "kept" | "held" | "skipped"

/**
 * One section through the runner's own `FlushController`. For an unowned
 * section (`orphan`) a 410 means the attempt is over: its answers are marked
 * terminal so they are not re-sent on every sign-in. A refusal of any other
 * kind (`not_your_attempt` included, which is ambiguous) keeps them queued.
 */
async function drainGroup(
  { queue, deps }: { queue: AnswerQueue; deps: DrainDeps },
  group: { attemptId: string; sectionId: string },
  orphan = false,
): Promise<GroupOutcome> {
  if (await deps.isLocalOnly(group.attemptId)) {
    return "skipped"
  }

  const seen: { status: number | null } = { status: null }
  const http: FlushHttp = {
    patch: async (url, body) => {
      const response = await deps.http.patch(url, body)

      seen.status = response.kind === "http-error" ? response.status : null

      return response
    },
  }
  const flushed = await new FlushController(
    queue,
    http,
    deps.scheduler,
  ).flushSection(
    group.attemptId,
    group.sectionId,
    `/attempts/${group.attemptId}/responses`,
  )

  if (flushed.outcome === "held") {
    return "held"
  }

  if (orphan && seen.status === 410 && !flushed.flushed) {
    for (const item of await queue.snapshotForSection(
      group.attemptId,
      group.sectionId,
    )) {
      // Only the unowned records: another account's in the same section stay.
      if (item.ownerSub === undefined || item.ownerSub === null) {
        // eslint-disable-next-line no-await-in-loop
        await queue.markTerminalRejection(item.attemptId, item.questionId)
      }
    }
  }

  return flushed.flushed ? "sent" : "kept"
}
