import { useNavigate, useRouter } from "@tanstack/react-router"
import { useState } from "react"
import type { AdminTestDetail } from "./api-types.js"
import { describeProblem, problemOf } from "./problem.js"
import { deleteDraft, deleteQuiz, reviseQuiz, setArchived } from "./quiz-api.js"
import { showToast } from "./toast.js"

export interface ActionQuiz {
  readonly id: string
  readonly title: string
  readonly archived: boolean
  readonly hasDraft: boolean
  readonly published: boolean
  readonly draftVersion: number | null
  readonly draftRevision: number | null
  readonly publishedVersion: number | null
}

export type PendingAction =
  | "revise"
  | "archive"
  | "unarchive"
  | "deleteDraft"
  | "deleteQuiz"

/** What the quiz page knows, as the actions need it. */
export function actionQuizOf(quiz: AdminTestDetail): ActionQuiz {
  const draftRevision = quiz.draftRevision ?? null

  return {
    id: quiz.id,
    title: quiz.title,
    archived: quiz.archived ?? quiz.status === "archived",
    hasDraft: (quiz.draftVersionId ?? null) !== null && draftRevision !== null,
    published: (quiz.publishedVersion ?? null) !== null,
    draftVersion: quiz.draftVersion ?? null,
    draftRevision,
    publishedVersion: quiz.publishedVersion ?? null,
  }
}

export interface QuizActions {
  readonly pending: PendingAction | null
  readonly busy: boolean
  /** The quiz already has a draft, so it cannot be revised: offer to open that one. */
  readonly draftExists: boolean
  readonly ask: (action: PendingAction) => void
  readonly cancel: () => void
  readonly confirm: () => Promise<void>
}

export function useQuizActions(quiz: ActionQuiz): QuizActions {
  const navigate = useNavigate()
  const router = useRouter()
  const [pending, setPending] = useState<PendingAction | null>(null)
  const [busy, setBusy] = useState(false)
  const [draftExists, setDraftExists] = useState(false)

  async function run(action: PendingAction): Promise<void> {
    if (action === "revise") {
      const made = await reviseQuiz(quiz.id)
      const from = quiz.publishedVersion ?? made.version - 1

      showToast(
        `Draft v${String(made.version)} created from v${String(from)}. Worked solutions were copied.`,
      )
      await navigate({
        to: "/quizzes/$testId/edit",
        params: { testId: quiz.id },
        search: {},
      })
    } else if (action === "archive" || action === "unarchive") {
      await setArchived(quiz.id, action === "archive")
      showToast(
        action === "archive" ? "Archived." : "Back in the library.",
        action === "archive" ? "archive" : "check",
      )
      await router.invalidate()
    } else if (action === "deleteDraft") {
      await deleteDraft(quiz.id, quiz.draftRevision ?? 0)
      showToast("Draft deleted.", "trash")
      await router.invalidate()
      await navigate({ to: "/quizzes/$testId", params: { testId: quiz.id } })
    } else {
      await deleteQuiz(quiz.id)
      showToast("Quiz deleted.", "trash")
      await navigate({ to: "/quizzes" })
    }
  }

  async function confirm(): Promise<void> {
    if (pending === null || busy) {
      return
    }

    setBusy(true)

    try {
      await run(pending)
    } catch (caught) {
      if (problemOf(caught)?.type === "draft_exists") {
        setDraftExists(true)
        await router.invalidate()
      } else {
        showToast(describeProblem(caught), "alert")
      }
    } finally {
      setBusy(false)
      setPending(null)
    }
  }

  return {
    pending,
    busy,
    draftExists,
    ask: (action) => {
      setDraftExists(false)
      setPending(action)
    },
    cancel: () => {
      setPending(null)
    },
    confirm,
  }
}
