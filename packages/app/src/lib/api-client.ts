import { createAuthedFetch } from "@liam-workspace/auth-client"
import { accessHold, holdReasonOf } from "./access-hold.js"
import {
  clearSessionAndRedirectToSignIn,
  getAuthClient,
  hasSession,
  isCurrentSession,
  sessionEpoch,
} from "./auth.js"
import { getDevBearerToken } from "./dev-auth.js"
import { networkStore } from "./network.js"
import { parseProblem, unreadableProblem, type Problem } from "./problem.js"

export class ApiError extends Error {
  public readonly problem: Problem
  /**
   * Whether `problem` is a document our API sent. False for an error that
   * only carries a status (an intermediary's HTML page, an empty body): such
   * a response is no verdict on the request and must not be treated as one.
   */
  public readonly readable: boolean

  public constructor(problem: Problem, readable = true) {
    super(problem.type)
    this.problem = problem
    this.readable = readable
  }

  public get status(): number {
    return this.problem.status
  }
}

// A thin proxy that looks up `globalThis.fetch` on every call rather than
// closing over whatever `fetch` was at construction time -- the same
// reason `auth.ts`'s `readAuthConfig` does this for the OIDC client
// itself. Without it, a test that stubs `globalThis.fetch` after this
// memoized instance already exists would be silently ignored.
const proxyFetch: typeof fetch = (input, init) => globalThis.fetch(input, init)

let authedFetch: typeof fetch | undefined = undefined

/**
 * `createAuthedFetch` attaches the current bearer token and, on a `401`,
 * does a single-flight refresh (de-duped across concurrent callers) plus
 * one retry before giving the `401` back -- exactly Task 2 Step 5's "an
 * expired access token is refreshed using the stored refresh token
 * WITHOUT sending the child back to sign-in". Memoized so that
 * single-flight de-dupe actually applies across separate `apiFetch` calls
 * made around the same time, not just within one.
 */
function getAuthedFetch(): typeof fetch {
  authedFetch ??= createAuthedFetch(getAuthClient(), proxyFetch)

  return authedFetch
}

/** Test-only seam, mirroring `auth.ts`'s `resetAuthClientForTests`. */
export function resetApiClientForTests(): void {
  authedFetch = undefined
}

/**
 * Real session (`tokenStore`, via `hasSession()`) takes priority over
 * `VITE_DEV_AUTH`'s pre-issued token -- a dev token never shadows a real
 * signed-in session (plan, Task 1 Step 3). Only a real session gets the
 * refresh-on-401 treatment: a raw dev bearer token has no refresh token
 * behind it to retry with.
 */
function sendRequest(url: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers)

  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json")
  }

  if (hasSession()) {
    return getAuthedFetch()(url, { ...init, headers })
  }

  const token = getDevBearerToken()

  if (token && !headers.has("authorization")) {
    headers.set("authorization", `Bearer ${token}`)
  }

  return fetch(url, { ...init, headers })
}

/**
 * `fetch` rejects with a TypeError when the request could not be made at
 * all (offline, DNS, refused). Anything else is not a connectivity fact.
 * Any response, whatever its status, proves the server is reachable.
 */
async function sendReportingConnectivity(
  url: string,
  init: RequestInit,
): Promise<Response> {
  try {
    const response = await sendRequest(url, init)

    networkStore.reportFetchSuccess()

    return response
  } catch (error) {
    if (error instanceof TypeError) {
      networkStore.reportFetchFailure()
    }

    throw error
  }
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const epoch = sessionEpoch()
  const response = await sendReportingConnectivity(`/api${path}`, init)

  if (response.status === 401 && isCurrentSession(epoch)) {
    // Either there was no session to refresh, or a real one's refresh
    // token was itself rejected -- either way, a stale local session
    // cannot be trusted, so clear it and send the child back to sign-in
    // rather than leaving them on a dead screen with a running clock.
    // Only the session that sent the request is ended: a 401 that comes back
    // after a sign-out or a different account's sign-in belongs to nobody.
    // Deliberately does NOT touch AnswerQueue/IndexedDB: queued answers
    // must still be there after they sign back in.
    clearSessionAndRedirectToSignIn()
  }

  if (response.status === 204) {
    return undefined as T
  }

  // An error body that is not JSON (a proxy's HTML page, an empty 502) still
  // becomes an ApiError with the response's status, never a SyntaxError.
  const body: unknown = await response.json().catch(() => null)

  if (!response.ok || body === null) {
    // A paused or role-less account: remember it so the root shows the
    // paused screen and unsent work is held, then fail the request as usual.
    const reason = holdReasonOf(response.status, body)

    if (reason !== null) {
      accessHold.hold(reason)
    }

    const problem = parseProblem(body, response.status)

    throw new ApiError(
      problem ?? unreadableProblem(response.status),
      problem !== null,
    )
  }

  return body as T
}
