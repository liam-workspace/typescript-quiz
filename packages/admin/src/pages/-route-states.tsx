import { useRouter } from "@tanstack/react-router"
import { LoadingList } from "../components/LoadingList.js"
import { RouteErrorView } from "../components/RouteErrorView.js"
import { resetAdminAccess } from "../lib/admin-access.js"
import { isForbidden } from "../lib/load.js"
import { useOnline } from "../lib/network.js"

// Router defaults (see main.tsx): every screen that loads data gets a
// loading state and an error state without declaring them.
export function RoutePending() {
  return (
    <div className="wrap stack lg">
      <LoadingList noun="the page" />
    </div>
  )
}

export function RouteError({ error }: { readonly error: unknown }) {
  const router = useRouter()
  const online = useOnline()

  return (
    <RouteErrorView
      forbidden={isForbidden(error)}
      offline={!online}
      onRetry={() => {
        void router.invalidate()
      }}
      onRecheck={() => {
        resetAdminAccess()
        void router.invalidate()
      }}
    />
  )
}
