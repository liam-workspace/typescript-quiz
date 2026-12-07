import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { seedSession } from "../test/session.js"
import {
  checkAdminAccess,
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

// A /api/admin/me that answers when the test says so.
function slowMe() {
  const waiting: Array<(status: number) => void> = []
  const fetch = vi.fn(
    (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Promise<Response>((resolve) => {
        waiting.push((status) => {
          resolve(new Response(null, { status }))
        })
      }),
  )

  vi.stubGlobal("fetch", fetch)

  return {
    fetch,
    reply(index: number, status: number): void {
      waiting[index]?.(status)
    },
  }
}

function cleanUp(): void {
  vi.unstubAllGlobals()
  tokenStore.clear()
  resetAdminAccess()
  resetAuthClientForTests()
  resetApiClientForTests()
  readAndClearPostSignInRedirect()
}

const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })

describe("requireAdminAccess", () => {
  beforeEach(() => {
    seedSession("admin-1")
  })
  afterEach(cleanUp)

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

  it("treats a session whose stored sub does not match its id token as no session", async () => {
    const fetch = answer(200)

    tokenStore.set("sub", "someone-else")
    await expect(requireAdminAccess("/")).rejects.toMatchObject({
      options: { href: "/sign-in" },
    })

    expect(fetch).not.toHaveBeenCalled()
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

    expect(tokenStore.get("access_token")).toBe("access-admin-1")
  })

  it("does not cache a failure", async () => {
    const fetch = answer(500)

    await expect(requireAdminAccess("/")).rejects.toThrow(/status 500/u)
    await expect(requireAdminAccess("/")).rejects.toThrow(/status 500/u)

    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it("does not let a cached success outlive the session", async () => {
    const fetch = answer(200)

    await requireAdminAccess("/")
    tokenStore.clear()

    await expect(requireAdminAccess("/quizzes")).rejects.toMatchObject({
      options: { href: "/sign-in" },
    })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("does not let one account's success pass for the next", async () => {
    const fetch = answer(200)

    await requireAdminAccess("/")
    seedSession("admin-2")
    await requireAdminAccess("/")

    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it("denies access when the session ends while the check is in flight", async () => {
    const me = slowMe()
    const pending = requireAdminAccess("/quizzes")

    await settle()
    void endAdminSession()
    me.reply(0, 200)

    await expect(pending).rejects.toMatchObject({
      options: { href: "/sign-in" },
    })
    await expect(requireAdminAccess("/quizzes")).rejects.toMatchObject({
      options: { href: "/sign-in" },
    })
    expect(me.fetch).toHaveBeenCalledTimes(1)
  })

  it("does not hand one account's answer to another that signed in meanwhile", async () => {
    const me = slowMe()
    const pending = requireAdminAccess("/quizzes")

    await settle()
    seedSession("admin-2")
    me.reply(0, 200)

    await expect(pending).rejects.toMatchObject({
      options: { href: "/sign-in" },
    })

    const next = requireAdminAccess("/quizzes")

    await settle()
    me.reply(1, 200)
    await expect(next).resolves.toBeUndefined()
  })

  it("does not sign the new account out over the old account's 401", async () => {
    const me = slowMe()
    const pending = requireAdminAccess("/quizzes")

    await settle()
    seedSession("admin-2")
    me.reply(0, 401)

    await expect(pending).rejects.toMatchObject({
      options: { href: "/sign-in" },
    })
    expect(tokenStore.get("access_token")).toBe("access-admin-2")
    expect(tokenStore.get("sub")).toBe("admin-2")
  })

  it("keeps a newer success when an older check fails late", async () => {
    const me = slowMe()
    const older = requireAdminAccess("/")

    await settle()
    resetAdminAccess()

    const newer = requireAdminAccess("/")

    await settle()
    me.reply(1, 200)
    await newer
    me.reply(0, 500)
    await expect(older).rejects.toThrow(/status 500/u)
    await requireAdminAccess("/")

    expect(me.fetch).toHaveBeenCalledTimes(2)
  })
})

describe("checkAdminAccess", () => {
  afterEach(cleanUp)

  it("says signed-out when the session changed while it waited", async () => {
    seedSession("admin-1")

    const me = slowMe()
    const pending = checkAdminAccess()

    await settle()
    tokenStore.clear()
    me.reply(0, 200)

    await expect(pending).resolves.toBe("signed-out")
  })
})

describe("endAdminSession", () => {
  afterEach(cleanUp)

  it("clears the tokens and the cached admin check, so the next sign-in is verified again", async () => {
    const fetch = answer(200)

    seedSession("admin-1")
    await requireAdminAccess("/")
    void endAdminSession()

    expect(tokenStore.get("access_token")).toBeNull()
    expect(tokenStore.get("sub")).toBeNull()
    seedSession("admin-1")
    await requireAdminAccess("/")

    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
