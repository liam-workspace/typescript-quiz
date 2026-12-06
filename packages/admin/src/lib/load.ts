import { ApiError } from "./api-client.js"

export type Loaded<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false }

// One section of a screen failing must not take the whole screen with it.
export async function settle<T>(promise: Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, value: await promise }
  } catch {
    return { ok: false }
  }
}

// A 404 is an answer ("that quiz is not here"), not a failure to load.
export async function orNotFound<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise
  } catch (error) {
    if (error instanceof ApiError && error.problem.status === 404) {
      return null
    }

    throw error
  }
}

// The role was removed (or the token no longer carries it) while the admin
// was using the app.
export function isForbidden(error: unknown): boolean {
  return error instanceof ApiError && error.problem.status === 403
}
