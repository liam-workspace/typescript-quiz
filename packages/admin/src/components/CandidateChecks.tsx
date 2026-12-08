import type { JSX } from "react"
import type { MathCandidateCheck } from "../lib/math-types.js"
import { Icon } from "./Icon.js"

export function CandidateChecks({
  checks,
  errors,
}: {
  readonly checks: readonly MathCandidateCheck[]
  readonly errors: readonly string[]
}): JSX.Element {
  return (
    <div className="card stack">
      <h2 className="h2">Checks</h2>
      {checks.map((check) => (
        <div className="row" key={check.id}>
          <span className={`chip ${check.passed ? "good" : "bad"}`}>
            <Icon name={check.passed ? "check" : "x"} size="sm" />
            {check.passed ? "Passed" : "Failed"}
          </span>
          <span>{check.label}</span>
        </div>
      ))}
      {errors.length > 0 ? (
        <div className="stack">
          <p className="eyebrow">Why it was held back</p>
          <ul>
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
