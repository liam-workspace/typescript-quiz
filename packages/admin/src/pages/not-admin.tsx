import { createFileRoute, useRouter } from "@tanstack/react-router"
import { Icon } from "../components/Icon.js"
import { resetAdminAccess } from "../lib/admin-access.js"
import { SIGN_IN_PATH, signOut } from "../lib/auth.js"

export function NotAdminScreen({
  onUseOther,
}: {
  readonly onUseOther: () => void
}) {
  return (
    <main className="hero">
      <div className="logo clay" aria-hidden="true">
        <Icon name="lock" size="lg" />
      </div>
      <h1 className="title" tabIndex={-1} data-title>
        This account is not a quiz admin
      </h1>
      <p className="sub">
        Sign in with an admin account, or ask for the admin role in the sign-in
        console. A new role can take up to 8 hours to apply, or sign in again.
      </p>
      <button type="button" className="btn big block" onClick={onUseOther}>
        Use a different account
      </button>
    </main>
  )
}

export const Route = createFileRoute("/not-admin")({
  component: function NotAdminRoute() {
    const router = useRouter()

    return (
      <NotAdminScreen
        onUseOther={() => {
          signOut()
          resetAdminAccess()
          void router.navigate({ href: SIGN_IN_PATH, replace: true })
        }}
      />
    )
  },
})
