import { redirect } from "@tanstack/react-router"
import { authedFetch } from "./api-client.js"
import { NOT_ADMIN_PATH, SIGN_IN_PATH, hasSession, signOut } from "./auth.js"
import { savePostSignInRedirect } from "./storage.js"

export type AdminAccess = "admin" | "signed-out" | "not-admin"

// Only the status is used; the contract does not promise a body.
export async function checkAdminAccess(): Promise<AdminAccess> {
  if (!hasSession()) {
    return "signed-out"
  }

  const { status } = await authedFetch()("/api/admin/me", { cache: "no-store" })

  if (status === 200) {
    return "admin"
  }

  if (status === 401 || status === 403) {
    return status === 401 ? "signed-out" : "not-admin"
  }

  throw new Error(`Unexpected /api/admin/me status ${String(status)}`)
}

async function verify(returnTo: string): Promise<void> {
  const access = await checkAdminAccess()

  if (access === "admin") {
    return
  }

  if (access === "not-admin") {
    redirect({ to: NOT_ADMIN_PATH, replace: true, throw: true })
  }

  // A stale or revoked token: forget it and remember where to come back to.
  signOut()
  savePostSignInRedirect(returnTo)
  redirect({ href: SIGN_IN_PATH, replace: true, throw: true })
}

let verified: Promise<void> | undefined = undefined

export function resetAdminAccess(): void {
  verified = undefined
}

// Runs in the shell's beforeLoad on every navigation. One success is kept for
// the page session, so moving between screens costs no request; a failure
// (redirect or error) is forgotten and asked again next time.
export function requireAdminAccess(returnTo: string): Promise<void> {
  verified ??= verify(returnTo).catch((error: unknown) => {
    verified = undefined

    throw error
  })

  return verified
}

// Sign out and forget the cached admin check together: signOut() alone would
// leave a verified result that lets the next account skip /api/admin/me.
export function endAdminSession(): void {
  signOut()
  resetAdminAccess()
}
