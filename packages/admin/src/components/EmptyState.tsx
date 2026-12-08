import type { JSX, ReactNode } from "react"
import { Icon, type IconName } from "./Icon.js"

export interface EmptyStateProps {
  readonly icon: IconName
  readonly title: string
  readonly text?: string
  readonly action?: ReactNode
}

export function EmptyState({
  icon,
  title,
  text,
  action,
}: EmptyStateProps): JSX.Element {
  return (
    <div className="card empty">
      <span className="ticon">
        <Icon name={icon} size="lg" />
      </span>
      <p className="h2">{title}</p>
      {text ? <p className="sub">{text}</p> : null}
      {action}
    </div>
  )
}
