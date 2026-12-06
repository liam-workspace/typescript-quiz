import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  endAdminSession,
  requireAdminAccess,
  resetAdminAccess,
} from "./admin-access.js"
import { resetApiClientForTests } from "./api-client.js"
import { resetAuthClientForTests } from "./auth.js"
import { readAndClearPostSignInRedirect, tokenStore } from "./storage.js"

function answer(status: number) {
  const fetch = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
    Promise.resolve(new Response(null, { status })),
  )

  vi.stubGlobal("fetch", fetch)

  return fetch
}

describe("requireAdminAccess", () => {
  beforeEach(() => {
    tokenStore.set("access_token", "access")
    tokenStore.set("id_token", "id")
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    tokenStore.clear()
    resetAdminAccess()
    resetAuthClientForTests()
    resetApiClientForTests()
    readAndClearPostSignInRedirect()
  })

  it("lets an admin through and asks the server only once", async () => {
    const fetch = answer(200)

    await requireAdminAccess("/quizzes")
    await requireAdminAccess("/learners")

    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0]?.[0]).toBe("/api/admin/me")
  })

  it("sends a visitor with no session to sign-in without any request", async () => {
    const fetch = answer(200)

    tokenStore.clear()
    await expect(
      requireAdminAccess("/quizzes?status=draft"),
    ).rejects.toMatchObject({
      options: { href: "/sign-in", replace: true },
    })

    expect(fetch).not.toHaveBeenCalled()
    expect(readAndClearPostSignInRedirect()).toBe("/quizzes?status=draft")
  })

  it("on 401 forgets the session and goes to sign-in", async () => {
    answer(401)
    await expect(requireAdminAccess("/results")).rejects.toMatchObject({
      options: { href: "/sign-in" },
    })

    expect(tokenStore.get("access_token")).toBeNull()
    expect(readAndClearPostSignInRedirect()).toBe("/results")
  })

  it("on 403 goes to the not-admin screen and keeps the session", async () => {
    answer(403)
    await expect(requireAdminAccess("/quizzes")).rejects.toMatchObject({
      options: { to: "/not-admin", replace: true },
    })

    expect(tokenStore.get("access_token")).toBe("access")
  })

  it("does not cache a failure", async () => {
    const fetch = answer(500)

    await expect(requireAdminAccess("/")).rejects.toThrow(/status 500/u)
    await expect(requireAdminAccess("/")).rejects.toThrow(/status 500/u)

    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

describe("endAdminSession", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    tokenStore.clear()
    resetAdminAccess()
    resetAuthClientForTests()
    resetApiClientForTests()
    readAndClearPostSignInRedirect()
  })

  it("clears the tokens and the cached admin check, so the next sign-in is verified again", async () => {
    const fetch = answer(200)

    tokenStore.set("access_token", "access")
    tokenStore.set("id_token", "id")
    await requireAdminAccess("/")
    endAdminSession()

    expect(tokenStore.get("access_token")).toBeNull()
    tokenStore.set("access_token", "other")
    tokenStore.set("id_token", "other-id")
    await requireAdminAccess("/")

    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
