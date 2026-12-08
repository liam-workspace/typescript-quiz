import {
  createAuthClient,
  decodeIdToken,
  type AuthClient,
  type AuthClientConfig,
  type AuthTokens,
} from "@liam-workspace/auth-client"
import { revokeRefreshToken } from "./revoke.js"
import { isSessionKey, savePostSignInRedirect, tokenStore } from "./storage.js"

export const SIGN_IN_PATH = "/sign-in"

export const CALLBACK_PATH = "/auth/callback"

export const NOT_ADMIN_PATH = "/not-admin"

const ADMIN_CLIENT_ID = "quiz-admin-web"

const SCOPES = ["openid", "email", "profile", "roles", "offline_access"]
const AUTHORIZE_URL_TIMEOUT_MS = 10_000

// The library reads the body and then writes its tokens in the same
// continuation, so the check sits on json(): it runs after the body is in and
// before the library can store anything. A sign-out that lands at any point
// before that (here, or in another tab, which changes the stored sub) wins.
function guardedResponse(response: Response, ended: () => boolean): Response {
  return new Proxy(response, {
    get(target, prop) {
      if (prop === "json") {
        return async (): Promise<unknown> => {
          const body: unknown = await target.json()

          if (ended()) {
            throw new Error(
              "The session ended while the request was in flight.",
            )
          }

          return body
        }
      }

      const value: unknown = Reflect.get(target, prop, target)

      return typeof value === "function"
        ? (value as (...args: unknown[]) => unknown).bind(target)
        : value
    },
  })
}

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
    // A response that lands after this tab or another signed out or switched
    // account is dropped, not handed to the library: a refresh in flight would
    // otherwise write the session back over the sign-out.
    fetchFn: async (input, init) => {
      const started = { generation, sub: tokenStore.get("sub") }
      const response = await globalThis.fetch(input, init)

      return guardedResponse(
        response,
        () =>
          generation !== started.generation ||
          tokenStore.get("sub") !== started.sub,
      )
    },
  }
}

// Bumped by every sign-out in this tab.
let generation = 0

let client: AuthClient | undefined = undefined

// The sub this tab's session belongs to, as last stored by this tab.
let knownSub: string | null = tokenStore.get("sub")

// A refresh response may carry no id token (OIDC Core 12.2 makes it optional):
// the account is then the one already stored, unless the access token names
// another, and nothing is signed out.
function adoptWithoutIdToken(tokens: AuthTokens): void {
  const stored = tokenStore.get("sub")
  const accessSub = decodeIdToken(tokens.accessToken)?.sub

  if (
    stored === null ||
    (typeof accessSub === "string" && accessSub !== stored)
  ) {
    tokenStore.clear()
    knownSub = null

    return
  }

  tokenStore.set("access_token", tokens.accessToken)

  if (tokens.refreshToken) {
    tokenStore.set("refresh_token", tokens.refreshToken)
  }
}

// A new sub replaces everything the previous account left behind.
function adoptTokens(tokens: AuthTokens): void {
  if (typeof tokens.idToken !== "string" || tokens.idToken === "") {
    adoptWithoutIdToken(tokens)

    return
  }

  const sub = decodeIdToken(tokens.idToken)?.sub

  if (typeof sub !== "string" || sub === "") {
    tokenStore.clear()
    knownSub = null

    return
  }

  if (tokenStore.get("sub") !== sub) {
    tokenStore.clear()
  }

  tokenStore.set("access_token", tokens.accessToken)
  tokenStore.set("id_token", tokens.idToken)

  if (tokens.refreshToken) {
    tokenStore.set("refresh_token", tokens.refreshToken)
  }

  tokenStore.set("sub", sub)
  knownSub = sub
}

export function getAuthClient(): AuthClient {
  if (!client) {
    client = createAuthClient(readAuthConfig())
    client.onTokenChange((tokens) => {
      if (tokens) {
        adoptTokens(tokens)
      } else {
        tokenStore.remove("access_token")
        tokenStore.remove("id_token")
        tokenStore.remove("sub")
        knownSub = null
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
  knownSub = tokenStore.get("sub")
}

export function hasSession(): boolean {
  return tokenStore.get("access_token") !== null
}

// The account the stored session belongs to, or null. A session whose id token
// and stored sub disagree or are missing counts as no session: it grants nothing.
export function sessionSub(): string | null {
  const idToken = tokenStore.get("id_token")
  const stored = tokenStore.get("sub")

  if (!hasSession() || !idToken || !stored) {
    return null
  }

  return decodeIdToken(idToken)?.sub === stored ? stored : null
}

// Another tab signed out or switched account: this tab's screens belong to
// the old session, so start again from storage.
export function watchSessionAcrossTabs(
  reload: () => void = () => {
    globalThis.location.reload()
  },
): () => void {
  const onStorage = (event: StorageEvent): void => {
    if (event.key !== null && !isSessionKey(event.key)) {
      return
    }

    if (tokenStore.get("sub") !== knownSub) {
      reload()
    }
  }

  globalThis.addEventListener("storage", onStorage)

  return () => {
    globalThis.removeEventListener("storage", onStorage)
  }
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
  generation += 1
  client?.signOut()
  // Whatever the library kept, nothing outlives a sign-out.
  tokenStore.clear()
  // Without a client nothing else updates it, and the next storage event would reload.
  knownSub = null
}

// Local sign-out first and always; the provider is told afterwards, best effort.
export function signOutAndRevoke(): Promise<void> {
  const token = tokenStore.get("refresh_token")
  const issuer = import.meta.env.VITE_AUTH_ISSUER as string | undefined

  signOut()

  if (!token || !issuer) {
    return Promise.resolve()
  }

  return revokeRefreshToken({
    issuer,
    clientId: ADMIN_CLIENT_ID,
    token,
    fetchFn: (input, init) => globalThis.fetch(input, init),
  })
}

export function clearSessionAndRedirectToSignIn(): void {
  signOut()
  savePostSignInRedirect(
    `${globalThis.location.pathname}${globalThis.location.search}`,
  )
  globalThis.location.assign(SIGN_IN_PATH)
}
