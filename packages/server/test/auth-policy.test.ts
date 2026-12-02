import { describe, expect, it } from "vitest"
import { loadAuthPolicy, MCP_AUDIENCE } from "../src/auth/auth-policy.js"
import { loadServerConfig } from "../src/config.js"

const ENV = { AUTH_ISSUER: "https://auth.test" }

describe("loadAuthPolicy", () => {
  it("defaults to enforce, the three quiz clients and the issuer plus MCP audiences", () => {
    expect(loadAuthPolicy(ENV)).toEqual({
      issuer: "https://auth.test",
      tokenChecks: "enforce",
      studentClientIds: ["quiz-web"],
      adminClientIds: ["quiz-admin-web", "quiz-admin-mcp"],
      audiences: ["https://auth.test", MCP_AUDIENCE],
      accessAppId: "quiz-web",
      studentRole: "student",
      adminRole: "admin",
    })
  })

  it("requires AUTH_ISSUER", () => {
    expect(() => loadAuthPolicy({})).toThrow("AUTH_ISSUER is required")
    expect(() => loadAuthPolicy({ AUTH_ISSUER: "  " })).toThrow(
      "AUTH_ISSUER is required",
    )
  })

  it("accepts report and refuses any other TOKEN_CHECKS", () => {
    expect(loadAuthPolicy({ ...ENV, TOKEN_CHECKS: "report" }).tokenChecks).toBe(
      "report",
    )
    expect(() => loadAuthPolicy({ ...ENV, TOKEN_CHECKS: "off" })).toThrow(
      'TOKEN_CHECKS must be "report" or "enforce"',
    )
  })

  it("trims lists, drops blanks, and treats compose's empty strings as unset", () => {
    const policy = loadAuthPolicy({
      ...ENV,
      STUDENT_CLIENT_IDS: " quiz-web , quiz-local ,, ",
      ADMIN_CLIENT_IDS: "",
      TOKEN_AUDIENCES: "https://a.test,https://b.test",
      ACCESS_APP_ID: "",
      TOKEN_CHECKS: "",
    })
    expect(policy.studentClientIds).toEqual(["quiz-web", "quiz-local"])
    expect(policy.adminClientIds).toEqual(["quiz-admin-web", "quiz-admin-mcp"])
    expect(policy.audiences).toEqual(["https://a.test", "https://b.test"])
    expect(policy.accessAppId).toBe("quiz-web")
    expect(policy.tokenChecks).toBe("enforce")
  })
})

describe("loadServerConfig auth wiring", () => {
  it("exposes the policy and keeps accessAppId/accessRole in step with it", () => {
    const config = loadServerConfig({
      DATABASE_URL: "postgresql://pp:pw@localhost:5432/pp",
      JWKS_URL: "https://auth.test/jwks",
      MEDIA_SIGNING_SECRET: "secret",
      AUTH_ISSUER: "https://auth.test",
      ACCESS_APP_ID: "quiz-x",
      ACCESS_ROLE: "pupil",
    })
    expect(config.auth.issuer).toBe("https://auth.test")
    expect(config.accessAppId).toBe("quiz-x")
    expect(config.accessRole).toBe("pupil")
  })
})
