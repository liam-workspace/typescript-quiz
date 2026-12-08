import { Link } from "@tanstack/react-router"
import type { JSX } from "react"
import {
  REQUEST_CHIP,
  levelLabel,
  patternLabel,
  questionCount,
  requestOutcome,
} from "../lib/math-patterns.js"
import type { MathGenerationRequest } from "../lib/math-types.js"

export function MathRequestList({
  items,
  dayOf,
}: {
  readonly items: readonly MathGenerationRequest[]
  readonly dayOf: (iso: string) => string
}): JSX.Element {
  return (
    <div className="list">
      {items.map((request) => {
        const outcome = requestOutcome(request)
        const [tone, label] = REQUEST_CHIP[outcome]
        const replacement = request.parameters.replacesCandidateId
          ? " (replacement)"
          : ""
        const body = (
          <>
            <span>
              <strong>{`${patternLabel(request.parameters.templateCode)}${replacement}`}</strong>
              <br />
              <span className="meta">
                {`${questionCount(request.parameters.count ?? request.candidateCount)} · ${levelLabel(request.parameters.curriculumBrief?.level)} · ${dayOf(request.createdAt)} · ${request.inReviewCount} to review`}
              </span>
            </span>
            <span className={`chip ${tone}`}>{label}</span>
          </>
        )

        return outcome === "ready" ? (
          <Link
            key={request.id}
            className="item noicon"
            to="/candidates/review"
            search={{ status: "in_review", requestId: request.id }}
          >
            {body}
          </Link>
        ) : (
          <div key={request.id} className="item noicon">
            {body}
          </div>
        )
      })}
    </div>
  )
}
