import type { PgPool } from "@liam-workspace/node-postgres"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { createTestApp, type TestApp } from "./helpers/app.js"
import { provisionStudent } from "./helpers/write-fixture.js"

const SUB = "sub-fw-guards-kid"
const BAD_BODIES = ["{not json", `{"a":"${"x".repeat(300_000)}"}`]

// The real AppModule, real guards: nobody a guard refuses, and nobody on a
// public or unknown route, may leave a failed_write row.
describe("failed_write rows behind the real guards", () => {
  let app: TestApp | undefined = undefined
  let learner = ""

  beforeAll(async () => {
    app = await createTestApp()
    ;({ token: learner } = await provisionStudent(app, SUB))
  })
  afterAll(async () => {
    await app?.close()
  })

  const http = () => app!.http.getHttpServer() as App
  const count = async (): Promise<number> =>
    Number(
      (
        await app!
          .get<PgPool>(REQUEST_POOL)
          .query<{ n: string }>(`SELECT count(*)::text AS n FROM failed_write`)
      ).rows[0].n,
    )

  async function sendsNoRow(
    method: "get" | "post",
    path: string,
    bearer: string | null,
    expected: number,
  ): Promise<void> {
    for (const body of BAD_BODIES) {
      const before = await count()
      let req = request(http())[method](path).type("json")

      if (bearer) {
        req = req.set("Authorization", `Bearer ${bearer}`)
      }

      const res = await req.send(body)

      expect(res.status, `${method} ${path}`).toBe(expected)
      expect(await count(), `${method} ${path}`).toBe(before)
    }
  }

  it("GET /health with a bad body: 400/413 style answer, no row", async () => {
    for (const body of BAD_BODIES) {
      const before = await count()
      const res = await request(http()).get("/health").type("json").send(body)

      expect([400, 413]).toContain(res.status)
      expect((res.body as { capturedAs?: string }).capturedAs).toBeUndefined()
      expect(await count()).toBe(before)
    }
  })

  it("GET /api/media/:filename with a bad body: no row", async () => {
    for (const body of BAD_BODIES) {
      const before = await count()
      const res = await request(http())
        .get("/api/media/x.png")
        .type("json")
        .send(body)

      expect((res.body as { capturedAs?: string }).capturedAs).toBeUndefined()
      expect(await count()).toBe(before)
    }
  })

  it("an unknown route answers 404 and stores no row", async () => {
    await sendsNoRow("post", "/api/no-such-route", null, 404)
  })

  it("no token: 401 and no row", async () => {
    await sendsNoRow("post", "/api/attempts", null, 401)
  })

  it("role_not_granted: 403 and no row", async () => {
    const noRole = await app!.mint({
      sub: SUB,
      email: "x@example.test",
      rolesByApp: {},
    })
    await sendsNoRow("post", "/api/attempts", noRole, 403)
  })

  it("student_disabled: 403 and no row", async () => {
    const pool = app!.get<PgPool>(REQUEST_POOL)
    await pool.query(
      `UPDATE student SET disabled_at = now() WHERE subject_claim = $1`,
      [SUB],
    )

    try {
      await sendsNoRow("post", "/api/attempts", learner, 403)
    } finally {
      await pool.query(
        `UPDATE student SET disabled_at = NULL WHERE subject_claim = $1`,
        [SUB],
      )
    }
  })

  it("an identified learner still gets 413 with a stored row", async () => {
    const before = await count()
    const res = await request(http())
      .post("/api/attempts")
      .set("Authorization", `Bearer ${learner}`)
      .type("json")
      .send(BAD_BODIES[1])

    expect(res.status).toBe(413)
    expect(typeof (res.body as { capturedAs?: string }).capturedAs).toBe(
      "string",
    )
    expect(await count()).toBe(before + 1)
  })
})
