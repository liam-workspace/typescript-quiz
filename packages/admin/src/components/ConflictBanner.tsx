import type { JSX } from "react"
import { Icon } from "./Icon.js"

export interface ConflictBannerProps {
  // The revision now saved (`409 draft_changed` carries it), when known.
  readonly savedRevision: number | null
  readonly onLoadLatest: () => void
}

// Prototype `conflictNotice`: shown in place of a save that the server
// refused because the draft changed underneath the admin.
export function ConflictBanner({
  savedRevision,
  onLoadLatest,
}: ConflictBannerProps): JSX.Element {
  return (
    <div className="notice bad" role="alert">
      <Icon name="alert" />
      <span className="grow">
        <strong>This draft changed while you were editing.</strong>
        <br />
        {savedRevision === null
          ? "A newer revision was saved."
          : `Claude saved revision ${String(savedRevision)}.`}{" "}
        Your change was not saved.
      </span>
      <button type="button" className="btn sec" onClick={onLoadLatest}>
        Load latest
      </button>
    </div>
  )
}
