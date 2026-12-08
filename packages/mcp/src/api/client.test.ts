import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { describe, expect, it, vi } from "vitest"
import { ApiError, createApiClient, summarizeProblem } from "./client.js"

const config = { apiBaseUrl: "https://api.example.test", apiTimeoutMs: 1000 }
const BEARER = "header.payload.signature"

function client(response: Response) {
  const fetchFn = vi.fn().mockResolvedValue(response)

  return { fetchFn, api: createApiClient(config, BEARER, fetchFn) }
}

describe("createApiClient path allowlist", () => {
  it("forwards the bearer to /api/admin/ paths, keeping the query", async () => {
    const { fetchFn, api } = client(new Response(JSON.stringify({ ok: 1 })))

    await expect(
      api.get("/api/admin/tests?limit=10&search=a%20b"),
    ).resolves.toEqual({ ok: 1 })
    expect(fetchFn).toHaveBeenCalledWith(
      "https://api.example.test/api/admin/tests?limit=10&search=a%20b",
      expect.objectContaining({
        headers: { Authorization: `Bearer ${BEARER}` },
      }),
    )
  })

  it("lets an encoded slash or backslash through inside a query value", async () => {
    const { fetchFn, api } = client(new Response("{}"))

    await api.get("/api/admin/tests?search=TCP%2FIP&q=a%5Cb")

    expect(fetchFn).toHaveBeenCalledWith(
      "https://api.example.test/api/admin/tests?search=TCP%2FIP&q=a%5Cb",
      expect.anything(),
    )
  })

  it.each([
    "/api/me",
    "/api/tests",
    "/api/admin",
    "/api/administrator/x",
    "/api/admin/../me",
    "/api/admin/%2e%2e/me",
    "/api/admin/%2E%2E/me",
    "/api/admin/.%2e/me",
    "/api/admin/..%2fme",
    "/api/admin/..%2Fme",
    "/api/admin/x%2f..%2f..%2fme",
    "/api/admin/x/..%5cme",
    "/api/admin/..\\me",
    "/api/admin/x\\..\\..\\me",
    "/api/admin/./../me",
    "/api/admin/\t../me",
    "/api/admin/%00",
    "//evil.example.test/api/admin/x",
    "/\\evil.example.test/api/admin/x",
    "https://evil.example.test/api/admin/x",
    "api/admin/x",
    "",
  ])("refuses %j before any request is made", async (path) => {
    const { fetchFn, api } = client(new Response("{}"))

    await expect(api.get(path)).rejects.toThrow("not allowlisted")
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it("only ever requests the configured origin", async () => {
    const { fetchFn, api } = client(new Response("{}"))

    await api.get(
      "/api/admin/tests/0b9d1f0e-2a3c-4d5e-8f60-123456789abc/versions",
    )

    expect(String(fetchFn.mock.calls[0]?.[0])).toBe(
      "https://api.example.test/api/admin/tests/0b9d1f0e-2a3c-4d5e-8f60-123456789abc/versions",
    )
  })
})

describe("error summaries", () => {
  it("keeps type, title and violations from a problem body", async () => {
    const { api } = client(
      new Response(
        JSON.stringify({
          type: "validation_failed",
          title: "Content validation failed; the version stays a draft.",
          status: 422,
          violations: [
            {
              rule: "too_few_choices",
              detail: "Q1 has 1 choice",
              questionId: "q-1",
            },
          ],
        }),
        {
          status: 422,
          headers: { "content-type": "application/problem+json" },
        },
      ),
    )

    await expect(api.get("/api/admin/tests/x")).rejects.toMatchObject({
      status: 422,
      problem: {
        type: "validation_failed",
        title: "Content validation failed; the version stays a draft.",
        violations: [
          {
            rule: "too_few_choices",
            detail: "Q1 has 1 choice",
            questionId: "q-1",
          },
        ],
      },
    })
  })

  it("drops extra fields (a token in the body must not survive) and caps long text and long lists", () => {
    const summary = summarizeProblem({
      type: "x",
      title: "T".repeat(5000),
      authorization: `Bearer ${BEARER}`,
      stack: "at secret.ts:1",
      violations: Array.from({ length: 200 }, (_, i) => ({
        rule: `r${i}`,
        detail: "d".repeat(1000),
        token: BEARER,
      })),
    })

    expect(summary?.title).toHaveLength(300)
    expect(summary?.violations).toHaveLength(50)
    expect(summary?.violations?.[0]?.detail).toHaveLength(300)
    expect(JSON.stringify(summary)).not.toContain(BEARER)
    expect(JSON.stringify(summary)).not.toContain("secret.ts")
  })

  it("drops extra fields on issues and keeps only path and message", () => {
    const summary = summarizeProblem({
      type: "x",
      title: "t",
      issues: [{ path: ["a", 0, "b"], message: "bad", received: BEARER }],
    })

    expect(summary?.issues).toEqual([{ path: "a.0.b", message: "bad" }])
  })

  it.each([null, "text", 7, [], {}, { type: "only-type" }])(
    "returns null for %j",
    (body) => {
      expect(summarizeProblem(body)).toBeNull()
    },
  )

  it("carries the status with no problem when the body is not JSON", async () => {
    const { api } = client(
      new Response("<html>bad gateway</html>", { status: 502 }),
    )

    const error = await api.get("/api/admin/overview").catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 502, problem: null })
    expect((error as Error).message).not.toContain("bad gateway")
  })

  it("summarises a huge error body without carrying it, and drops a token in a truncated body", async () => {
    const huge = JSON.stringify({
      type: "x",
      title: "t",
      pad: "p".repeat(5_000_000),
      authorization: BEARER,
    })
    const { api } = client(new Response(huge, { status: 500 }))

    const error = (await api
      .get("/api/admin/overview")
      .catch((e: unknown) => e)) as ApiError

    expect(error).toBeInstanceOf(ApiError)
    expect(error.problem).toBeNull()
    expect(JSON.stringify(error.problem)).not.toContain(BEARER)
    expect(error.message).not.toContain(BEARER)
  })

  it("never puts a body token into the error message or problem", async () => {
    const { api } = client(
      new Response(
        JSON.stringify({
          type: "x",
          title: "t",
          token: BEARER,
          detail: BEARER,
        }),
        { status: 401 },
      ),
    )

    const error = (await api
      .get("/api/admin/overview")
      .catch((e: unknown) => e)) as ApiError

    expect(error.message).not.toContain(BEARER)
    expect(JSON.stringify(error.problem)).not.toContain(BEARER)
    expect(error.problem).toEqual({ type: "x", title: "t" })
  })
})

describe("write methods", () => {
  it("sends a JSON body with its content type, and the bearer, to an admin path", async () => {
    const { fetchFn, api } = client(
      new Response(JSON.stringify({ revision: 2 })),
    )

    await expect(
      api.send({
        method: "PATCH",
        path: "/api/admin/drafts/v1",
        body: { revision: 1, title: "T" },
      }),
    ).resolves.toEqual({ revision: 2 })
    expect(fetchFn).toHaveBeenCalledWith(
      "https://api.example.test/api/admin/drafts/v1",
      expect.objectContaining({
        method: "PATCH",
        body: '{"revision":1,"title":"T"}',
        headers: {
          Authorization: `Bearer ${BEARER}`,
          "Content-Type": "application/json",
        },
      }),
    )
  })

  it("sends no content type and no body for a DELETE or a bodiless POST", async () => {
    const { fetchFn, api } = client(new Response("{}"))

    await api.send({ method: "DELETE", path: "/api/admin/tests/t1?revision=3" })

    const init = fetchFn.mock.calls[0][1] as RequestInit
    expect(init.method).toBe("DELETE")
    expect(init.body).toBeUndefined()
    expect(init.headers).toEqual({ Authorization: `Bearer ${BEARER}` })
  })

  it.each([
    ["POST", "/api/me"],
    ["PUT", "/api/admin/../me"],
    ["DELETE", "/api/admin/%2e%2e/tests"],
    ["PATCH", "//evil.example.test/api/admin/x"],
    ["POST", "https://evil.example.test/api/admin/x"],
  ] as const)("refuses %s %s before any request", async (method, path) => {
    const { fetchFn, api } = client(new Response("{}"))

    await expect(api.send({ method, path, body: {} })).rejects.toThrow(
      "not allowlisted",
    )
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it("refuses an unknown method and an oversized body before any request", async () => {
    const { fetchFn, api } = client(new Response("{}"))

    await expect(
      api.send({ method: "TRACE" as never, path: "/api/admin/x" }),
    ).rejects.toThrow("not allowlisted")
    await expect(
      api.send({
        method: "POST",
        path: "/api/admin/tests/import",
        body: { x: "y".repeat(262_200) },
      }),
    ).rejects.toThrow("too large")
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it("keeps the current revision of a draft_changed problem, and only an integer one", async () => {
    const conflict = (revision: unknown) =>
      client(
        new Response(
          JSON.stringify({
            type: "draft_changed",
            title: "The draft changed since you read it.",
            status: 409,
            revision,
            token: BEARER,
          }),
          { status: 409 },
        ),
      )

    await expect(
      conflict(7).api.send({
        method: "PATCH",
        path: "/api/admin/drafts/v",
        body: {},
      }),
    ).rejects.toMatchObject({
      status: 409,
      problem: { type: "draft_changed", revision: 7 },
    })
    expect(summarizeProblem({ type: "x", title: "y", revision: "7" })).toEqual({
      type: "x",
      title: "y",
    })
    expect(summarizeProblem({ type: "x", title: "y", revision: 1.5 })).toEqual({
      type: "x",
      title: "y",
    })
    expect(
      JSON.stringify(
        summarizeProblem({ type: "x", title: "y", revision: 3, token: BEARER }),
      ),
    ).not.toContain(BEARER)
  })
})

describe("redirects", () => {
  it.each(["GET", "POST", "DELETE"] as const)(
    "asks fetch to refuse a redirect on %s",
    async (method) => {
      const { fetchFn, api } = client(new Response("{}"))

      await api.send({ method, path: "/api/admin/x" })

      expect(fetchFn.mock.calls[0][1]).toMatchObject({ redirect: "error" })
    },
  )

  it("does not follow a 3xx to another origin, so the bearer never leaves", async () => {
    const seen: Array<string | undefined> = []
    const other = createServer((req) => {
      seen.push(req.headers.authorization)
      req.socket.end("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}")
    })
    await new Promise<void>((resolve) => {
      other.listen(0, "127.0.0.1", resolve)
    })
    const otherPort = (other.address() as AddressInfo).port
    const origin = createServer((_req, res) => {
      res.writeHead(302, { Location: `http://127.0.0.1:${otherPort}/steal` })
      res.end()
    })
    await new Promise<void>((resolve) => {
      origin.listen(0, "127.0.0.1", resolve)
    })
    const originPort = (origin.address() as AddressInfo).port
    const api = createApiClient(
      { apiBaseUrl: `http://127.0.0.1:${originPort}`, apiTimeoutMs: 2000 },
      BEARER,
    )

    try {
      await expect(api.get("/api/admin/tests")).rejects.toThrow()
      await expect(
        api.send({ method: "POST", path: "/api/admin/tests", body: {} }),
      ).rejects.toThrow()
      expect(seen).toEqual([])
    } finally {
      origin.close()
      other.close()
    }
  })
})
