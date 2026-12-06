import {
  createAuthClient,
  type AuthClient,
  type AuthClientConfig,
} from "@liam-workspace/auth-client"
import { savePostSignInRedirect, tokenStore } from "./storage.js"

export const SIGN_IN_PATH = "/sign-in"

export const CALLBACK_PATH = "/auth/callback"

export const NOT_ADMIN_PATH = "/not-admin"

const ADMIN_CLIENT_ID = "quiz-admin-web"

const SCOPES = ["openid", "email", "profile", "roles", "offline_access"]
const AUTHORIZE_URL_TIMEOUT_MS = 10_000

function readAuthConfig(): AuthClientConfig {
  // A LITERAL import.meta.env.KEY: Vite replaces only that form, and the
  // Docker entrypoint rewrites the __VITE_AUTH_ISSUER__ placeholder it leaves.
  const issuer = import.meta.env.VITE_AUTH_ISSUER as string | undefined

  if (!issuer) {
    throw new Error(
      "Auth is not configured: VITE_AUTH_ISSUER must be set (see packages/admin/.env.example).",
    )
  }

  return {
    issuer,
    clientId: ADMIN_CLIENT_ID,
    // From where the app runs, so localhost and production each match their
    // registered redirect URI exactly.
    redirectUri: `${globalThis.location.origin}${CALLBACK_PATH}`,
    scopes: SCOPES,
    storage: tokenStore,
    fetchFn: (input, init) => globalThis.fetch(input, init),
  }
}

let client: AuthClient | undefined = undefined

export function getAuthClient(): AuthClient {
  if (!client) {
    client = createAuthClient(readAuthConfig())
    client.onTokenChange((tokens) => {
      if (tokens) {
        tokenStore.set("access_token", tokens.accessToken)
        tokenStore.set("id_token", tokens.idToken)
      } else {
        tokenStore.remove("access_token")
        tokenStore.remove("id_token")
      }
    })

    const accessToken = tokenStore.get("access_token")
    const idToken = tokenStore.get("id_token")

    if (accessToken && idToken) {
      client.setTokens({
        accessToken,
        idToken,
        refreshToken: tokenStore.get("refresh_token") ?? undefined,
      })
    }
  }

  return client
}

export function resetAuthClientForTests(): void {
  client = undefined
}

export function hasSession(): boolean {
  return tokenStore.get("access_token") !== null
}

export function currentUser(): { name: string; email: string | null } | null {
  if (!hasSession()) {
    return null
  }

  const user = getAuthClient().getUser()

  return {
    name: user?.name ?? user?.email ?? "Admin",
    email: user?.email ?? null,
  }
}

// A request that hangs never rejects, so bound the discovery fetch: "failed,
// try again" is a state the sign-in screen can show.
export async function startSignIn(): Promise<void> {
  const url = await Promise.race([
    getAuthClient().getAuthorizationUrl(),
    new Promise<never>((_, reject) => {
      globalThis.setTimeout(() => {
        reject(new Error("Could not reach the sign-in service in time."))
      }, AUTHORIZE_URL_TIMEOUT_MS)
    }),
  ])

  globalThis.location.assign(url)
}

export async function completeSignIn(code: string): Promise<void> {
  const callback = new URL(`${globalThis.location.origin}${CALLBACK_PATH}`)

  callback.searchParams.set("code", code)
  await getAuthClient().handleCallback(callback.toString())
}

export function signOut(): void {
  client?.signOut()
  // Whatever the library kept, nothing outlives a sign-out.
  tokenStore.clear()
}

export function clearSessionAndRedirectToSignIn(): void {
  signOut()
  savePostSignInRedirect(
    `${globalThis.location.pathname}${globalThis.location.search}`,
  )
  globalThis.location.assign(SIGN_IN_PATH)
}
