import { createFileRoute, redirect } from "@tanstack/react-router"
import {
  SIGN_IN_PATH,
  completeSignIn as completeSignInImpl,
} from "../lib/auth.js"
import { readAndClearPostSignInRedirect as readImpl } from "../lib/storage.js"

export interface LoadCallbackDeps {
  readonly completeSignIn: (code: string) => Promise<void>
  readonly readAndClearPostSignInRedirect: () => string | null
}

const defaults: LoadCallbackDeps = {
  completeSignIn: completeSignInImpl,
  readAndClearPostSignInRedirect: readImpl,
}

// Exchanges the code and returns where to go. The admin check runs when that
// page loads, so a non-admin ends up on /not-admin from there.
export async function loadCallback(
  code: string | undefined,
  deps: LoadCallbackDeps = defaults,
): Promise<string> {
  if (!code) {
    throw new Error(
      "The sign-in callback was reached with no authorization code.",
    )
  }

  await deps.completeSignIn(code)

  return deps.readAndClearPostSignInRedirect() ?? "/"
}

const exchanges = new Map<string, Promise<string>>()

// An authorization code and its PKCE verifier are single use, and a router can
// run a loader again (invalidation, a retried load). Share one exchange per
// code so a repeat gets the first run's answer instead of a spent verifier.
// A rejected exchange stays cached on purpose: its PKCE verifier is already consumed.
export function loadCallbackOnce(
  code: string | undefined,
  deps: LoadCallbackDeps = defaults,
): Promise<string> {
  if (!code) {
    return loadCallback(code, deps)
  }

  const existing = exchanges.get(code)

  if (existing) {
    return existing
  }

  const started = loadCallback(code, deps)

  exchanges.set(code, started)

  return started
}

export function resetCallbackExchangesForTests(): void {
  exchanges.clear()
}

function Working() {
  return (
    <main className="hero">
      <p role="status" className="sub">
        Signing you in…
      </p>
    </main>
  )
}

function CallbackError() {
  return (
    <main className="hero">
      <h1 className="title" tabIndex={-1} data-title>
        We could not finish signing you in
      </h1>
      <p role="alert" className="sub">
        The sign-in link may have expired. Try again from the start.
      </p>
      <a className="btn big block" href={SIGN_IN_PATH}>
        Back to sign in
      </a>
    </main>
  )
}

export const Route = createFileRoute("/auth/callback")({
  validateSearch: (search: Record<string, unknown>) => ({
    code: typeof search.code === "string" ? search.code : undefined,
  }),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    redirect({
      href: await loadCallbackOnce(deps.code),
      replace: true,
      throw: true,
    })
  },
  pendingComponent: Working,
  errorComponent: CallbackError,
  component: Working,
})
