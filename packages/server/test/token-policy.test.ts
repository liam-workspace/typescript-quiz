import "reflect-metadata"
import { Logger } from "@nestjs/common"
import type { JwtClaims } from "@liam-workspace/node-auth-server"
import { afterEach, describe, expect, it, vi } from "vitest"
import { loadAuthPolicy } from "../src/auth/auth-policy.js"
import {
  applyTokenChecks,
  hasStudentRole,
  isQuizAdmin,
  readTokenFacts,
  tokenRefusals,
} from "../src/auth/token-policy.js"

const policy = loadAuthPolicy({ AUTH_ISSUER: "https://auth.test" })
const NOW = 1_000_000

function token(payload: unknown): string {
  const part = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString("base64url")

  return `Bearer ${part({ alg: "RS256", kid: "k" })}.${part(payload)}.sig`
}

function claims(overrides: Partial<JwtClaims> = {}): JwtClaims {
  return {
    sub: "s",
    email: "a@b.c",
    roles: [],
    rolesByApp: {},
    scopes: [],
    clientId: "quiz-web",
    tenant: null,
    isAdmin: false,
    isServiceAccount: false,
    ...overrides,
  }
}

describe("readTokenFacts", () => {
  it("reads iss, exp and a string aud", () => {
    expect(readTokenFacts(token({ iss: "i", aud: "a", exp: 5 }))).toEqual({
      iss: "i",
      aud: ["a"],
      exp: 5,
    })
  })

  it("reads an array aud and drops non-strings", () => {
    expect(readTokenFacts(token({ aud: ["a", 7, "b"] })).aud).toEqual([
      "a",
      "b",
    ])
  })

  it.each([
    undefined,
    "",
    "Bearer",
    "Bearer a.b",
    "Bearer a.!!!.c",
    `Bearer a.${Buffer.from("[1]").toString("base64url")}.c`,
    `Bearer a.${Buffer.from("not json").toString("base64url")}.c`,
  ])("never throws and reads nothing from %j", (header) => {
    expect(readTokenFacts(header)).toEqual({ iss: null, aud: [], exp: null })
  })
})

describe("tokenRefusals", () => {
  const good = {
    iss: "https://auth.test",
    aud: ["https://auth.test"],
    exp: NOW + 60,
  }
  const run = (
    facts: Partial<typeof good> & { aud?: string[] },
    clientId: string | null,
    kind: "student" | "admin",
  ) =>
    tokenRefusals({
      facts: { ...good, ...facts },
      clientId,
      kind,
      policy,
      nowSeconds: NOW,
    })

  it("accepts a student token on a student route and an admin token on an admin route", () => {
    expect(run({}, "quiz-web", "student")).toEqual([])
    expect(run({}, "quiz-admin-web", "admin")).toEqual([])
    expect(run({}, "quiz-admin-mcp", "admin")).toEqual([])
  })

  it("accepts the MCP audience", () => {
    expect(
      run({ aud: ["https://quiz.icovn.me/mcp"] }, "quiz-admin-mcp", "admin"),
    ).toEqual([])
  })

  it("refuses a wrong issuer, a missing or past exp, a foreign audience", () => {
    expect(run({ iss: "https://evil.test" }, "quiz-web", "student")).toEqual([
      "issuer",
    ])
    expect(run({ exp: null as never }, "quiz-web", "student")).toEqual([
      "expiry",
    ])
    expect(run({ exp: NOW }, "quiz-web", "student")).toEqual(["expiry"])
    expect(run({ aud: [] }, "quiz-web", "student")).toEqual(["audience"])
    expect(run({ aud: ["https://other.test"] }, "quiz-web", "student")).toEqual(
      ["audience"],
    )
  })

  it("refuses an MCP or admin-web client on a student route and quiz-web on an admin route", () => {
    expect(run({}, "quiz-admin-mcp", "student")).toEqual(["client"])
    expect(run({}, "quiz-admin-web", "student")).toEqual(["client"])
    expect(run({}, "quiz-web", "admin")).toEqual(["client"])
    expect(run({}, null, "admin")).toEqual(["client"])
  })

  it("reports every failing check", () => {
    expect(run({ iss: "x", aud: [] }, "other", "student")).toEqual([
      "issuer",
      "audience",
      "client",
    ])
  })
})

describe("roles", () => {
  it("isQuizAdmin: quiz-web admin role or the global admin, nothing else", () => {
    expect(
      isQuizAdmin(claims({ rolesByApp: { "quiz-web": ["admin"] } }), policy),
    ).toBe(true)
    expect(isQuizAdmin(claims({ isAdmin: true }), policy)).toBe(true)
    expect(
      isQuizAdmin(claims({ rolesByApp: { "quiz-web": ["student"] } }), policy),
    ).toBe(false)
    expect(
      isQuizAdmin(claims({ rolesByApp: { other: ["admin"] } }), policy),
    ).toBe(false)
  })

  it("isQuizAdmin: only a boolean true isAdmin grants admin", () => {
    const untrusted = (isAdmin: unknown): JwtClaims =>
      ({ ...claims(), isAdmin }) as unknown as JwtClaims

    expect(isQuizAdmin(untrusted(true), policy)).toBe(true)
    expect(isQuizAdmin(untrusted("false"), policy)).toBe(false)
    expect(isQuizAdmin(untrusted(1), policy)).toBe(false)
    expect(isQuizAdmin(untrusted({}), policy)).toBe(false)
    expect(isQuizAdmin(untrusted(undefined), policy)).toBe(false)
  })

  it("fails closed when rolesByApp is missing at runtime", () => {
    const broken = {
      ...claims(),
      rolesByApp: undefined,
    } as unknown as JwtClaims
    expect(isQuizAdmin(broken, policy)).toBe(false)
    expect(hasStudentRole(broken, policy)).toBe(false)
  })

  it("hasStudentRole needs student under quiz-web, not under another app", () => {
    expect(
      hasStudentRole(
        claims({ rolesByApp: { "quiz-web": ["student"] } }),
        policy,
      ),
    ).toBe(true)
    expect(
      hasStudentRole(claims({ rolesByApp: { other: ["student"] } }), policy),
    ).toBe(false)
    expect(
      hasStudentRole(claims({ rolesByApp: { "quiz-web": ["admin"] } }), policy),
    ).toBe(false)
  })
})

describe("applyTokenChecks", () => {
  afterEach(() => vi.restoreAllMocks())
  const bearer = token({ iss: "https://evil.test", aud: ["x"], exp: NOW + 60 })
  const request = (clientId: string | null) => ({
    headers: { authorization: bearer },
    claims: claims({ clientId }),
  })

  it("enforce: a bad issuer is a 401 and a wrong client alone is a 403", () => {
    expect(() =>
      applyTokenChecks(request("quiz-web"), "student", policy, NOW),
    ).toThrow(expect.objectContaining({ status: 401 }))
    const clientOnly = {
      headers: {
        authorization: token({
          iss: "https://auth.test",
          aud: "https://auth.test",
          exp: NOW + 60,
        }),
      },
      claims: claims({ clientId: "quiz-admin-mcp" }),
    }
    expect(() =>
      applyTokenChecks(clientOnly, "student", policy, NOW),
    ).toThrow(expect.objectContaining({ status: 403 }))
  })

  it("fails closed when no claims were attached (JwksGuard did not run)", () => {
    expect(() =>
      applyTokenChecks(
        { headers: { authorization: bearer } },
        "student",
        policy,
        NOW,
      ),
    ).toThrow(expect.objectContaining({ status: 401 }))
  })

  it("report: admits, and logs client id and audience but never the token", () => {
    const warn = vi
      .spyOn(Logger.prototype, "warn")
      .mockImplementation(() => undefined)
    const reportPolicy = { ...policy, tokenChecks: "report" as const }

    expect(
      applyTokenChecks(request("quiz-admin-mcp"), "student", reportPolicy, NOW),
    ).toBeDefined()

    const line = String(warn.mock.calls[0]?.[0])
    expect(line).toContain("client_id=quiz-admin-mcp")
    expect(line).toContain("aud=x")
    expect(line).not.toContain(bearer.slice(7))
    expect(line).not.toContain("Bearer")
  })
})

describe("malformed roles values", () => {
  const bad: Array<[string, unknown]> = [
    ["a string containing the role", "student-x"],
    ["the bare role string", "student"],
    ["a number", 7],
    ["an object", { student: true }],
    ["an array with non-strings", [1, null, { a: 1 }]],
  ]

  it.each(bad)("grants no role for %s and does not throw", (_n, value) => {
    const c = claims({
      rolesByApp: { "quiz-web": value as string[] },
    })

    expect(hasStudentRole(c, policy)).toBe(false)
    expect(isQuizAdmin(c, policy)).toBe(false)
  })

  it("still honours string members next to non-strings", () => {
    const c = claims({
      rolesByApp: { "quiz-web": [1, "student"] as unknown as string[] },
    })

    expect(hasStudentRole(c, policy)).toBe(true)
  })
})
