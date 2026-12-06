import type { JSX } from "react"
import { EmptyState } from "./EmptyState.js"
import { ErrorState } from "./ErrorState.js"

export interface RouteErrorViewProps {
  readonly forbidden: boolean
  readonly offline: boolean
  readonly onRetry: () => void
  // Ask the server again whether this account is still an admin.
  readonly onRecheck: () => void
}

export function RouteErrorView({
  forbidden,
  offline,
  onRetry,
  onRecheck,
}: RouteErrorViewProps): JSX.Element {
  return (
    <div className="wrap stack lg">
      {forbidden ? (
        <EmptyState
          icon="lock"
          title="This account is no longer a quiz admin"
          text="The admin role may have been removed. Check again, or sign in with another account."
          action={
            <button type="button" className="btn" onClick={onRecheck}>
              Check again
            </button>
          }
        />
      ) : (
        <ErrorState noun="this page" offline={offline} onRetry={onRetry} />
      )}
    </div>
  )
}
