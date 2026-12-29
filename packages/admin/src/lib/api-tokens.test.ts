import { afterEach, describe, expect, it, vi } from "vitest"
import { apiTokensApi } from "./api-tokens.js"

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("apiTokensApi", () => {
  it("lists, creates and revokes on /api/admin/api-tokens", async () => {
    const calls: Array<[string, string, unknown]> = []

    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      calls.push([init.method ?? "GET", url, init.body])

      return Promise.resolve(
        init.method === "DELETE"
          ? new Response(null, { status: 204 })
          : Response.json({ items: [] }),
      )
    })
    await apiTokensApi.list()
    await apiTokensApi.create({ name: "a", expiresInDays: 30 })
    await apiTokensApi.revoke("t 1")

    expect(calls).toEqual([
      ["GET", "/api/admin/api-tokens", undefined],
      ["POST", "/api/admin/api-tokens", '{"name":"a","expiresInDays":30}'],
      ["DELETE", "/api/admin/api-tokens/t%201", undefined],
    ])
  })
})
