import { createAuthedFetch } from "@liam-workspace/auth-client"
import {
  clearSessionAndRedirectToSignIn,
  getAuthClient,
  hasSession,
} from "./auth.js"

export class ApiError extends Error {
  public readonly status: number
  // The parsed response body, unchecked: read it with problemOf().
  public readonly problem: unknown

  public constructor(problem: unknown, status: number, message?: string) {
    super(message ?? `HTTP ${String(status)}`)
    this.problem = problem
    this.status = status
  }
}

let authed: typeof fetch | undefined = undefined

// Memoised so the library's single-flight token refresh is shared.
export function authedFetch(): typeof fetch {
  authed ??= createAuthedFetch(getAuthClient(), (input, init) =>
    globalThis.fetch(input, init),
  )

  return authed
}

export function resetApiClientForTests(): void {
  authed = undefined
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers)

  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json")
  }

  const request = { ...init, headers }
  const response = await (hasSession()
    ? authedFetch()(`/api${path}`, request)
    : fetch(`/api${path}`, request))

  return parseResponse<T>(response)
}

export type ErrorFactory = (body: unknown, status: number) => Error

const defaultError: ErrorFactory = (body, status) => new ApiError(body, status)

// One reading of a response for every caller: an error body that is not JSON
// (a proxy's HTML page, an empty 502) still becomes an error with its status.
export async function parseResponse<T>(
  response: Response,
  makeError: ErrorFactory = defaultError,
): Promise<T> {
  if (response.status === 401) {
    // The refresh already failed, or there was no session: start over.
    clearSessionAndRedirectToSignIn()
  }

  if (response.status === 204) {
    return undefined as T
  }

  const body: unknown = await response.json().catch(() => null)

  if (!response.ok || body === null) {
    throw makeError(body, response.status)
  }

  return body as T
}
