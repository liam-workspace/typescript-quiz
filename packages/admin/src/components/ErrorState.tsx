import type { JSX } from "react"
import { Icon } from "./Icon.js"

export interface ErrorStateProps {
  // What could not be loaded: "quizzes", "this attempt".
  readonly noun: string
  readonly offline: boolean
  readonly onRetry: () => void
}

export function ErrorState({
  noun,
  offline,
  onRetry,
}: ErrorStateProps): JSX.Element {
  return (
    <div className="card empty" role="alert">
      <span className="ticon clay">
        <Icon name={offline ? "wifioff" : "alert"} size="lg" />
      </span>
      <p className="h2">Could not load {noun}</p>
      {offline ? (
        <p className="sub">You're offline. Reconnect, then try again.</p>
      ) : null}
      <button type="button" className="btn" onClick={onRetry}>
        Try again
      </button>
    </div>
  )
}
