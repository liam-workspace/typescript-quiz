import type { DraftViolation } from "@pp/common"
import type { JSX } from "react"
import { Icon } from "./Icon.js"

export interface ViolationListProps {
  readonly violations: readonly DraftViolation[]
  // The editor address of the thing the violation names, or null.
  readonly hrefFor: (violation: DraftViolation) => string | null
}

export function ViolationList({
  violations,
  hrefFor,
}: ViolationListProps): JSX.Element {
  return (
    <div className="list">
      {violations.map((violation, index) => {
        const href = hrefFor(violation)

        return href ? (
          <a className="item noicon" key={index} href={href}>
            <span className="name">{violation.detail}</span>
            <Icon name="chev" />
          </a>
        ) : (
          <div className="item noicon" key={index}>
            <span className="name">{violation.detail}</span>
          </div>
        )
      })}
    </div>
  )
}
