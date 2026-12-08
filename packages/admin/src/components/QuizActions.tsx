import type { JSX } from "react"
import type { ActionQuiz, PendingAction } from "../lib/use-quiz-actions.js"
import { Icon, type IconName } from "./Icon.js"

export interface QuizActionsProps {
  readonly quiz: ActionQuiz
  readonly onAsk: (action: PendingAction) => void
  readonly onExport: () => void
}

interface MenuItem {
  readonly icon: IconName
  readonly label: string
  readonly onClick: () => void
  // Why the item is unavailable; empty when it is available.
  readonly why: string
  readonly danger: boolean
}

function deleteDraftWhy(quiz: ActionQuiz): string {
  if (!quiz.hasDraft) {
    return "There is no draft."
  }

  return quiz.published
    ? ""
    : "This draft is the only version. Delete the quiz instead."
}

/** The More menu of a quiz. A disabled item says why, as in the prototype. */
export function QuizActions({
  quiz,
  onAsk,
  onExport,
}: QuizActionsProps): JSX.Element {
  const items: readonly MenuItem[] = [
    {
      icon: "download",
      label: "Export as JSON",
      onClick: onExport,
      why: "",
      danger: false,
    },
    {
      icon: "archive",
      label: quiz.archived ? "Unarchive" : "Archive",
      onClick: () => {
        onAsk(quiz.archived ? "unarchive" : "archive")
      },
      why: "",
      danger: false,
    },
    {
      icon: "trash",
      label: "Delete draft",
      onClick: () => {
        onAsk("deleteDraft")
      },
      why: deleteDraftWhy(quiz),
      danger: false,
    },
    {
      icon: "trash",
      label: "Delete quiz",
      onClick: () => {
        onAsk("deleteQuiz")
      },
      why: quiz.published
        ? "Published quizzes keep results. Archive it instead."
        : "",
      danger: true,
    },
  ]

  return (
    <div className="menu">
      {items.map((item) => (
        <button
          key={item.label}
          className={item.danger ? "bad" : undefined}
          type="button"
          disabled={item.why !== ""}
          onClick={item.onClick}
        >
          <Icon name={item.icon} />
          <span>
            {item.label}
            {item.why ? <small>{item.why}</small> : null}
          </span>
        </button>
      ))}
    </div>
  )
}
