import {
  Link,
  Outlet,
  createFileRoute,
  useRouter,
  useRouterState,
} from "@tanstack/react-router"
import { useState, useSyncExternalStore } from "react"
import { AdminShell } from "../components/AdminShell.js"
import { Icon } from "../components/Icon.js"
import { OfflineBanner } from "../components/OfflineBanner.js"
import { Sheet } from "../components/Sheet.js"
import { ToastHost } from "../components/ToastHost.js"
import { endAdminSession, requireAdminAccess } from "../lib/admin-access.js"
import { SIGN_IN_PATH, currentUser } from "../lib/auth.js"
import { NAV_ITEMS, type NavItem, topBarFor } from "../lib/nav.js"
import { useOnline } from "../lib/network.js"
import { toastStore } from "../lib/toast.js"
import { usePageTitleFocus } from "../lib/use-page-title-focus.js"

function ShellRoute() {
  const router = useRouter()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const toast = useSyncExternalStore(
    toastStore.subscribe,
    toastStore.getSnapshot,
  )
  const [sheet, setSheet] = useState<"account" | "more" | null>(null)
  const { title, back } = topBarFor(pathname)
  const user = currentUser()
  // Widened: today every item is on the phone bar, later screens add More items.
  const items: readonly NavItem[] = NAV_ITEMS
  const more = items.filter((item) => !item.phone)

  usePageTitleFocus(pathname)

  return (
    <>
      <OfflineBanner online={useOnline()} />
      <AdminShell
        items={items}
        userName={user?.name ?? "Admin"}
        title={title}
        onBack={
          back
            ? () => {
                void router.navigate({ href: back })
              }
            : null
        }
        onOpenAccount={() => {
          setSheet("account")
        }}
        onOpenMore={() => {
          setSheet("more")
        }}
        moreActive={more.some((item) => pathname.startsWith(item.to))}
      >
        <Outlet />
      </AdminShell>
      <Sheet
        open={sheet === "account"}
        onOpenChange={(open) => {
          setSheet(open ? "account" : null)
        }}
        title="Account"
      >
        <div className="row">
          <span className="avatar">{(user?.name ?? "A").charAt(0)}</span>
          <div>
            <strong>{user?.name ?? "Admin"}</strong>
            <p className="meta">
              {user?.email ? `${user.email} · ` : ""}Quiz admin
            </p>
          </div>
        </div>
        <div className="menu">
          <button
            type="button"
            onClick={() => {
              setSheet(null)
              endAdminSession()
              void router.navigate({ href: SIGN_IN_PATH, replace: true })
            }}
          >
            <Icon name="logout" />
            <span>Sign out</span>
          </button>
        </div>
      </Sheet>
      <Sheet
        open={sheet === "more"}
        onOpenChange={(open) => {
          setSheet(open ? "more" : null)
        }}
        title="More"
      >
        <div className="menu">
          {more.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => {
                setSheet(null)
              }}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </Link>
          ))}
        </div>
      </Sheet>
      <ToastHost toast={toast} />
    </>
  )
}

export const Route = createFileRoute("/_shell")({
  beforeLoad: ({ location }) => requireAdminAccess(location.href),
  component: ShellRoute,
})
