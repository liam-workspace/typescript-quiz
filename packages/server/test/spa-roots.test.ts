import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { AllExceptionsFilter } from "@liam-workspace/node-nest-common"
import { NotFoundException, type ArgumentsHost } from "@nestjs/common"
import express from "express"
import request from "supertest"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { loadServerConfig } from "../src/config.js"
import { SpaFallbackFilter } from "../src/spa/spa-fallback.filter.js"
import {
  createSpaRootResolver,
  createSpaStatic,
  normaliseHost,
  resolveSpaRoots,
  type SpaRoots,
} from "../src/spa/spa-roots.js"

let base = ""
let roots: SpaRoots

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), "pp-spa-"))

  for (const [name, text] of [
    ["learner", "learner-bundle"],
    ["admin", "admin-bundle"],
  ] as const) {
    mkdirSync(join(base, name, "assets"), { recursive: true })
    writeFileSync(join(base, name, "index.html"), `<html>${text}</html>`)
    writeFileSync(join(base, name, "assets", "a.js"), `// ${text}`)
  }

  writeFileSync(join(base, "admin", "assets", "only-admin.js"), "// only admin")
  roots = {
    learner: join(base, "learner"),
    admin: join(base, "admin"),
    adminHost: "quiz-admin.icovn.me",
  }
})
afterAll(() => {
  rmSync(base, { recursive: true, force: true })
})

describe("host resolution", () => {
  it.each([
    ["quiz-admin.icovn.me", "admin"],
    ["QUIZ-ADMIN.icovn.me", "admin"],
    ["quiz-admin.icovn.me:443", "admin"],
    ["quiz-admin.icovn.me.", "admin"],
    ["quiz.icovn.me", "learner"],
    ["evil-quiz-admin.icovn.me", "learner"],
    ["", "learner"],
    [undefined, "learner"],
  ])("%s gets the %s bundle", (host, which) => {
    expect(createSpaRootResolver(roots)(host)).toBe(
      which === "admin" ? roots.admin : roots.learner,
    )
  })

  it.each([
    "quiz-admin.icovn.me.evil.test",
    "quiz-admin.icovn.me..",
    "[::1]:3000",
    " quiz-admin.icovn.me",
    "quiz-admin.icovn.me ",
    "quiz-admin.icovn.me\t",
    "quiz-admin. icovn.me",
    "quiz-admin.icovn.me\n",
    "quiz-admin.icovn.me:",
    "quiz-admin.icovn.me:abc",
    "quiz-admin.icovn.me:80:80",
    "quiz-admin.icovn.me/",
    "user@quiz-admin.icovn.me",
    "quiz-admin.icovn.me,quiz.icovn.me",
    "quiz-admin.icovn.me\u0000",
    "xquiz-admin.icovn.me",
  ])("never gives the admin bundle to the hostile host %j", (host) => {
    expect(createSpaRootResolver(roots)(host)).toBe(roots.learner)
  })

  it("never lets a blank ADMIN_HOST match a request with no Host", () => {
    expect(createSpaRootResolver({ ...roots, adminHost: "" })(undefined)).toBe(
      roots.learner,
    )
  })

  it("gives the admin host no bundle, rather than the learner's, when none is built", () => {
    expect(
      createSpaRootResolver({ ...roots, admin: null })("quiz-admin.icovn.me"),
    ).toBeNull()
  })

  it("normalises and reads its settings from the config", () => {
    expect(normaliseHost("Quiz.Icovn.me.:3000")).toBe("quiz.icovn.me")
    expect(createSpaRootResolver(roots)("quiz-admin.icovn.me.:443")).toBe(
      roots.admin,
    )
    expect(
      createSpaRootResolver({ ...roots, adminHost: " Quiz-Admin.icovn.me " })(
        "quiz-admin.icovn.me",
      ),
    ).toBe(roots.admin)
    expect(
      resolveSpaRoots({
        spaRoot: join(base, "nope"),
        adminSpaRoot: roots.admin,
        adminHost: "x",
      }),
    ).toBeNull()
    expect(
      resolveSpaRoots({
        spaRoot: roots.learner,
        adminSpaRoot: join(base, "nope"),
        adminHost: "x",
      })?.admin,
    ).toBeNull()

    const config = loadServerConfig({
      DATABASE_URL: "x",
      JWKS_URL: "y",
      AUTH_ISSUER: "https://auth.test",
      MEDIA_SIGNING_SECRET: "z",
    })

    expect([config.adminHost, config.adminSpaRoot]).toEqual([
      "quiz-admin.icovn.me",
      null,
    ])
    expect(
      loadServerConfig({
        DATABASE_URL: "x",
        JWKS_URL: "y",
        AUTH_ISSUER: "https://auth.test",
        MEDIA_SIGNING_SECRET: "z",
        ADMIN_HOST: " a.example ",
        ADMIN_SPA_ROOT: "/p",
      }),
    ).toMatchObject({ adminHost: "a.example", adminSpaRoot: "/p" })
  })
})

describe("static files per host", () => {
  const app = () => {
    const server = express()

    server.use(createSpaStatic(roots))
    server.use((_req, res) => res.status(404).json({ statusCode: 404 }))

    return server
  }

  it("serves each bundle's assets on its own host, immutable", async () => {
    const admin = await request(app())
      .get("/assets/a.js")
      .set("Host", "quiz-admin.icovn.me")
      .expect(200)
    const learner = await request(app())
      .get("/assets/a.js")
      .set("Host", "quiz.icovn.me")
      .expect(200)

    expect(admin.text).toContain("admin-bundle")
    expect(learner.text).toContain("learner-bundle")
    expect(admin.headers["cache-control"]).toMatch(/immutable/u)
  })

  it("ignores X-Forwarded-Host: the learner Host keeps the learner bundle", async () => {
    const res = await request(app())
      .get("/assets/only-admin.js")
      .set("Host", "quiz.icovn.me")
      .set("X-Forwarded-Host", "quiz-admin.icovn.me")

    expect(res.status).toBe(404)

    const shared = await request(app())
      .get("/assets/a.js")
      .set("Host", "quiz.icovn.me")
      .set("X-Forwarded-Host", "quiz-admin.icovn.me")
      .expect(200)

    expect(shared.text).toContain("learner-bundle")
  })

  it("answers the admin host with the JSON 404 when no admin bundle is configured", async () => {
    const noAdmin = express()

    noAdmin.use(createSpaStatic({ ...roots, admin: null }))
    noAdmin.use((_req, res) => res.status(404).json({ statusCode: 404 }))

    for (const path of ["/assets/a.js", "/assets/only-admin.js", "/index.html"]) {
      const res = await request(noAdmin)
        .get(path)
        .set("Host", "quiz-admin.icovn.me")

      expect(res.status).toBe(404)
      expect(res.body).toEqual({ statusCode: 404 })
      expect(res.text).not.toContain("learner-bundle")
    }
  })

  it.each(["quiz-admin.icovn.me", "quiz.icovn.me"])(
    "lets /health through on %s",
    async (host) => {
      const server = express()

      server.use(createSpaStatic(roots))
      server.get("/health", (_req, res) => res.json({ status: "ok" }))

      await request(server)
        .get("/health")
        .set("Host", host)
        .expect(200, { status: "ok" })
    },
  )

  it("does not leak the admin bundle onto the learner host", async () => {
    await request(app())
      .get("/assets/only-admin.js")
      .set("Host", "quiz.icovn.me")
      .expect(404)
    await request(app())
      .get("/assets/only-admin.js")
      .set("Host", "quiz-admin.icovn.me")
      .expect(200)
  })
})

describe("SpaFallbackFilter", () => {
  function run(
    method: string,
    path: string,
    hostname: string,
    resolve = createSpaRootResolver(roots),
  ) {
    const res = { sendFile: vi.fn() }
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({ method, path, hostname }),
        getResponse: () => res,
      }),
    } as unknown as ArgumentsHost
    const delegate = vi
      .spyOn(AllExceptionsFilter.prototype, "catch")
      .mockImplementation(() => undefined)

    new SpaFallbackFilter(resolve).catch(new NotFoundException(), host)

    const delegated = delegate.mock.calls.length > 0

    delegate.mockRestore()

    return { res, delegated }
  }

  it("answers a client route with the shell of the bundle for that host", () => {
    expect(
      run("GET", "/quizzes", "quiz-admin.icovn.me").res.sendFile,
    ).toHaveBeenCalledWith(
      "index.html",
      expect.objectContaining({ root: roots.admin }),
    )
    expect(
      run("GET", "/quizzes", "quiz.icovn.me").res.sendFile,
    ).toHaveBeenCalledWith(
      "index.html",
      expect.objectContaining({ root: roots.learner }),
    )
  })

  it.each([
    ["an API path", "GET", "/api/admin/nope", "quiz-admin.icovn.me"],
    ["a non-GET request", "POST", "/quizzes", "quiz-admin.icovn.me"],
    [
      "a worker file the admin app does not have",
      "GET",
      "/sw.js",
      "quiz-admin.icovn.me",
    ],
  ])("leaves %s on the normal JSON 404", (_label, method, path, hostname) => {
    const { res, delegated } = run(method, path, hostname)

    expect(res.sendFile).not.toHaveBeenCalled()
    expect(delegated).toBe(true)
  })

  it("answers an admin host with no admin bundle with the JSON 404, never the learner shell", () => {
    const { res, delegated } = run(
      "GET",
      "/",
      "quiz-admin.icovn.me",
      createSpaRootResolver({ ...roots, admin: null }),
    )

    expect(res.sendFile).not.toHaveBeenCalled()
    expect(delegated).toBe(true)
  })
})
