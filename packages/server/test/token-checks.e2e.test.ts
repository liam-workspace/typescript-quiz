import { Logger } from "@nestjs/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import { createTestApp, type TestApp } from "./helpers/app.js"
import type { MintOptions } from "./helpers/token.js"

const EMAIL = "tom@example.com"
let counter = 0
const sub = () => {
  counter += 1

  return `token-checks-${counter}`
}

type Overrides = Partial<MintOptions>

/** Boots one app in `mode` and returns probes that assert the status themselves. */
function harness(mode: "enforce" | "report") {
  let app: TestApp | undefined = undefined

  beforeAll(async () => {
    app = await createTestApp({ tokenChecks: mode })
  })
  afterAll(async () => {
    await app?.close()
  })
  afterEach(() => vi.restoreAllMocks())

  const http = () => app!.http.getHttpServer() as App

  return {
    app: () => app!,
    http,
    /** POST /api/session with a minted token, or a raw Authorization header. */
    async student(
      status: number,
      overrides: Overrides = {},
      rawHeader?: string,
    ) {
      const token = await app!.mint({ sub: sub(), email: EMAIL, ...overrides })

      return request(http())
        .post("/api/session")
        .set("Authorization", rawHeader ?? `Bearer ${token}`)
        .expect(status)
    },
    /** GET /api/admin/overview; an isAdmin token by default (client quiz-admin-web). */
    async admin(status: number, overrides: Overrides = {}) {
      const token = await app!.mint({
        sub: sub(),
        email: EMAIL,
        isAdmin: true,
        ...overrides,
      })

      return request(http())
        .get("/api/admin/overview")
        .set("Authorization", `Bearer ${token}`)
        .expect(status)
    },
  }
}

describe("token checks: enforce", () => {
  const h = harness("enforce")

  it("admits a well-formed learner token", async () => {
    await h.student(201)
  })

  it("admits an array aud that contains a valid audience", async () => {
    await h.student(201, {
      audience: ["https://other.test", "https://auth.test"],
    })
  })

  it.each([
    ["a wrong issuer", { issuer: "https://evil.test" }, 401],
    ["no exp", { expiresAt: null }, 401],
    [
      "an expired token",
      { expiresAt: Math.floor(Date.now() / 1000) - 60 },
      401,
    ],
    ["a wrong audience", { audience: "https://other.test" }, 401],
    ["no audience", { audience: null }, 401],
    ["the admin-web client", { clientId: "quiz-admin-web" }, 403],
    [
      "the MCP client (an MCP token on a learner route)",
      { clientId: "quiz-admin-mcp", audience: "https://quiz.icovn.me/mcp" },
      403,
    ],
    ["no client_id", { clientId: null }, 403],
    ["no student role", { rolesByApp: {} }, 403],
    [
      "the student role under another app only",
      { rolesByApp: { other: ["student"] } },
      403,
    ],
    ["a service-account token", { serviceAccount: true, expiresAt: null }, 403],
  ] as Array<[string, Overrides, number]>)(
    "refuses a learner request with %s",
    async (_name, overrides, status) => {
      await h.student(status, overrides)
    },
  )

  it.each(["Bearer", "Bearer a.b", "Bearer a.!!!.c", "Basic abc"])(
    "answers a malformed Authorization header %j with 401, not 500",
    async (header) => {
      await h.student(401, {}, header)
    },
  )

  it("re-checks the student role on every request, not only at POST /session", async () => {
    const subject = sub()
    const granted = await h.app().mint({ sub: subject, email: EMAIL })
    const revoked = await h
      .app()
      .mint({ sub: subject, email: EMAIL, rolesByApp: {} })

    await request(h.http())
      .post("/api/session")
      .set("Authorization", `Bearer ${granted}`)
      .expect(201)
    await request(h.http())
      .get("/api/me")
      .set("Authorization", `Bearer ${granted}`)
      .expect(200)
    await request(h.http())
      .get("/api/me")
      .set("Authorization", `Bearer ${revoked}`)
      .expect(403)
  })

  it("admits the quiz admin role from rolesByApp, and a global admin, on admin routes", async () => {
    await h.admin(200, {
      isAdmin: false,
      rolesByApp: { "quiz-web": ["admin"] },
      clientId: "quiz-admin-web",
    })
    await h.admin(200, { clientId: "quiz-admin-mcp" })
  })

  it.each([
    [
      "the learner client even with the admin claim",
      { clientId: "quiz-web" },
      403,
    ],
    ["a student-only account", { isAdmin: false }, 403],
    ["an admin client but no role", { isAdmin: false, rolesByApp: {} }, 403],
    ["a wrong issuer", { issuer: "https://evil.test" }, 401],
    ["no exp", { expiresAt: null }, 401],
  ] as Array<[string, Overrides, number]>)(
    "refuses an admin request with %s",
    async (_name, overrides, status) => {
      await h.admin(status, overrides)
    },
  )
})

describe("token checks: report", () => {
  const h = harness("report")

  it("admits what enforce would refuse on the four claim checks, logging client id and audience but never the token", async () => {
    const warn = vi
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => undefined)
    const token = await h.app().mint({
      sub: sub(),
      email: EMAIL,
      clientId: "quiz-admin-mcp",
      issuer: "https://evil.test",
      audience: "https://elsewhere.test",
    })

    await request(h.http())
      .post("/api/session")
      .set("Authorization", `Bearer ${token}`)
      .expect(201)

    const lines = warn.mock.calls.map((call) => String(call[0]))
    expect(
      lines.some(
        (line) =>
          line.includes("client_id=quiz-admin-mcp") &&
          line.includes("aud=https://elsewhere.test"),
      ),
    ).toBe(true)
    expect(lines.join("\n")).not.toContain(token)
  })

  it("still enforces roles and service-token refusal in report mode", async () => {
    await h.student(403, { rolesByApp: {} })
    await h.student(403, { serviceAccount: true, expiresAt: null })
    await h.admin(403, { isAdmin: false })
  })
})
