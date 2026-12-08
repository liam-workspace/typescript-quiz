import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createTestApp, type TestApp } from "./helpers/app.js"

describe("GET /api/admin/me", () => {
  let app: TestApp | undefined = undefined

  beforeAll(async () => {
    app = await createTestApp()
  })
  afterAll(async () => {
    await app?.close()
  })

  const get = async (options: Parameters<TestApp["mint"]>[0]) =>
    request(app!.http.getHttpServer() as App)
      .get("/api/admin/me")
      .set("Authorization", `Bearer ${await app!.mint(options)}`)

  it("returns who the token is and which client signed it", async () => {
    const res = await get({
      sub: "me-admin",
      email: "admin@example.com",
      isAdmin: true,
      clientId: "quiz-admin-mcp",
    })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      subject: "me-admin",
      email: "admin@example.com",
      clientId: "quiz-admin-mcp",
    })
    expect(res.headers["cache-control"]).toBe("no-store")
  })

  it("is 403 for a student, 403 for the learner client, 401 without a token", async () => {
    expect((await get({ sub: "s", email: "s@example.com" })).status).toBe(403)
    expect(
      (await get({ sub: "a", email: "a@example.com", isAdmin: true, clientId: "quiz-web" })).status,
    ).toBe(403)
    await request(app!.http.getHttpServer() as App).get("/api/admin/me").expect(401)
  })
})
