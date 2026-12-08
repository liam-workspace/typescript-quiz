import { Link } from "@tanstack/react-router"
import type { JSX } from "react"
import { candidateChip } from "../lib/math-patterns.js"
import type { MathCandidateSummary } from "../lib/math-types.js"
import { Icon } from "./Icon.js"
import { MathContent } from "./MathContent.js"

export function CandidateList({
  items,
}: {
  readonly items: readonly MathCandidateSummary[]
}): JSX.Element {
  return (
    <div className="list">
      {items.map((candidate) => {
        const [tone, label] = candidateChip(candidate)

        return (
          <Link
            key={candidate.id}
            className="item noicon"
            to="/candidates/$candidateId"
            params={{ candidateId: candidate.id }}
          >
            <span className="name">
              <strong>
                {candidate.promptBlocks?.length ? (
                  <MathContent blocks={candidate.promptBlocks} />
                ) : (
                  "No learner presentation"
                )}
              </strong>
            </span>
            <Icon name="chev" />
            <span className="cols">
              <span className={`chip ${tone}`}>{label}</span>
              {candidate.validation?.valid === true ? (
                <span className="chip good">Checks passed</span>
              ) : (
                <span className="chip bad">A check failed</span>
              )}
            </span>
          </Link>
        )
      })}
    </div>
  )
}
