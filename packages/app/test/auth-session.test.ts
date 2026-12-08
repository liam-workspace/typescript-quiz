import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { isOwnedBy, currentSubject } from "../src/lib/attempt/owner.js"
import {
  completeSignIn,
  getAuthClient,
  hasSession,
  resetAuthClientForTests,
  sessionSub,
  signOut,
  watchSessionAcrossTabs,
} from "../src/lib/auth.js"
import { requestUrl } from "../src/test/requestUrl.js"
import { seedSession, tokenFor } from "../src/test/session.js"
import { tokenStore } from "../src/lib/tokenStore.js"

const ISSUER = "https://auth.test"
const DISCOVERY = `${ISSUER}/.well-known/openid-configuration`

function tokenResponse(sub: string, refresh: string): Response {
  return Response.json({
    access_token: tokenFor(sub),
    id_token: tokenFor(sub),
    refresh_token: refresh,
  })
}

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
} {
  let resolve: (value: T) => void = () => undefined
  const promise = new Promise<T>((done) => {
    resolve = done
  })

  return { promise, resolve }
}

function storageEvent(key: string | null): StorageEvent {
  return new StorageEvent("storage", { key })
}

describe("session storage", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_AUTH_ISSUER", ISSUER)
    vi.stubEnv("VITE_AUTH_CLIENT_ID", "quiz-web")
    vi.stubEnv("VITE_AUTH_REDIRECT_URI", "http://localhost:3000/callback")
    tokenStore.clear()
    resetAuthClientForTests()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    tokenStore.clear()
    resetAuthClientForTests()
  })

  describe("keyed by sub", () => {
    it("stores the sub with the tokens", () => {
      getAuthClient().setTokens({
        accessToken: tokenFor("sub-1"),
        idToken: tokenFor("sub-1"),
        refreshToken: "r1",
      })

      expect(tokenStore.get("sub")).toBe("sub-1")
      expect(sessionSub()).toBe("sub-1")
    })

    it("replaces everything the previous account left when the sub changes", () => {
      const client = getAuthClient()

      client.setTokens({
        accessToken: tokenFor("sub-1"),
        idToken: tokenFor("sub-1"),
        refreshToken: "r1",
      })
      tokenStore.set("pkce_verifier", "left-by-sub-1")
      client.setTokens({
        accessToken: tokenFor("sub-2"),
        idToken: tokenFor("sub-2"),
      })

      expect(tokenStore.get("sub")).toBe("sub-2")
      expect(tokenStore.get("refresh_token")).toBeNull()
      expect(tokenStore.get("pkce_verifier")).toBeNull()
    })

    it("keeps a rotated refresh token for the same account", () => {
      const client = getAuthClient()

      client.setTokens({
        accessToken: tokenFor("sub-1"),
        idToken: tokenFor("sub-1"),
        refreshToken: "r1",
      })
      client.setTokens({
        accessToken: tokenFor("sub-1"),
        idToken: tokenFor("sub-1"),
        refreshToken: "r2",
      })

      expect(tokenStore.get("refresh_token")).toBe("r2")
    })

    it("refuses tokens whose id token names nobody", () => {
      getAuthClient().setTokens({
        accessToken: "a",
        idToken: "not-a-jwt",
        refreshToken: "r",
      })

      expect(hasSession()).toBe(false)
      expect(tokenStore.get("refresh_token")).toBeNull()
    })

    it("signs a legacy session without a stored sub out, once, when the client starts", () => {
      tokenStore.set("access_token", tokenFor("sub-1"))
      tokenStore.set("id_token", tokenFor("sub-1"))
      tokenStore.set("refresh_token", "legacy-refresh")

      expect(getAuthClient().getTokens()).toBeNull()
      expect(hasSession()).toBe(false)
      expect(tokenStore.get("refresh_token")).toBeNull()
    })

    it("signs out a session whose id token disagrees with the stored sub", () => {
      seedSession("sub-1")
      tokenStore.set("sub", "sub-2")

      expect(sessionSub()).toBeNull()
      expect(getAuthClient().getTokens()).toBeNull()
      expect(hasSession()).toBe(false)
    })
  })

  describe("a refresh response", () => {
    function refreshWith(body: Record<string, unknown>): void {
      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.resolve(Response.json(body))),
      )
    }

    it("without an id token keeps the stored account and signs nobody out", async () => {
      seedSession("sub-1", { refresh: "r1" })
      refreshWith({ access_token: tokenFor("sub-1"), refresh_token: "r2" })

      await getAuthClient().refresh()

      expect(hasSession()).toBe(true)
      expect(tokenStore.get("sub")).toBe("sub-1")
      expect(tokenStore.get("id_token")).toBe(tokenFor("sub-1"))
      expect(tokenStore.get("refresh_token")).toBe("r2")
      expect(sessionSub()).toBe("sub-1")
    })

    it("without an id token but with an access token of another account replaces everything", async () => {
      seedSession("sub-1", { refresh: "r1" })
      refreshWith({ access_token: tokenFor("sub-2"), refresh_token: "r2" })

      await getAuthClient().refresh()

      expect(hasSession()).toBe(false)
      expect(tokenStore.get("sub")).toBeNull()
      expect(tokenStore.get("refresh_token")).toBeNull()
    })

    it("with an id token of another account replaces everything", async () => {
      seedSession("sub-1", { refresh: "r1" })
      refreshWith({
        access_token: tokenFor("sub-2"),
        id_token: tokenFor("sub-2"),
        refresh_token: "r2",
      })

      await getAuthClient().refresh()

      expect(tokenStore.get("sub")).toBe("sub-2")
      expect(tokenStore.get("access_token")).toBe(tokenFor("sub-2"))
      expect(tokenStore.get("refresh_token")).toBe("r2")
    })

    it("that lands after another tab signed out does not write the session back", async () => {
      seedSession("sub-1", { refresh: "r1" })

      const answer = deferred<Response>()

      vi.stubGlobal(
        "fetch",
        vi.fn(() => answer.promise),
      )

      const refreshing = getAuthClient()
        .refresh()
        .catch(() => null)

      tokenStore.clear()
      answer.resolve(tokenResponse("sub-1", "r2"))

      expect(await refreshing).toBeNull()
      expect(hasSession()).toBe(false)
      expect(tokenStore.get("refresh_token")).toBeNull()
      expect(tokenStore.get("sub")).toBeNull()
    })

    it.each([
      ["this tab signs out", () => signOut()],
      ["another tab signs out", () => tokenStore.clear()],
    ])(
      "does not write back when %s after the response arrived but before its body is read",
      async (_name, endSession) => {
        seedSession("sub-1", { refresh: "r1" })

        const body = deferred<unknown>()
        const reading = deferred<undefined>()
        const response = {
          ok: true,
          status: 200,
          json: () => {
            reading.resolve(undefined)

            return body.promise
          },
        }

        vi.stubGlobal(
          "fetch",
          vi.fn(() => Promise.resolve(response)),
        )

        const refreshing = getAuthClient()
          .refresh()
          .catch(() => null)

        await reading.promise
        endSession()
        body.resolve({
          access_token: tokenFor("sub-1"),
          id_token: tokenFor("sub-1"),
          refresh_token: "r2",
        })

        expect(await refreshing).toBeNull()
        expect(hasSession()).toBe(false)
        expect(tokenStore.get("refresh_token")).toBeNull()
        expect(tokenStore.get("sub")).toBeNull()
      },
    )

    it("does not complete a sign-in whose token body is still being read when this tab signs out", async () => {
      tokenStore.set("pkce_verifier", "v")

      const body = deferred<unknown>()
      const reading = deferred<undefined>()

      vi.stubGlobal(
        "fetch",
        vi.fn(() =>
          Promise.resolve({
            ok: true,
            status: 200,
            json: () => {
              reading.resolve(undefined)

              return body.promise
            },
          }),
        ),
      )

      const signingIn = getAuthClient()
        .handleCallback("http://localhost:3000/callback?code=c")
        .catch(() => null)

      await reading.promise
      signOut()
      body.resolve({
        access_token: tokenFor("sub-1"),
        id_token: tokenFor("sub-1"),
        refresh_token: "r1",
      })

      expect(await signingIn).toBeNull()
      expect(hasSession()).toBe(false)
      expect(tokenStore.get("refresh_token")).toBeNull()
    })

    it("that lands after another tab switched account does not overwrite it", async () => {
      seedSession("sub-1", { refresh: "r1" })

      const answer = deferred<Response>()

      vi.stubGlobal(
        "fetch",
        vi.fn(() => answer.promise),
      )

      const refreshing = getAuthClient()
        .refresh()
        .catch(() => null)

      seedSession("sub-2")
      answer.resolve(tokenResponse("sub-1", "r2"))
      await refreshing

      expect(tokenStore.get("sub")).toBe("sub-2")
      expect(tokenStore.get("refresh_token")).toBe("refresh-of-sub-2")
    })
  })

  describe("across tabs", () => {
    it("reloads when another tab signs out", () => {
      seedSession("sub-1")
      resetAuthClientForTests()

      const reload = vi.fn()
      const stop = watchSessionAcrossTabs(reload)

      tokenStore.clear()
      globalThis.dispatchEvent(storageEvent("pp.auth.sub"))

      expect(reload).toHaveBeenCalledTimes(1)
      stop()
    })

    it("reloads when another tab signs in as someone else", () => {
      seedSession("sub-1")
      resetAuthClientForTests()

      const reload = vi.fn()
      const stop = watchSessionAcrossTabs(reload)

      seedSession("sub-2")
      globalThis.dispatchEvent(storageEvent("pp.auth.access_token"))

      expect(reload).toHaveBeenCalledTimes(1)
      stop()
    })

    it("reloads when storage is cleared wholesale", () => {
      seedSession("sub-1")
      resetAuthClientForTests()

      const reload = vi.fn()
      const stop = watchSessionAcrossTabs(reload)

      tokenStore.clear()
      globalThis.dispatchEvent(storageEvent(null))

      expect(reload).toHaveBeenCalledTimes(1)
      stop()
    })

    it("ignores a token refresh of the same account", () => {
      seedSession("sub-1")
      resetAuthClientForTests()

      const reload = vi.fn()
      const stop = watchSessionAcrossTabs(reload)

      tokenStore.set("access_token", tokenFor("sub-1"))
      globalThis.dispatchEvent(storageEvent("pp.auth.access_token"))

      expect(reload).not.toHaveBeenCalled()
      stop()
    })

    it("ignores keys that are not this app's session keys", () => {
      seedSession("sub-1")
      resetAuthClientForTests()

      const reload = vi.fn()
      const stop = watchSessionAcrossTabs(reload)

      tokenStore.clear()
      globalThis.dispatchEvent(storageEvent("some.other.key"))
      globalThis.dispatchEvent(storageEvent("pp.auth.pkce_verifier"))
      globalThis.dispatchEvent(storageEvent("pp.last-student"))

      expect(reload).not.toHaveBeenCalled()
      stop()
    })

    it("does not react to this tab's own sign-out and stops when unsubscribed", () => {
      seedSession("sub-1")
      resetAuthClientForTests()

      const reload = vi.fn()
      const stop = watchSessionAcrossTabs(reload)

      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.reject(new TypeError("off"))),
      )
      signOut()
      globalThis.dispatchEvent(storageEvent("pp.auth.sub"))
      expect(reload).not.toHaveBeenCalled()

      stop()
      seedSession("sub-2")
      globalThis.dispatchEvent(storageEvent("pp.auth.sub"))
      expect(reload).not.toHaveBeenCalled()
    })
  })

  describe("sign-out races", () => {
    it("a token refresh that finishes after sign-out does not bring the session back", async () => {
      seedSession("sub-1", { refresh: "r1" })

      let finish: (response: Response) => void = () => undefined

      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL) =>
          requestUrl(input).includes("/token")
            ? new Promise<Response>((resolve) => {
                finish = resolve
              })
            : Promise.resolve(new Response(null, { status: 200 })),
        ),
      )

      const refreshing = getAuthClient()
        .refresh()
        .catch(() => null)

      signOut()
      finish(tokenResponse("sub-1", "r2"))

      expect(await refreshing).toBeNull()
      expect(hasSession()).toBe(false)
      expect(tokenStore.get("refresh_token")).toBeNull()
      expect(getAuthClient().getTokens()).toBeNull()
    })

    it("a sign-in whose session call is still running when the child signs out does not complete", async () => {
      vi.stubGlobal("location", { origin: "http://localhost:3000" })
      tokenStore.set("pkce_verifier", "v")

      const requested = deferred<undefined>()
      const session = deferred<Response>()

      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL) => {
          const url = requestUrl(input)

          if (url.includes("/token")) {
            return Promise.resolve(tokenResponse("sub-1", "r1"))
          }

          if (url === "/api/session") {
            requested.resolve(undefined)

            return session.promise
          }

          return Promise.reject(new TypeError("offline"))
        }),
      )

      const signingIn = completeSignIn("code").catch((error: unknown) => error)

      await requested.promise
      signOut()
      session.resolve(
        Response.json({
          id: "student-1",
          displayName: "T",
          email: null,
          level: "l",
          isAdmin: false,
          created: false,
        }),
      )

      expect(await signingIn).toBeInstanceOf(Error)
      expect(hasSession()).toBe(false)
      expect(localStorage.getItem("pp.last-student")).toBeNull()
    })

    it("a failed sign-in does not sign out a different session that began meanwhile", async () => {
      vi.stubGlobal("location", { origin: "http://localhost:3000" })
      tokenStore.set("pkce_verifier", "v")

      const requested = deferred<undefined>()
      const session = deferred<Response>()

      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL) => {
          const url = requestUrl(input)

          if (url.includes("/token")) {
            return Promise.resolve(tokenResponse("sub-1", "r1"))
          }

          if (url === "/api/session") {
            requested.resolve(undefined)

            return session.promise
          }

          return Promise.reject(new TypeError("offline"))
        }),
      )

      const signingIn = completeSignIn("code").catch((error: unknown) => error)

      await requested.promise
      signOut()
      seedSession("sub-2")
      session.resolve(new Response(null, { status: 403 }))
      await signingIn

      expect(tokenStore.get("sub")).toBe("sub-2")
    })
  })

  describe("sign-out revocation", () => {
    function provider(onRevoke: () => void = () => undefined) {
      return vi.fn((input: RequestInfo | URL, _init?: RequestInit) => {
        const url = requestUrl(input)

        if (url !== DISCOVERY) {
          onRevoke()
        }

        return Promise.resolve(
          url === DISCOVERY
            ? Response.json({
                revocation_endpoint: `${ISSUER}/token/revocation`,
              })
            : new Response(null, { status: 200 }),
        )
      })
    }

    it("clears the session first, then revokes the refresh token for quiz-web", async () => {
      seedSession("sub-1", { refresh: "secret-refresh" })

      const revoked = deferred<undefined>()
      const fetchMock = provider(() => {
        revoked.resolve(undefined)
      })

      vi.stubGlobal("fetch", fetchMock)
      signOut()

      expect(hasSession()).toBe(false)

      await revoked.promise

      const init = fetchMock.mock.calls[1]?.[1]

      expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual({
        token: "secret-refresh",
        token_type_hint: "refresh_token",
        client_id: "quiz-web",
      })
      expect(init).toMatchObject({ redirect: "error", keepalive: true })
    })

    it("signs out locally even when revocation fails, and logs nothing", async () => {
      seedSession("sub-1", { refresh: "secret-refresh" })

      const logs = [vi.spyOn(console, "error"), vi.spyOn(console, "warn")]

      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.reject(new TypeError("offline"))),
      )

      expect(() => {
        signOut()
      }).not.toThrow()
      expect(hasSession()).toBe(false)
      await Promise.resolve()

      for (const log of logs) {
        expect(log).not.toHaveBeenCalled()
      }
    })

    it("sends nothing when there is no refresh token", () => {
      tokenStore.set("access_token", tokenFor("sub-1"))
      tokenStore.set("id_token", tokenFor("sub-1"))
      tokenStore.set("sub", "sub-1")

      const fetchMock = provider()

      vi.stubGlobal("fetch", fetchMock)
      signOut()

      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe("offline data follows the account", () => {
    it("never treats one learner's queued attempt as another's after the sub changes", () => {
      const client = getAuthClient()
      const attemptOfOne = { ownerSub: "sub-1" }

      client.setTokens({
        accessToken: tokenFor("sub-1"),
        idToken: tokenFor("sub-1"),
        refreshToken: "r1",
      })
      expect(isOwnedBy(attemptOfOne, currentSubject())).toBe(true)

      client.setTokens({
        accessToken: tokenFor("sub-2"),
        idToken: tokenFor("sub-2"),
        refreshToken: "r2",
      })
      expect(currentSubject()).toBe("sub-2")
      expect(isOwnedBy(attemptOfOne, currentSubject())).toBe(false)

      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.reject(new TypeError("off"))),
      )
      signOut()
      expect(isOwnedBy(attemptOfOne, currentSubject())).toBe(false)
    })
  })
})
