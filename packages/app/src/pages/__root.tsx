import { Card, CardContent } from "@liam-workspace/browser-react-ui"
import { createRootRoute, useRouterState } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { AccessHoldScreen } from "../components/AccessHoldScreen.js"
import { accessHold } from "../lib/access-hold.js"
import { signOut } from "../lib/auth.js"
import { requireAuth } from "../lib/auth-guard.js"
import { SIGN_IN_PATH } from "../lib/authPaths.js"
import { hasHeldWork, retryAccess } from "../lib/held-work.js"
import { useAccessHold } from "../lib/use-access-hold.js"
import { AppLayout } from "./layout.js"

/**
 * Shown for genuinely unknown routes. The registered `/` route is the test
 * library, while this remains the readable fallback for mistyped or stale
 * URLs and leaves the child a way back to their attempts.
 */
function RouteNotFound() {
  const { t } = useTranslation("runner")

  return (
    <div className="mx-auto max-w-xl px-4 py-12">
      <Card>
        <CardContent className="space-y-3">
          <p role="status">{t("notFound.message")}</p>
          <a className="font-bold underline" href="/history">
            {t("notFound.goToHistory")}
          </a>
        </CardContent>
      </Card>
    </div>
  )
}

/**
 * While the server has refused this account (`student_disabled` or
 * `role_not_granted`) every screen is replaced by the paused screen, except
 * sign-in: that is the way out. Unsent answers stay on the device meanwhile.
 */
function RootComponent() {
  const hold = useAccessHold()
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [held, setHeld] = useState(false)

  useEffect(() => {
    if (hold !== null) {
      void hasHeldWork().then(setHeld, () => setHeld(false))
    }
  }, [hold])

  if (hold === null || pathname === SIGN_IN_PATH) {
    return <AppLayout />
  }

  return (
    <AccessHoldScreen
      reason={hold}
      busy={busy}
      failed={failed}
      heldNote={held}
      onRetry={() => {
        setBusy(true)
        setFailed(false)
        retryAccess()
          .then((outcome) => setFailed(outcome === "blocked"))
          .catch(() => setFailed(true))
          .finally(() => setBusy(false))
      }}
      onSignOut={() => {
        signOut()
        accessHold.release()
        globalThis.location.assign(SIGN_IN_PATH)
      }}
    />
  )
}

export const Route = createRootRoute({
  // ONE guard for every route, here rather than per-page (plan, Task 4):
  // every route beneath the root runs this `beforeLoad` before its own
  // loader, so a page cannot forget to add it. `/sign-in` and `/callback`
  // are the only two routes `requireAuth` itself exempts.
  beforeLoad: ({ location }) => {
    requireAuth(location.pathname)
  },
  component: RootComponent,
  notFoundComponent: RouteNotFound,
})
