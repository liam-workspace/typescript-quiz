import { AnswerQueue } from "./answerQueue.js"
import {
  FlushController,
  type FlushHttp,
  type Scheduler,
} from "./flushController.js"
import { apiFlushHttp } from "./flushHttp.js"
import type { DrainResult } from "./held-work.js"

export interface DrainDeps {
  readonly openQueue: () => Promise<AnswerQueue>
  readonly http: FlushHttp
  readonly scheduler: Scheduler
  /** True for an attempt only this phone knows: the journal sync carries its answers. */
  readonly isLocalOnly: (attemptId: string) => Promise<boolean>
}

function browserDeps(): DrainDeps {
  return {
    openQueue: () => AnswerQueue.open(),
    http: apiFlushHttp,
    scheduler: (ms) =>
      new Promise((resolve) => {
        setTimeout(resolve, ms)
      }),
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
    const controller = new FlushController(queue, deps.http, deps.scheduler)
    const result = { sections: 0, sent: 0, held: false }

    for (const group of await queue.pendingSections()) {
      // eslint-disable-next-line no-await-in-loop
      if (await deps.isLocalOnly(group.attemptId)) {
        continue
      }

      // eslint-disable-next-line no-await-in-loop
      const flushed = await controller.flushSection(
        group.attemptId,
        group.sectionId,
        `/attempts/${group.attemptId}/responses`,
      )

      if (flushed.outcome === "held") {
        return { ...result, held: true }
      }

      result.sections += 1
      result.sent += flushed.flushed ? group.count : 0
    }

    return result
  } finally {
    void queue.close()
  }
}
