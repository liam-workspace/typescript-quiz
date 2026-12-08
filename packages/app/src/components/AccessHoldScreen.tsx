import { useTranslation } from "react-i18next"
import type { HoldReason } from "../lib/access-hold.js"
import { Icon } from "./Icon.js"

// A 403 swaps this screen in with no route change, so focus would drop to
// <body> and nothing would be announced: focus the title when it mounts. A
// stable function, so a re-render (busy, failed) does not pull focus back.
function focusOnMount(element: HTMLElement | null): void {
  element?.focus()
}

export interface AccessHoldScreenProps {
  readonly reason: HoldReason
  readonly busy: boolean
  readonly failed: boolean
  /** Unsent answers are waiting on this device. */
  readonly heldNote: boolean
  readonly onRetry: () => void
  readonly onSignOut: () => void
}

/** The prototype's "Your practice is paused" (and, for a missing role, "no access") screen. */
export function AccessHoldScreen({
  reason,
  busy,
  failed,
  heldNote,
  onRetry,
  onSignOut,
}: AccessHoldScreenProps) {
  const { t } = useTranslation("runner")
  const paused = reason === "student_disabled"

  return (
    <div className="m-page">
      <main className="m-hero">
        <div className="m-logo" data-tone="clay" aria-hidden="true">
          <Icon name={paused ? "pause" : "lock"} />
        </div>
        {/* No alert wrapper here (unlike the library's no-access screen): the
            title takes focus as the page title, and the only alert is the
            "still blocked" line after a failed retry. */}
        <h1
          ref={focusOnMount}
          className="m-title"
          tabIndex={-1}
          data-page-title
          data-size="long"
        >
          {t(paused ? "access.paused.title" : "library.noAccess")}
        </h1>
        <p className="m-sub">
          {t(paused ? "access.paused.body" : "library.noAccess.detail")}
        </p>
        {heldNote ? (
          <p role="status" className="m-notice">
            {t("access.held")}
          </p>
        ) : null}
        {failed ? (
          <p role="alert" className="m-alert">
            {t("access.stillBlocked")}
          </p>
        ) : null}
        <button
          type="button"
          className="m-btn"
          data-block="true"
          disabled={busy}
          aria-busy={busy}
          onClick={onRetry}
        >
          {t("access.tryAgain")}
        </button>
        <button
          type="button"
          className="m-btn"
          data-variant="secondary"
          data-block="true"
          onClick={onSignOut}
        >
          {t(paused ? "menu.signOut" : "callback.notAllowed.switch")}
        </button>
      </main>
    </div>
  )
}
