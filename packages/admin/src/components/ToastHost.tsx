import type { JSX } from "react"
import type { ToastSnapshot } from "../lib/toast.js"
import { Icon } from "./Icon.js"

export function ToastHost({
  toast,
}: {
  readonly toast: ToastSnapshot | null
}): JSX.Element {
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {toast ? (
        <div key={toast.id} className="toast">
          <Icon name={toast.icon} />
          <span>{toast.message}</span>
        </div>
      ) : null}
    </div>
  )
}
