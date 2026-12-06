import type { JSX } from "react"
import { Icon } from "./Icon.js"

export function OfflineBanner({
  online,
}: {
  readonly online: boolean
}): JSX.Element {
  return (
    <div role="status" aria-live="polite">
      {online ? null : (
        <div className="banner">
          <Icon name="wifioff" />
          <span>
            You're offline. Changes cannot be saved until you reconnect.
          </span>
        </div>
      )}
    </div>
  )
}
