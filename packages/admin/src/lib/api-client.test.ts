import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError, apiFetch } from "./api-client.js"
import { describeProblem, problemOf } from "./problem.js"
import { readAndClearPostSignInRedirect } from "./storage.js"

function stubFetch(status: number, body: unknown) {
  const fetch = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
    Promise.resolve(Response.json(body, { status })),
  )

  vi.stubGlobal("fetch", fetch)

  return fetch
}

describe("apiFetch", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    readAndClearPostSignInRedirect()
  })

  it("prefixes /api, parses the body and throws problems as ApiError", async () => {
    const fetch = stubFetch(200, { ok: true })

    await expect(apiFetch("/admin/overview")).resolves.toEqual({ ok: true })
    expect(fetch.mock.calls[0]?.[0]).toBe("/api/admin/overview")

    stubFetch(409, { type: "draft_changed", title: "Changed", status: 409 })
    await expect(apiFetch("/x")).rejects.toMatchObject({
      problem: { status: 409 },
    })
    await expect(apiFetch("/x")).rejects.toBeInstanceOf(ApiError)
  })

  it("on 401 goes to sign-in and remembers the page", async () => {
    const assign = vi.fn()

    vi.stubGlobal("location", {
      origin: "http://localhost:5174",
      pathname: "/quizzes",
      search: "?status=draft",
      assign,
    })
    stubFetch(401, { type: "unauthorized", title: "No", status: 401 })

    await expect(apiFetch("/admin/tests")).rejects.toBeInstanceOf(ApiError)

    expect(assign).toHaveBeenCalledWith("/sign-in")
    expect(readAndClearPostSignInRedirect()).toBe("/quizzes?status=draft")
  })

  it.each([
    [502, "<html>Bad gateway</html>"],
    [500, ""],
    [400, "not json"],
  ])(
    "turns a %i with a body that is not JSON into an ApiError with that status",
    async (status, text) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.resolve(new Response(text, { status }))),
      )

      const failure = await apiFetch("/x").catch((error: unknown) => error)

      expect(failure).toBeInstanceOf(ApiError)
      expect(failure).toMatchObject({ status, problem: null })
      expect(problemOf(failure)).toBeNull()
      expect(describeProblem(failure)).toBe("Something went wrong. Try again.")
    },
  )

  it("treats a 200 that is not JSON as a failure, not as data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(new Response("<html></html>", { status: 200 })),
      ),
    )

    await expect(apiFetch("/x")).rejects.toMatchObject({
      status: 200,
      problem: null,
    })
  })

  it("still answers a 204 with nothing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response(null, { status: 204 }))),
    )

    await expect(apiFetch("/x")).resolves.toBeUndefined()
  })
})
