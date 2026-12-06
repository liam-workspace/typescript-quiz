import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError, apiFetch } from "./api-client.js"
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
})
