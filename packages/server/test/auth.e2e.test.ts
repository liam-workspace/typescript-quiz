import {
  Controller,
  Get,
  type INestApplication,
  UseGuards,
} from "@nestjs/common"
import { Test } from "@nestjs/testing"
import {
  createJwksVerifier,
  type JwtClaims,
} from "@liam-workspace/node-auth-server"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { AdminGuard } from "../src/auth/admin.guard.js"
import { AuthModule } from "../src/auth/auth.module.js"
import { CurrentStudent } from "../src/auth/current-student.decorator.js"
import { JwksGuard } from "../src/auth/jwks.guard.js"
import { StudentGuard } from "../src/auth/student.guard.js"
import { JWKS_VERIFIER } from "../src/auth/tokens.js"
import { REQUEST_POOL } from "../src/database/tokens.js"
import {
  createTokenFactory,
  TEST_ISSUER,
  type TokenFactory,
} from "./helpers/token.js"

@Controller("auth-probe")
@UseGuards(JwksGuard)
class AuthProbeController {
  @Get()
  getStudent(@CurrentStudent() claims: JwtClaims): { sub: string | null } {
    return { sub: claims.sub }
  }
}

@Controller("admin-probe")
@UseGuards(JwksGuard, AdminGuard)
class AdminProbeController {
  @Get()
  getAdmin() {
    return { ok: true }
  }
}

@Controller("student-probe")
@UseGuards(JwksGuard, StudentGuard)
class StudentProbeController {
  @Get()
  get() {
    return { ok: true }
  }
}

/** A guard used WITHOUT JwksGuard in front of it: must fail closed. */
@Controller("headless-probe")
@UseGuards(StudentGuard)
class HeadlessProbeController {
  @Get()
  get() {
    return { ok: true }
  }
}

describe("authentication guards", () => {
  let app: INestApplication | undefined = undefined
  let tokens: TokenFactory | undefined = undefined
  let foreignTokens: TokenFactory | undefined = undefined

  beforeAll(async () => {
    process.env.AUTH_ISSUER = TEST_ISSUER
    process.env.TOKEN_CHECKS = "enforce"
    tokens = await createTokenFactory()
    foreignTokens = await createTokenFactory()

    const moduleRef = await Test.createTestingModule({
      imports: [AuthModule],
      controllers: [
        AuthProbeController,
        AdminProbeController,
        StudentProbeController,
        HeadlessProbeController,
      ],
      providers: [
        JwksGuard,
        AdminGuard,
        StudentGuard,
        // A pool in which nobody is paused.
        { provide: REQUEST_POOL, useValue: { query: () => Promise.resolve({ rows: [] }) } },
      ],
    })
      .overrideProvider(JWKS_VERIFIER)
      .useValue(
        createJwksVerifier({
          jwksUrl: "https://auth.test/.well-known/jwks.json",
          fetchFn: tokens.fetchFn,
        }),
      )
      .compile()

    app = moduleRef.createNestApplication()
    // These probes stand in for real controllers, which production serves
    // under the contract's /api prefix. Mirror it so the probe is faithful.
    app.setGlobalPrefix("api", { exclude: ["health"] })
    await app.init()
  })

  afterAll(async () => {
    await app?.close()
  })

  it("rejects a request with no Authorization header", async () => {
    if (!app) {
      throw new Error("Application failed to initialize")
    }

    await request(app.getHttpServer() as App)
      .get("/api/auth-probe")
      .expect(401)
  })

  it("rejects a token signed by a different key", async () => {
    if (!app || !foreignTokens) {
      throw new Error("Application failed to initialize")
    }

    const token = await foreignTokens.mint({
      sub: "foreign-student",
      email: "foreign@example.com",
    })

    await request(app.getHttpServer() as App)
      .get("/api/auth-probe")
      .set("Authorization", `Bearer ${token}`)
      .expect(401)
  })

  it("admits a valid token and exposes its sub", async () => {
    if (!app || !tokens) {
      throw new Error("Application failed to initialize")
    }

    const token = await tokens.mint({
      sub: "student-123",
      email: "student@example.com",
    })

    const response = await request(app.getHttpServer() as App)
      .get("/api/auth-probe")
      .set("Authorization", `Bearer ${token}`)
      .expect(200)

    expect(response.body).toEqual({ sub: "student-123" })
  })

  it("refuses a non-admin on an admin route", async () => {
    if (!app || !tokens) {
      throw new Error("Application failed to initialize")
    }

    const token = await tokens.mint({
      sub: "student-123",
      email: "student@example.com",
    })

    await request(app.getHttpServer() as App)
      .get("/api/admin-probe")
      .set("Authorization", `Bearer ${token}`)
      .expect(403)
  })

  it("admits an admin on an admin route", async () => {
    if (!app || !tokens) {
      throw new Error("Application failed to initialize")
    }

    const token = await tokens.mint({
      sub: "admin-123",
      email: "admin@example.com",
      isAdmin: true,
    })

    await request(app.getHttpServer() as App)
      .get("/api/admin-probe")
      .set("Authorization", `Bearer ${token}`)
      .expect(200)
  })

  function status(path: string, token?: string): Promise<number> {
    const call = request(app!.getHttpServer() as App).get(path)

    return (token ? call.set("Authorization", `Bearer ${token}`) : call).then(
      (res) => res.status,
    )
  }

  it("StudentGuard admits a quiz-web student token", async () => {
    const token = await tokens!.mint({ sub: "s1", email: "s@example.com" })
    expect(await status("/api/student-probe", token)).toBe(200)
  })

  it("StudentGuard refuses a token without the student role on EVERY request", async () => {
    const token = await tokens!.mint({
      sub: "s1",
      email: "s@example.com",
      rolesByApp: {},
    })
    expect(await status("/api/student-probe", token)).toBe(403)
  })

  it("StudentGuard refuses an MCP-client token (wrong client) with 403", async () => {
    const token = await tokens!.mint({
      sub: "s1",
      email: "s@example.com",
      clientId: "quiz-admin-mcp",
    })
    expect(await status("/api/student-probe", token)).toBe(403)
  })

  it("JwksGuard refuses a service-account token, even though its signature is valid", async () => {
    const token = await tokens!.mint({
      sub: "svc",
      email: "svc@example.com",
      serviceAccount: true,
      expiresAt: null,
    })
    expect(await status("/api/auth-probe", token)).toBe(403)
  })

  it("a role guard with no JwksGuard before it fails closed with 401", async () => {
    const token = await tokens!.mint({ sub: "s1", email: "s@example.com" })
    expect(await status("/api/headless-probe", token)).toBe(401)
  })

  it("AdminGuard refuses a quiz-web client even when the admin claim is present", async () => {
    const token = await tokens!.mint({
      sub: "a1",
      email: "a@example.com",
      isAdmin: true,
      clientId: "quiz-web",
    })
    expect(await status("/api/admin-probe", token)).toBe(403)
  })

  it("AdminGuard admits the admin role under rolesByApp[quiz-web] from an admin client", async () => {
    const token = await tokens!.mint({
      sub: "a1",
      email: "a@example.com",
      rolesByApp: { "quiz-web": ["admin"] },
      clientId: "quiz-admin-mcp",
    })
    expect(await status("/api/admin-probe", token)).toBe(200)
  })
})
