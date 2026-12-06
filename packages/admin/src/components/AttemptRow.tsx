import { Link } from "@tanstack/react-router"
import type { JSX } from "react"
import type { AdminResultSummary } from "../lib/api-types.js"
import { formatDay, percent } from "../lib/format.js"

export interface AttemptRowProps {
  readonly attempt: AdminResultSummary
  // Set on screens that list many learners. Left out on one learner's page,
  // where the quiz is the more useful first line.
  readonly learnerName?: string
}

export function AttemptRow({
  attempt,
  learnerName,
}: AttemptRowProps): JSX.Element {
  const day = formatDay(attempt.completedAt)
  const points = `${String(attempt.score)} of ${String(attempt.maxScore)} points`

  return (
    <Link
      to="/results/attempts/$attemptId"
      params={{ attemptId: attempt.attemptId }}
      className="item noicon"
    >
      <span className="name">
        <strong>{learnerName ?? attempt.testTitle}</strong>
        <br />
        <span className="meta">
          {learnerName === undefined
            ? `${day} · ${points}`
            : `${attempt.testTitle} · ${day}`}
        </span>
      </span>
      <strong
        className="num score"
        aria-label={`${points}: ${String(percent(attempt.score, attempt.maxScore))} percent`}
      >
        {percent(attempt.score, attempt.maxScore)}%
      </strong>
    </Link>
  )
}
