import { Link } from "@tanstack/react-router"
import type { JSX } from "react"
import { formatDay } from "../lib/format.js"
import { quizChips } from "../lib/quiz-status.js"
import type { AdminTestSummary } from "../lib/api-types.js"
import { Chip } from "./Chip.js"
import { Icon } from "./Icon.js"

export function QuizRow({
  quiz,
}: {
  readonly quiz: AdminTestSummary
}): JSX.Element {
  return (
    <Link
      to="/quizzes/$testId"
      params={{ testId: quiz.id }}
      className="item table"
    >
      <span className="ticon">
        <Icon name="book" />
      </span>
      <span className="name">
        <strong>{quiz.title}</strong>
      </span>
      <span className="cols">
        <span className="chips">
          {quizChips(quiz).map((chip) => (
            <Chip key={chip.label} tone={chip.tone}>
              {chip.label}
            </Chip>
          ))}
        </span>
        <span className="meta">Updated {formatDay(quiz.updatedAt)}</span>
      </span>
      <span className="end">
        <Icon name="chev" />
      </span>
    </Link>
  )
}
