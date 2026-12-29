import request from "supertest"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { GatewayConfig } from "../config.js"
import { createGatewayApp } from "./create-app.js"

const config: GatewayConfig = {
  publicOrigin: "https://mcp.example.test",
  apiBaseUrl: "https://api.example.test",
  port: 3100,
  bindHost: "127.0.0.1",
  apiTimeoutMs: 10_000,
  allowedOrigins: ["https://claude.ai"],
}
const HOST = "mcp.example.test"
const TOKEN = "qzt_secret-token-value"
const CHALLENGE = 'Bearer realm="quiz-mcp"'
const INIT = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "t", version: "1" },
  },
}
const rpcError = (code: number, message: string) => ({
  jsonrpc: "2.0",
  id: null,
  error: { code, message },
})

function stubApi(status = 200, headers: Record<string, string> = {}) {
  const fetchMock = vi
    .fn()
    .mockImplementation(() =>
      Promise.resolve(new Response("{}", { status, headers })),
    )
  vi.stubGlobal("fetch", fetchMock)

  return fetchMock
}

const post = (app = createGatewayApp(config)) =>
  request(app)
    .post("/mcp")
    .set("Host", HOST)
    .set("Accept", "application/json, text/event-stream")
const forwarded = (fetchMock: ReturnType<typeof stubApi>) =>
  (fetchMock.mock.calls[0] as [string, RequestInit])[1].headers

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("gateway authentication", () => {
  it.each([
    ["Authorization", `Bearer ${TOKEN}`],
    ["Authorization", `bearer ${TOKEN}`],
    ["X-Api-Key", TOKEN],
  ])("forwards a token sent as %s (%s) to the API", async (name, value) => {
    const fetchMock = stubApi()

    const res = await post().set(name, value).send(INIT).expect(200)

    expect(res.body).toMatchObject({ result: { serverInfo: {} } })
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://api.example.test/api/admin/me",
    )
    expect(forwarded(fetchMock)).toEqual({ "X-Api-Key": TOKEN })
  })

  it("accepts both headers when equal and refuses them when different", async () => {
    const fetchMock = stubApi()

    await post()
      .set("Authorization", `Bearer ${TOKEN}`)
      .set("X-Api-Key", TOKEN)
      .send(INIT)
      .expect(200)
    fetchMock.mockClear()
    const res = await post()
      .set("Authorization", `Bearer ${TOKEN}`)
      .set("X-Api-Key", "qzt_other")
      .send(INIT)
      .expect(400)

    expect(res.body).toEqual(rpcError(-32600, "Conflicting credentials"))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([
    ["no token", {}],
    ["another scheme", { Authorization: "Basic abc" }],
    ["an empty bearer", { Authorization: "Bearer " }],
  ])("challenges %s without calling the API", async (_name, headers) => {
    const fetchMock = stubApi()

    const res = await post()
      .set(headers as Record<string, string>)
      .send(INIT)
      .expect(401)

    expect(res.headers["www-authenticate"]).toBe(CHALLENGE)
    expect(res.body).toEqual(rpcError(-32001, "Authentication required"))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it.each([401, 403])(
    "challenges initialize when the API answers %s",
    async (status) => {
      stubApi(status)

      const res = await post().set("X-Api-Key", TOKEN).send(INIT).expect(401)

      expect(res.headers["www-authenticate"]).toBe(CHALLENGE)
      expect(res.body).toEqual(rpcError(-32001, "Authentication required"))
    },
  )

  it.each([500, 503, 302])(
    "fails closed on initialize when the probe gets %s",
    async (status) => {
      stubApi(status, { location: "https://evil.example.test/" })

      const res = await post().set("X-Api-Key", TOKEN).send(INIT).expect(502)

      expect(res.body).toEqual(rpcError(-32000, "Quiz API unavailable"))
    },
  )

  it("fails closed when the API cannot be reached, and passes on a rate limit", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("fetch failed")),
    )
    await post().set("X-Api-Key", TOKEN).send(INIT).expect(502)

    stubApi(429, { "retry-after": "7" })
    const res = await post().set("X-Api-Key", TOKEN).send(INIT).expect(429)

    expect(res.headers["retry-after"]).toBe("7")
    expect(res.body).toEqual(
      rpcError(-32000, "Rate limited by the quiz API, retry later"),
    )
  })

  it("replaces a tool call's response with the challenge once the token is revoked", async () => {
    stubApi(401)

    const res = await post()
      .set("X-Api-Key", TOKEN)
      .send({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "get_admin_overview", arguments: {} },
      })
      .expect(401)

    expect(res.headers["www-authenticate"]).toBe(CHALLENGE)
  })

  it("never writes the token to a log or a response", async () => {
    const written: string[] = []
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args) =>
        written.push(String(args)),
      )
    }
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, "write").mockImplementation((chunk) => {
        written.push(String(chunk))

        return true
      })
    }
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error(`bad ${TOKEN}`)))

    const first = await post().set("X-Api-Key", TOKEN).send(INIT)
    const second = await post()
      .set("X-Api-Key", TOKEN)
      .send({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "get_admin_overview", arguments: {} },
      })

    expect(written.join("") + first.text + second.text).not.toContain(TOKEN)
  })
})

describe("gateway edge", () => {
  it.each([
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-protected-resource/mcp",
    "/.well-known/oauth-authorization-server",
    "/.well-known/openid-configuration",
    "/register",
    "/",
  ])("answers 404 JSON at %s", async (path) => {
    const app = createGatewayApp(config)

    for (const res of [
      await request(app).get(path),
      await request(app).post(path),
    ]) {
      expect(res.status).toBe(404)
      expect(res.body).toEqual({ error: "not_found" })
    }
  })

  it("refuses a foreign Host with 400 and a foreign Origin with 403, before the token", async () => {
    const app = createGatewayApp(config)

    const host = await request(app)
      .post("/mcp")
      .set("Host", "evil.example.test")
      .send(INIT)
      .expect(400)
    expect(host.body).toEqual(rpcError(-32600, "Invalid Host header"))

    for (const origin of [
      "https://evil.example.test",
      config.publicOrigin,
      "null",
    ]) {
      const res = await post(app).set("Origin", origin).send(INIT).expect(403)
      expect(res.body).toEqual(rpcError(-32600, "Origin not allowed"))
    }
  })

  it("admits a listed Origin, a Host in any case, and loopback hosts for a loopback origin", async () => {
    stubApi()
    await post()
      .set("Host", "MCP.EXAMPLE.TEST")
      .set("Origin", "https://claude.ai")
      .set("X-Api-Key", TOKEN)
      .send(INIT)
      .expect(200)

    const local = createGatewayApp({
      ...config,
      publicOrigin: "http://localhost:3100",
    })
    await post(local)
      .set("Host", "127.0.0.1:9999")
      .set("X-Api-Key", TOKEN)
      .send(INIT)
      .expect(200)
  })

  it.each(["get", "delete", "put", "patch"] as const)(
    "answers %s /mcp with 405",
    async (verb) => {
      const client = request(createGatewayApp(config))
      const res = await client[verb]("/mcp").set("Host", HOST).expect(405)

      expect(res.headers.allow).toBe("POST")
      expect(res.body).toEqual(rpcError(-32600, "Method not allowed"))
    },
  )

  it.each([
    [
      "a batch",
      "[{}]",
      400,
      rpcError(-32600, "Invalid Request: batches are not supported"),
    ],
    ["bad JSON", "{", 400, rpcError(-32700, "Parse error")],
    ["a bare string", '"x"', 400, rpcError(-32700, "Parse error")],
    [
      "a huge body",
      JSON.stringify({ a: "x".repeat(300_000) }),
      413,
      rpcError(-32600, "Invalid Request: body too large"),
    ],
  ])("refuses %s", async (...[, body, status, expected]) => {
    const res = await post()
      .set("X-Api-Key", TOKEN)
      .set("Content-Type", "application/json")
      .send(body)
      .expect(status)

    expect(res.body).toEqual(expected)
  })

  it("refuses a compressed body", async () => {
    const res = await post()
      .set("X-Api-Key", TOKEN)
      .set("Content-Type", "application/json")
      .set("Content-Encoding", "gzip")
      .send("x")
      .expect(415)

    expect(res.body).toEqual(rpcError(-32600, "Invalid Request"))
  })
})
