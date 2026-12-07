import { redirect } from "@tanstack/react-router"
import { authedFetch } from "./api-client.js"
import {
  NOT_ADMIN_PATH,
  SIGN_IN_PATH,
  sessionSub,
  signOut,
  signOutAndRevoke,
} from "./auth.js"
import { savePostSignInRedirect } from "./storage.js"

export type AdminAccess = "admin" | "signed-out" | "not-admin"

// "changed": the session was ended or replaced while the request was in flight,
// so its answer belongs to nobody and grants nothing.
type Probe = AdminAccess | "changed"

// Only the status is used; the contract does not promise a body.
async function probe(): Promise<Probe> {
  const sub = sessionSub()

  if (!sub) {
    return "signed-out"
  }

  const { status } = await authedFetch()("/api/admin/me", { cache: "no-store" })

  if (sessionSub() !== sub) {
    return "changed"
  }

  if (status === 200) {
    return "admin"
  }

  if (status === 401) {
    return "signed-out"
  }

  if (status === 403) {
    return "not-admin"
  }

  throw new Error(`Unexpected /api/admin/me status ${String(status)}`)
}

export async function checkAdminAccess(): Promise<AdminAccess> {
  const access = await probe()

  return access === "changed" ? "signed-out" : access
}

async function verify(returnTo: string): Promise<void> {
  const access = await probe()

  if (access === "admin") {
    return
  }

  if (access === "not-admin") {
    redirect({ to: NOT_ADMIN_PATH, replace: true, throw: true })
  }

  // A stale or revoked token: forget it. A changed session is somebody else's
  // now and is left alone.
  if (access === "signed-out") {
    signOut()
  }

  savePostSignInRedirect(returnTo)
  redirect({ href: SIGN_IN_PATH, replace: true, throw: true })
}

interface Verified {
  readonly sub: string
  promise: Promise<void>
}

let verified: Verified | undefined = undefined

export function resetAdminAccess(): void {
  verified = undefined
}

// Runs in the shell's beforeLoad on every navigation. One success is kept for
// the page session, so moving between screens costs no request, but only for
// the account that earned it: with no session, or another account, it is asked
// again. A failure (redirect or error) is forgotten.
export function requireAdminAccess(returnTo: string): Promise<void> {
  const sub = sessionSub()

  if (!sub) {
    verified = undefined

    return verify(returnTo)
  }

  if (verified?.sub === sub) {
    return verified.promise
  }

  const entry: Verified = { sub, promise: Promise.resolve() }

  entry.promise = verify(returnTo).catch((error: unknown) => {
    if (verified === entry) {
      verified = undefined
    }

    throw error
  })
  verified = entry

  return entry.promise
}

// Sign out and forget the cached admin check together; the provider is told
// in the background, and the returned promise never rejects.
export function endAdminSession(): Promise<void> {
  const revoked = signOutAndRevoke()

  resetAdminAccess()

  return revoked
}
