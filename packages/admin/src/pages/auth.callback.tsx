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
      href: await loadCallback(deps.code),
      replace: true,
      throw: true,
    })
  },
  pendingComponent: Working,
  errorComponent: CallbackError,
  component: Working,
})
