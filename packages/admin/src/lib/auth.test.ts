import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { idTokenFor, seedSession, urlOf } from "../test/session.js"
import {
  getAuthClient,
  resetAuthClientForTests,
  sessionSub,
  signOut,
  signOutAndRevoke,
  watchSessionAcrossTabs,
} from "./auth.js"
import { tokenStore } from "./storage.js"

afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
  tokenStore.remove("pkce_verifier")
  resetAuthClientForTests()
})

describe("the stored session", () => {
  beforeEach(() => {
    seedSession("admin-1", "refresh-1")
  })

  it("keeps the newest rotated refresh token for the same account", () => {
    getAuthClient().setTokens({
      accessToken: "access-2",
      idToken: idTokenFor("admin-1"),
      refreshToken: "refresh-2",
    })

    expect(tokenStore.get("refresh_token")).toBe("refresh-2")
    expect(tokenStore.get("access_token")).toBe("access-2")
    expect(sessionSub()).toBe("admin-1")
  })

  it("replaces everything the old account left when the sub changes", () => {
    tokenStore.set("pkce_verifier", "left-over")
    getAuthClient().setTokens({
      accessToken: "access-b",
      idToken: idTokenFor("admin-2"),
    })

    expect(tokenStore.get("pkce_verifier")).toBeNull()
    expect(tokenStore.get("refresh_token")).toBeNull()
    expect(tokenStore.get("access_token")).toBe("access-b")
    expect(tokenStore.get("sub")).toBe("admin-2")
    expect(sessionSub()).toBe("admin-2")
  })

  it("keeps the new account's refresh token when the sub changes", () => {
    getAuthClient().setTokens({
      accessToken: "access-b",
      idToken: idTokenFor("admin-2"),
      refreshToken: "refresh-b",
    })

    expect(tokenStore.get("refresh_token")).toBe("refresh-b")
  })

  it("stores nothing for tokens whose id token has no sub", () => {
    getAuthClient().setTokens({
      accessToken: "access-x",
      idToken: "not-a-jwt",
      refreshToken: "refresh-x",
    })

    expect(tokenStore.get("access_token")).toBeNull()
    expect(tokenStore.get("refresh_token")).toBeNull()
    expect(sessionSub()).toBeNull()
  })

  it("forgets the sub on sign-out", () => {
    getAuthClient().signOut()

    expect(tokenStore.get("sub")).toBeNull()
    expect(tokenStore.get("access_token")).toBeNull()
  })

  it("forgets the sub when signed out before any client was created", () => {
    const reload = vi.fn()

    resetAuthClientForTests()

    const stop = watchSessionAcrossTabs(reload)

    signOut()
    globalThis.dispatchEvent(
      new StorageEvent("storage", { key: "pp.admin.auth.sub" }),
    )
    stop()

    expect(reload).not.toHaveBeenCalled()
  })

  it("is no session when the id token and the stored sub disagree", () => {
    tokenStore.set("sub", "admin-2")

    expect(sessionSub()).toBeNull()
  })

  it("is no session without an id token", () => {
    tokenStore.remove("id_token")

    expect(sessionSub()).toBeNull()
  })
})

describe("watchSessionAcrossTabs", () => {
  const fire = (key: string | null) =>
    globalThis.dispatchEvent(new StorageEvent("storage", { key }))

  beforeEach(() => {
    seedSession("admin-1", "refresh-1")
    resetAuthClientForTests()
  })

  it("reloads when another tab signs out", () => {
    const reload = vi.fn()
    const stop = watchSessionAcrossTabs(reload)

    tokenStore.clear()
    fire("pp.admin.auth.sub")
    stop()

    expect(reload).toHaveBeenCalledTimes(1)
  })

  it("reloads when another tab switches account", () => {
    const reload = vi.fn()
    const stop = watchSessionAcrossTabs(reload)

    seedSession("admin-2")
    fire("pp.admin.auth.sub")
    stop()

    expect(reload).toHaveBeenCalledTimes(1)
  })

  it("reloads when storage is cleared wholesale", () => {
    const reload = vi.fn()
    const stop = watchSessionAcrossTabs(reload)

    tokenStore.clear()
    fire(null)
    stop()

    expect(reload).toHaveBeenCalledTimes(1)
  })

  it("leaves a refresh in another tab alone", () => {
    const reload = vi.fn()
    const stop = watchSessionAcrossTabs(reload)

    tokenStore.set("access_token", "refreshed")
    tokenStore.set("refresh_token", "refresh-2")
    fire("pp.admin.auth.access_token")
    fire("pp.admin.auth.refresh_token")
    stop()

    expect(reload).not.toHaveBeenCalled()
  })

  it("ignores keys that are not the admin session's", () => {
    const reload = vi.fn()
    const stop = watchSessionAcrossTabs(reload)

    tokenStore.clear()
    fire("something-else")
    stop()

    expect(reload).not.toHaveBeenCalled()
  })

  it("does not reload for this tab's own change of account", () => {
    const reload = vi.fn()
    const stop = watchSessionAcrossTabs(reload)

    getAuthClient().setTokens({
      accessToken: "access-b",
      idToken: idTokenFor("admin-2"),
    })
    fire("pp.admin.auth.sub")
    stop()

    expect(reload).not.toHaveBeenCalled()
  })

  it("stops listening once stopped", () => {
    const reload = vi.fn()

    watchSessionAcrossTabs(reload)()
    tokenStore.clear()
    fire("pp.admin.auth.sub")

    expect(reload).not.toHaveBeenCalled()
  })
})

describe("signOutAndRevoke", () => {
  it("signs out locally before the provider answers, then revokes", async () => {
    seedSession("admin-1", "refresh-1")

    let finishDiscovery: (response: Response) => void = () => undefined
    const fetchFn = vi.fn((input: RequestInfo | URL, _init?: RequestInit) =>
      urlOf(input).endsWith("openid-configuration")
        ? new Promise<Response>((resolve) => {
            finishDiscovery = resolve
          })
        : Promise.resolve(new Response(null, { status: 200 })),
    )

    vi.stubGlobal("fetch", fetchFn)

    const done = signOutAndRevoke()

    expect(tokenStore.get("access_token")).toBeNull()
    expect(tokenStore.get("refresh_token")).toBeNull()
    expect(tokenStore.get("sub")).toBeNull()

    finishDiscovery(
      Response.json({
        revocation_endpoint: "https://auth.test/token/revocation",
      }),
    )
    await done

    const [url, init] = fetchFn.mock.calls[1] as [string, RequestInit]

    expect(url).toBe("https://auth.test/token/revocation")
    expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({
      token: "refresh-1",
      token_type_hint: "refresh_token",
      client_id: "quiz-admin-web",
    })
  })

  it("finishes locally and resolves when the provider is unreachable", async () => {
    seedSession("admin-1", "refresh-1")
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("offline"))),
    )

    await expect(signOutAndRevoke()).resolves.toBeUndefined()

    expect(tokenStore.get("access_token")).toBeNull()
  })

  it("asks nothing of the provider when there is no refresh token", async () => {
    seedSession("admin-1")

    const fetchFn = vi.fn()

    vi.stubGlobal("fetch", fetchFn)
    await signOutAndRevoke()

    expect(fetchFn).not.toHaveBeenCalled()
    expect(tokenStore.get("access_token")).toBeNull()
  })
})

describe("a refresh response", () => {
  function refreshWith(body: Record<string, unknown>): void {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(Response.json(body))),
    )
  }

  beforeEach(() => {
    seedSession("admin-1", "refresh-1")
  })

  it("without an id token keeps the stored account and signs nobody out", async () => {
    refreshWith({ access_token: "access-2", refresh_token: "refresh-2" })

    await getAuthClient().refresh()

    expect(tokenStore.get("access_token")).toBe("access-2")
    expect(tokenStore.get("refresh_token")).toBe("refresh-2")
    expect(tokenStore.get("id_token")).toBe(idTokenFor("admin-1"))
    expect(sessionSub()).toBe("admin-1")
  })

  it("without an id token but with an access token of another account replaces everything", async () => {
    refreshWith({
      access_token: idTokenFor("admin-2"),
      refresh_token: "refresh-2",
    })

    await getAuthClient().refresh()

    expect(tokenStore.get("sub")).toBeNull()
    expect(tokenStore.get("refresh_token")).toBeNull()
    expect(sessionSub()).toBeNull()
  })

  it("with an id token of another account replaces everything", async () => {
    refreshWith({
      access_token: "access-b",
      id_token: idTokenFor("admin-2"),
      refresh_token: "refresh-b",
    })

    await getAuthClient().refresh()

    expect(tokenStore.get("sub")).toBe("admin-2")
    expect(tokenStore.get("refresh_token")).toBe("refresh-b")
  })

  it("that lands after another tab signed out does not write the session back", async () => {
    let answer: (response: Response) => void = () => undefined

    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            answer = resolve
          }),
      ),
    )

    const refreshing = getAuthClient()
      .refresh()
      .catch(() => null)

    tokenStore.clear()
    answer(
      Response.json({
        access_token: "access-2",
        id_token: idTokenFor("admin-1"),
        refresh_token: "refresh-2",
      }),
    )

    expect(await refreshing).toBeNull()
    expect(tokenStore.get("access_token")).toBeNull()
    expect(tokenStore.get("refresh_token")).toBeNull()
    expect(tokenStore.get("sub")).toBeNull()
  })

  it("that lands after this tab signed out does not write the session back", async () => {
    let answer: (response: Response) => void = () => undefined

    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            answer = resolve
          }),
      ),
    )

    const refreshing = getAuthClient()
      .refresh()
      .catch(() => null)

    signOut()
    answer(
      Response.json({
        access_token: "access-2",
        id_token: idTokenFor("admin-1"),
        refresh_token: "refresh-2",
      }),
    )

    expect(await refreshing).toBeNull()
    expect(tokenStore.get("access_token")).toBeNull()
    expect(tokenStore.get("refresh_token")).toBeNull()
  })
})

describe("a sign-in in flight when this tab signs out", () => {
  it("does not complete", async () => {
    tokenStore.set("pkce_verifier", "verifier")

    let answer: (response: Response) => void = () => undefined

    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            answer = resolve
          }),
      ),
    )

    const signingIn = getAuthClient()
      .handleCallback(`${globalThis.location.origin}/callback?code=c`)
      .catch(() => null)

    signOut()
    answer(
      Response.json({
        access_token: "access-1",
        id_token: idTokenFor("admin-1"),
        refresh_token: "refresh-1",
      }),
    )

    expect(await signingIn).toBeNull()
    expect(tokenStore.get("access_token")).toBeNull()
    expect(tokenStore.get("sub")).toBeNull()
  })
})

describe("a sign-out that lands while the token body is being read", () => {
  function slowBody() {
    let resolveBody: (value: unknown) => void = () => undefined
    let reading: () => void = () => undefined
    const read = new Promise<void>((resolve) => {
      reading = resolve
    })
    const body = new Promise<unknown>((resolve) => {
      resolveBody = resolve
    })

    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => {
            reading()

            return body
          },
        }),
      ),
    )

    return { read, resolveBody }
  }

  const tokens = {
    access_token: "access-2",
    id_token: idTokenFor("admin-1"),
    refresh_token: "refresh-2",
  }

  it.each([
    ["this tab signs out", () => signOut()],
    ["another tab signs out", () => tokenStore.clear()],
  ])("a refresh is not written back when %s", async (_name, endSession) => {
    seedSession("admin-1", "refresh-1")

    const { read, resolveBody } = slowBody()
    const refreshing = getAuthClient()
      .refresh()
      .catch(() => null)

    await read
    endSession()
    resolveBody(tokens)

    expect(await refreshing).toBeNull()
    expect(tokenStore.get("access_token")).toBeNull()
    expect(tokenStore.get("refresh_token")).toBeNull()
    expect(tokenStore.get("sub")).toBeNull()
  })

  it("a sign-in is not completed when this tab signs out", async () => {
    tokenStore.set("pkce_verifier", "verifier")

    const { read, resolveBody } = slowBody()
    const signingIn = getAuthClient()
      .handleCallback(`${globalThis.location.origin}/callback?code=c`)
      .catch(() => null)

    await read
    signOut()
    resolveBody(tokens)

    expect(await signingIn).toBeNull()
    expect(tokenStore.get("access_token")).toBeNull()
    expect(tokenStore.get("refresh_token")).toBeNull()
  })
})
