import type { JSX, ReactNode } from "react"
import { formatDay, plural } from "../lib/format.js"
import { quizChips } from "../lib/quiz-status.js"
import type { AdminTestDetail } from "../lib/api-types.js"
import { Chip } from "./Chip.js"
import { PageHead } from "./PageHead.js"

export interface QuizHeaderProps {
  readonly quiz: AdminTestDetail
  readonly questionCount: number
  // One line about what the admin can do with this version.
  readonly note: string
  // The buttons of this page: edit, revise, More.
  readonly actions?: ReactNode
}

function facts(quiz: AdminTestDetail, questionCount: number): string {
  const minutes = Math.round(quiz.durationSeconds / 60)
  const parts = [
    plural(questionCount, "question"),
    plural(quiz.sections.length, "section"),
  ]

  // A duration of 0 means "no time limit set"; saying "0 minutes" would be wrong.
  if (minutes > 0) {
    parts.push(`${String(minutes)} ${minutes === 1 ? "minute" : "minutes"}`)
  }

  return `${parts.join(" · ")} · Updated ${formatDay(quiz.updatedAt)}`
}

export function QuizHeader({
  quiz,
  questionCount,
  note,
  actions,
}: QuizHeaderProps): JSX.Element {
  const newerDraft = quiz.status === "draft" && quiz.currentVersionId !== null

  return (
    <div className="stack">
      <PageHead
        title={quiz.title}
        sub={facts(quiz, questionCount)}
        actions={actions}
      />
      <div className="chips">
        {quizChips(quiz).map((chip) => (
          <Chip key={chip.label} tone={chip.tone}>
            {chip.label}
          </Chip>
        ))}
      </div>
      {quiz.description ? <p>{quiz.description}</p> : null}
      {newerDraft ? (
        <p className="meta">
          Showing the draft. Learners still see the published version.
        </p>
      ) : null}
      <p className="meta">{note}</p>
    </div>
  )
}
