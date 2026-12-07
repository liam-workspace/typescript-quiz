import type { JSX, RefObject } from "react"
import type { ActionQuiz, PendingAction } from "../lib/use-quiz-actions.js"
import { ConfirmDialog } from "./ConfirmDialog.js"

interface Copy {
  readonly title: string
  readonly text: string
  readonly ok: string
  readonly danger: boolean
}

function copyFor(quiz: ActionQuiz, action: PendingAction): Copy {
  switch (action) {
    case "revise":
      return {
        title: `Revise “${quiz.title}”?`,
        text: "A new draft is made from the published version, with its worked solutions. Learners keep seeing the published version until you publish.",
        ok: "Revise",
        danger: false,
      }

    case "archive":
      return {
        title: `Archive “${quiz.title}”?`,
        text: "Learners no longer see it and cannot start it. Past results stay. Attempts in progress can finish.",
        ok: "Archive",
        danger: true,
      }

    case "unarchive":
      return {
        title: `Unarchive “${quiz.title}”?`,
        text: "It goes back in the library.",
        ok: "Unarchive",
        danger: false,
      }

    case "deleteDraft":
      return {
        title: `Delete draft v${String(quiz.draftVersion ?? "")}?`,
        text: `All changes in this draft are lost. Version ${String(quiz.publishedVersion ?? "")} stays live.`,
        ok: "Delete draft",
        danger: true,
      }

    case "deleteQuiz":
      return {
        title: `Delete “${quiz.title}”?`,
        text: "It has never been published. This cannot be undone.",
        ok: "Delete quiz",
        danger: true,
      }
  }
}

export interface QuizActionDialogsProps {
  readonly quiz: ActionQuiz
  readonly pending: PendingAction | null
  readonly busy: boolean
  readonly onConfirm: () => void
  readonly onCancel: () => void
  // Set when the action was asked from a menu that has closed.
  readonly returnFocusTo?: RefObject<HTMLElement | null>
}

/** The confirmation each quiz action asks for, in the prototype's words. */
export function QuizActionDialogs({
  quiz,
  pending,
  busy,
  onConfirm,
  onCancel,
  returnFocusTo,
}: QuizActionDialogsProps): JSX.Element {
  const copy = pending ? copyFor(quiz, pending) : null

  return (
    <ConfirmDialog
      open={copy !== null}
      onOpenChange={(open) => {
        if (!open) {
          onCancel()
        }
      }}
      title={copy?.title ?? ""}
      text={copy?.text ?? ""}
      confirmLabel={copy?.ok ?? ""}
      danger={copy?.danger ?? false}
      busy={busy}
      onConfirm={onConfirm}
      returnFocusTo={returnFocusTo}
    />
  )
}
