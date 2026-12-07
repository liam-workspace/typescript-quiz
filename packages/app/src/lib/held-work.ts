import i18n from "../i18n.js"
import { AnswerQueue } from "./answerQueue.js"
import { accessHold, holdReasonOf } from "./access-hold.js"
import { ApiError } from "./api-client.js"
import { currentSubject, isOwnedBy } from "./attempt/owner.js"
import { hasSession, startSignIn } from "./auth.js"
import { toastStore } from "./toast.js"

export interface DrainResult {
  readonly sections: number
  readonly sent: number
  readonly held: boolean
}

export interface HeldWorkDeps {
  readonly release: () => void
  readonly syncAll: () => Promise<void>
  readonly drainQueue: () => Promise<DrainResult>
  readonly hasSession: () => boolean
  readonly establishSession: () => Promise<unknown>
  readonly startSignIn: () => Promise<void>
  readonly onSent: (answers: number) => void
}

/**
 * After a successful sign-in (or a successful "Try again"): lift the hold, then
 * send everything that was kept. A request refused AGAIN simply re-holds
 * through `apiFetch`; each half is attempted even if the other fails.
 */
export async function resumeHeldWork(
  deps: HeldWorkDeps = defaultDeps(),
): Promise<void> {
  deps.release()
  await deps.syncAll().catch(() => undefined)

  const drained = await deps.drainQueue().catch(() => null)

  if (drained !== null && drained.sent > 0) {
    deps.onSent(drained.sent)
  }
}

export async function retryAccess(
  deps: HeldWorkDeps = defaultDeps(),
): Promise<"restored" | "blocked" | "sign-in"> {
  if (!deps.hasSession()) {
    await deps.startSignIn()

    return "sign-in"
  }

  try {
    await deps.establishSession()
  } catch (error) {
    if (
      error instanceof ApiError &&
      holdReasonOf(error.problem.status, error.problem) !== null
    ) {
      return "blocked"
    }

    throw error
  }

  await resumeHeldWork(deps)

  return "restored"
}

export interface HeldWorkProbe {
  /** The signed-in learner, or null. */
  readonly sub: () => string | null
  readonly attempts: () => Promise<
    ReadonlyArray<{
      attemptId: string
      ownerSub: string | null
      serverKnown: boolean
      syncError: string | null
    }>
  >
  readonly pendingEvents: (attemptId: string) => Promise<number>
  readonly queuedSections: () => Promise<readonly unknown[]>
}

function browserProbe(): HeldWorkProbe {
  return {
    sub: currentSubject,
    attempts: async () => {
      const { getAttemptRuntime } = await import("./attempt/runtime.js")

      return (await getAttemptRuntime()).journal.listAttempts()
    },
    pendingEvents: async (attemptId) => {
      const { getAttemptRuntime } = await import("./attempt/runtime.js")

      return (await getAttemptRuntime()).journal.pendingCount(attemptId)
    },
    queuedSections: async () => {
      const queue = await AnswerQueue.open()

      try {
        return await queue.pendingSections()
      } finally {
        void queue.close()
      }
    },
  }
}

/**
 * Is there anything of THIS learner on this phone that the server does not
 * have yet? Another account's work, and work already synced, do not count.
 */
export async function hasHeldWork(
  probe: HeldWorkProbe = browserProbe(),
): Promise<boolean> {
  const me = probe.sub()

  if (me === null) {
    return false
  }

  const attempts = await probe.attempts().catch(() => [])

  for (const attempt of attempts) {
    if (isOwnedBy(attempt, me)) {
      // eslint-disable-next-line no-await-in-loop
      const pending = await probe
        .pendingEvents(attempt.attemptId)
        .catch(() => 0)

      if (!attempt.serverKnown || attempt.syncError !== null || pending > 0) {
        return true
      }
    }
  }

  return (await probe.queuedSections().catch(() => [])).length > 0
}

function defaultDeps(): HeldWorkDeps {
  return {
    release: () => {
      accessHold.release()
    },
    syncAll: async () => {
      const { getAttemptRuntime } = await import("./attempt/runtime.js")

      await (await getAttemptRuntime()).sync.syncAll()
    },
    drainQueue: async () => {
      const { drainHeldAnswers } = await import("./held-answers.js")

      return drainHeldAnswers()
    },
    hasSession,
    establishSession: async () => {
      const { establishSession } = await import("./session-api.js")

      return establishSession()
    },
    startSignIn,
    onSent: () => {
      toastStore.show(i18n.t("runner:toast.accessRestored"), "cloud")
    },
  }
}
