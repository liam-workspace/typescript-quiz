import { afterEach, describe, expect, it, vi } from "vitest"
import { requestUrl as urlOf } from "../test/requestUrl.js"
import { revokeRefreshToken } from "./revoke.js"

const ISSUER = "https://auth.test"
const DISCOVERY = `${ISSUER}/.well-known/openid-configuration`

function provider(discovery: unknown, discoveryStatus = 200) {
  return vi.fn((input: RequestInfo | URL, _init?: RequestInit) =>
    Promise.resolve(
      urlOf(input) === DISCOVERY
        ? Response.json(discovery, { status: discoveryStatus })
        : new Response(null, { status: 200 }),
    ),
  )
}

const options = (fetchFn: typeof fetch) => ({
  issuer: ISSUER,
  clientId: "quiz-web",
  token: "secret-refresh-token",
  fetchFn,
})

describe("revokeRefreshToken", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("posts the token, its hint and the client id to the discovered endpoint", async () => {
    const fetchFn = provider({
      revocation_endpoint: `${ISSUER}/token/revocation`,
    })

    await revokeRefreshToken(options(fetchFn))

    const [url, init] = fetchFn.mock.calls[1] as [string, RequestInit]
    const body = init.body as URLSearchParams

    expect(fetchFn.mock.calls[0]?.[0]).toBe(DISCOVERY)
    expect(url).toBe(`${ISSUER}/token/revocation`)
    expect(init.method).toBe("POST")
    expect(init.keepalive).toBe(true)
    expect(Object.fromEntries(body)).toEqual({
      token: "secret-refresh-token",
      token_type_hint: "refresh_token",
      client_id: "quiz-web",
    })
  })

  it("never follows a redirect and keeps both requests alive past the page", async () => {
    const fetchFn = provider({
      revocation_endpoint: `${ISSUER}/token/revocation`,
    })

    await revokeRefreshToken(options(fetchFn))

    for (const call of fetchFn.mock.calls) {
      expect(call[1]).toMatchObject({ redirect: "error", keepalive: true })
    }

    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it.each([
    ["no revocation endpoint", { issuer: ISSUER }, 200],
    ["a non-string endpoint", { revocation_endpoint: 5 }, 200],
    [
      "an endpoint on another origin",
      { revocation_endpoint: "https://evil.test/revoke" },
      200,
    ],
    [
      "a failed discovery",
      { revocation_endpoint: `${ISSUER}/token/revocation` },
      500,
    ],
  ])("never sends the token with %s", async (_name, discovery, status) => {
    const fetchFn = provider(discovery, status)

    await revokeRefreshToken(options(fetchFn))

    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it("resolves when the network fails, and logs nothing", async () => {
    const logs = [
      vi.spyOn(console, "error"),
      vi.spyOn(console, "warn"),
      vi.spyOn(console, "log"),
    ]
    const fetchFn = vi.fn(() => Promise.reject(new TypeError("offline")))

    await expect(revokeRefreshToken(options(fetchFn))).resolves.toBeUndefined()

    for (const log of logs) {
      expect(log).not.toHaveBeenCalled()
    }
  })

  it("gives up after the timeout and still resolves", async () => {
    vi.useFakeTimers()

    const fetchFn = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("aborted", "AbortError"))
          })
        }),
    )
    let done = false
    const pending = revokeRefreshToken({
      ...options(fetchFn),
      timeoutMs: 3000,
    }).then(() => {
      done = true
    })

    await vi.advanceTimersByTimeAsync(2999)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await pending

    expect(done).toBe(true)
  })

  it("stops waiting on the revocation request itself, not only on discovery", async () => {
    vi.useFakeTimers()

    const fetchFn = vi.fn((input: RequestInfo | URL, init?: RequestInit) =>
      urlOf(input) === DISCOVERY
        ? Promise.resolve(
            Response.json({ revocation_endpoint: `${ISSUER}/revoke` }),
          )
        : new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("aborted", "AbortError"))
            })
          }),
    )
    const pending = revokeRefreshToken({ ...options(fetchFn), timeoutMs: 1000 })

    await vi.advanceTimersByTimeAsync(1000)
    await expect(pending).resolves.toBeUndefined()
  })
})
