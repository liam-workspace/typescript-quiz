import i18n from "../i18n.js"
import { accessHold, holdReasonOf } from "./access-hold.js"
import { ApiError } from "./api-client.js"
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

/** Is there anything on this phone the hold is keeping from the server? */
export async function hasHeldWork(): Promise<boolean> {
  const { getAttemptRuntime } = await import("./attempt/runtime.js")
  const { AnswerQueue } = await import("./answerQueue.js")
  const runtime = await getAttemptRuntime().catch(() => null)
  const status = runtime ? await runtime.journal.listAttempts() : []
  const queue = await AnswerQueue.open().catch(() => null)

  try {
    return (
      status.length > 0 || ((await queue?.pendingSections()) ?? []).length > 0
    )
  } finally {
    void queue?.close()
  }
}

/**
 * `held-answers.ts` (the answer-queue half) lands in a later task. `import.meta.glob`
 * resolves it lazily when it exists and yields nothing when it does not, so this
 * module bundles and loads under vitest either way, where a literal
 * `import("./held-answers.js")` fails to resolve until the file exists.
 *
 * b6: replace with a literal import of ./held-answers, and flip the `it.fails`
 * in test/held-work.test.ts.
 */
const heldAnswers = import.meta.glob<{
  drainHeldAnswers: () => Promise<DrainResult>
}>("./held-answers.ts")

/** How many modules the seam above found: 0 until b6, exactly 1 after. */
export const heldAnswersModuleCount = Object.keys(heldAnswers).length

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
      const load = Object.values(heldAnswers).at(0)

      if (!load) {
        throw new Error(
          "held-answers.ts is missing: held answers cannot be sent",
        )
      }

      const mod = await load()

      if (typeof mod.drainHeldAnswers !== "function") {
        throw new Error("held-answers.ts does not export drainHeldAnswers")
      }

      return mod.drainHeldAnswers()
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
