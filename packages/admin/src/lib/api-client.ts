import { createAuthedFetch } from "@liam-workspace/auth-client"
import {
  clearSessionAndRedirectToSignIn,
  getAuthClient,
  hasSession,
} from "./auth.js"

export class ApiError extends Error {
  public readonly problem: {
    type: string
    title: string
    status: number
    detail?: string
  }

  public constructor(problem: ApiError["problem"]) {
    super(problem.type)
    this.problem = problem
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

  if (response.status === 401) {
    // The refresh already failed, or there was no session: start over.
    clearSessionAndRedirectToSignIn()
  }

  if (response.status === 204) {
    return undefined as T
  }

  const body: unknown = await response.json()

  if (!response.ok) {
    throw new ApiError(body as ApiError["problem"])
  }

  return body as T
}
