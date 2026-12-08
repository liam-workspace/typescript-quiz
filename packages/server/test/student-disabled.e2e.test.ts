import type { PgPool } from "@liam-workspace/node-postgres"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { createTestApp, type TestApp } from "./helpers/app.js"
import { provisionStudent } from "./helpers/write-fixture.js"

const SUB = "sub-paused-kid"
const UUID = "00000000-0000-4000-8000-000000000000"
// One route per learner controller. Each must refuse a paused learner.
const ROUTES: Array<["get" | "post" | "put" | "patch", string]> = [
  ["post", "/api/session"], ["get", "/api/me"], ["get", "/api/tests"], ["get", "/api/tests/some-quiz"],
  ["get", "/api/tests/some-quiz/offline-bundle"], ["get", "/api/attempts"], ["post", "/api/attempts"],
  ["get", `/api/attempts/${UUID}`], ["get", `/api/attempts/${UUID}/result`], ["post", "/api/attempts/offline-sync"],
  ["patch", `/api/attempts/${UUID}/responses`], ["put", `/api/attempts/${UUID}/responses/${UUID}`], ["put", "/api/me/reminders"],
]

describe("a paused learner", () => {
  let app: TestApp | undefined = undefined
  let token = ""

  beforeAll(async () => {
    app = await createTestApp()
    token = (await provisionStudent(app, SUB)).token
  })
  afterAll(async () => {
    await app?.close()
  })

  const http = () => (app as TestApp).http.getHttpServer() as App
  const call = (method: "get" | "post" | "put" | "patch", path: string, bearer = token) =>
    request(http())[method](path).set("Authorization", `Bearer ${bearer}`).send({})
  const setPaused = (paused: boolean) =>
    (app as TestApp).get<PgPool>(REQUEST_POOL).query(`UPDATE student SET disabled_at = ${paused ? "now()" : "NULL"} WHERE subject_claim = $1`, [SUB])

  it("is refused on the very next request, same token, on every learner route; restored on resume", async () => {
    await call("get", "/api/me").expect(200)
    await setPaused(true)
    for (const [method, path] of ROUTES) {
      const res = await call(method, path)
      expect(res.status, `${method} ${path}`).toBe(403)
      expect(res.body, `${method} ${path}`).toMatchObject({ type: "student_disabled", status: 403 })
    }
    await setPaused(false)
    await call("get", "/api/me").expect(200)
  })

  it("is not un-paused by signing in again", async () => {
    await setPaused(true)
    await call("post", "/api/session").expect(403)
    const { rows } = await (app as TestApp).get<PgPool>(REQUEST_POOL).query(`SELECT disabled_at FROM student WHERE subject_claim = $1`, [SUB])
    expect(rows[0].disabled_at).not.toBeNull()
  })

  it("reads role_not_granted for a token without the role, and leaves others and /health alone", async () => {
    const noRole = await (app as TestApp).mint({ sub: SUB, email: "x@example.test", rolesByApp: {} })
    expect((await call("get", "/api/me", noRole)).body).toMatchObject({ type: "role_not_granted" })
    const other = await provisionStudent(app as TestApp, "sub-other-kid")
    await call("get", "/api/me", other.token).expect(200)
    await request(http()).get("/health").expect(200)
    const admin = await (app as TestApp).mint({ sub: "oidc|an-admin", email: "a@example.test", isAdmin: true })
    await request(http()).get("/api/admin/overview").set("Authorization", `Bearer ${admin}`).expect(200)
    await setPaused(false)
  })
})
