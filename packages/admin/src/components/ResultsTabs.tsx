import { Link } from "@tanstack/react-router"
import type { JSX } from "react"

export interface ResultsTabsProps {
  readonly active: "attempts" | "summaries"
  // Kept when moving between the two views.
  readonly testId?: string
}

export function ResultsTabs({ active, testId }: ResultsTabsProps): JSX.Element {
  return (
    <nav className="seg" aria-label="Result views">
      <Link
        to="/results"
        search={{ testId }}
        aria-current={active === "attempts" ? "page" : undefined}
      >
        Attempts
      </Link>
      <Link
        to="/results/summary"
        search={{ testId }}
        aria-current={active === "summaries" ? "page" : undefined}
      >
        Summaries
      </Link>
    </nav>
  )
}
