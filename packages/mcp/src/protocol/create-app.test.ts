import request from "supertest"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { GatewayConfig } from "../config.js"
import { createGatewayApp } from "./create-app.js"

const config: GatewayConfig = {
  publicOrigin: "https://mcp.example.test",
  authorizationServer: "https://auth.example.test",
  apiBaseUrl: "https://api.example.test",
  port: 3100,
  bindHost: "127.0.0.1",
  apiTimeoutMs: 10_000,
  allowedOrigins: [],
}

describe("createGatewayApp", () => {
  afterEach(() => vi.unstubAllGlobals())
  it("serves protected-resource discovery and only accepts POST for MCP", async () => {
    const app = createGatewayApp(config)
    await request(app)
      .get("/.well-known/oauth-protected-resource")
      .expect(200)
      .expect("Content-Type", /json/)
      .expect(({ body }) =>
        expect(
          (body as { authorization_servers: unknown }).authorization_servers,
        ).toEqual([config.authorizationServer]),
      )
    await request(app).get("/mcp").expect("Allow", "POST").expect(405)
    await request(app).delete("/mcp").expect("Allow", "POST").expect(405)
  })

  it("refuses a request before protocol handling when its host is not public", async () => {
    await request(createGatewayApp(config))
      .post("/mcp")
      .set("Host", "evil.example.test")
      .send({ jsonrpc: "2.0", id: 1, method: "initialize" })
      .expect(403)
  })

  it("challenges an initialize request when the API rejects its bearer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 401 })),
    )
    await request(createGatewayApp(config))
      .post("/mcp")
      .set("Host", "mcp.example.test")
      .set("Authorization", "Bearer aaa.bbb.ccc")
      .send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })
      .expect("WWW-Authenticate", /resource_metadata/)
      .expect(401)
  })

  it("probes /api/admin/me on initialize", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 401 }))
    vi.stubGlobal("fetch", fetchMock)

    await request(createGatewayApp(config))
      .post("/mcp")
      .set("Host", "mcp.example.test")
      .set("Authorization", "Bearer aaa.bbb.ccc")
      .send({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} })
      .expect(401)

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://api.example.test/api/admin/me",
    )
  })

  it("answers 403 with the not-a-quiz-admin JSON-RPC error when the token is not an admin's", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ type: "admin_required", title: "x", status: 403 }),
          {
            status: 403,
            headers: { "content-type": "application/problem+json" },
          },
        ),
      ),
    )

    const res = await request(createGatewayApp(config))
      .post("/mcp")
      .set("Host", "mcp.example.test")
      .set("Authorization", "Bearer aaa.bbb.ccc")
      .send({ jsonrpc: "2.0", id: 7, method: "initialize", params: {} })
      .expect(403)

    expect(res.body).toEqual({
      jsonrpc: "2.0",
      id: 7,
      error: { code: -32001, message: "This account is not a quiz admin." },
    })
    expect(JSON.stringify(res.body)).not.toContain("aaa.bbb.ccc")
  })

  it.each([
    ["a 500", () => new Response(null, { status: 500 })],
    ["a 503", () => new Response(null, { status: 503 })],
    [
      "a redirect",
      () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://evil.example.test/" },
        }),
    ],
  ])(
    "fails closed on initialize when the probe gets %s",
    async (_name, make) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation(() => Promise.resolve(make())),
      )

      const res = await request(createGatewayApp(config))
        .post("/mcp")
        .set("Host", "mcp.example.test")
        .set("Authorization", "Bearer aaa.bbb.ccc")
        .send({ jsonrpc: "2.0", id: 9, method: "initialize", params: {} })
        .expect(503)

      expect(res.body).toMatchObject({
        jsonrpc: "2.0",
        id: 9,
        error: { code: -32002 },
      })
    },
  )

  it("fails closed on initialize when the probe cannot reach the API", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("fetch failed")),
    )

    await request(createGatewayApp(config))
      .post("/mcp")
      .set("Host", "mcp.example.test")
      .set("Authorization", "Bearer aaa.bbb.ccc")
      .send({ jsonrpc: "2.0", id: 9, method: "initialize", params: {} })
      .expect(503)
  })
})
