import { Link } from "@tanstack/react-router"
import type { JSX } from "react"
import type { AdminLearnerSummary } from "../lib/api-types.js"
import { formatDay, initialOf, plural } from "../lib/format.js"
import { Icon } from "./Icon.js"

export function LearnerRow({
  learner,
}: {
  readonly learner: AdminLearnerSummary
}): JSX.Element {
  return (
    <Link
      to="/learners/$learnerId"
      params={{ learnerId: learner.id }}
      className="item table"
    >
      <span className="avatar" style={{ width: 44, height: 44 }}>
        {initialOf(learner.displayName)}
      </span>
      <span className="name">
        <strong>{learner.displayName}</strong>
        <br />
        <span className="meta break">{learner.email}</span>
      </span>
      <span className="cols">
        <span className="meta">{plural(learner.attemptCount, "attempt")}</span>
        <span className="meta">
          {learner.lastAttemptAt
            ? `Last ${formatDay(learner.lastAttemptAt)}`
            : "None yet"}
        </span>
      </span>
      <span className="end">
        <Icon name="chev" />
      </span>
    </Link>
  )
}
