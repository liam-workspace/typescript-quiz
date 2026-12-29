import type { PgPool } from "@liam-workspace/node-postgres"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { createTestApp, type TestApp } from "./helpers/app.js"
import { apiTokenFor } from "./helpers/api-token.js"

const DAY = 24 * 60 * 60 * 1000
const UUID = "00000000-0000-4000-8000-000000000000"

interface Listed {
  id: string
  name: string
  createdAt: string
  expiresAt: string
  lastUsedAt: string | null
  revokedAt: string | null
}

describe("personal API tokens", () => {
  let app: TestApp | undefined

  beforeAll(async () => {
    app = await createTestApp()
  })
  afterAll(async () => {
    await app?.close()
  })

  const http = () => request(app!.http.getHttpServer() as App)
  const sql = () => app!.get<PgPool>(REQUEST_POOL)
  const webJwt = (sub: string) =>
    app!.mint({
      sub,
      email: `${sub}@example.com`,
      isAdmin: true,
      clientId: "quiz-admin-web",
    })
  const bearer = (value: string) => ({ Authorization: `Bearer ${value}` })
  const me = (headers: Record<string, string>) =>
    http().get("/api/admin/me").set(headers)

  it("creates a token, shows it once, and stores only its hash", async () => {
    const jwt = await webJwt("tok-create")
    const res = await http()
      .post("/api/admin/api-tokens")
      .set(bearer(jwt))
      .send({ name: "  Laptop " })

    expect(res.status).toBe(201)
    expect(res.headers["cache-control"]).toBe("no-store")
    const made = res.body as Listed & { token: string }
    expect(made.token).toMatch(/^qzt_[A-Za-z0-9_-]{43}$/)
    expect(made).toMatchObject({
      name: "Laptop",
      lastUsedAt: null,
      revokedAt: null,
    })
    expect(Date.parse(made.expiresAt) - Date.parse(made.createdAt)).toBe(
      90 * DAY,
    )

    const listed = await http().get("/api/admin/api-tokens").set(bearer(jwt))
    expect(listed.status).toBe(200)
    expect(listed.headers["cache-control"]).toBe("no-store")
    expect((listed.body as { items: Listed[] }).items.map((t) => t.id)).toEqual(
      [made.id],
    )
    expect(listed.text).not.toContain(made.token.slice(4))

    const stored = await sql().query(`SELECT * FROM api_token WHERE id = $1`, [
      made.id,
    ])
    expect(JSON.stringify(stored.rows)).not.toContain(made.token.slice(4))
  })

  it("honours a chosen lifetime and refuses a bad request", async () => {
    const jwt = await webJwt("tok-body")
    const post = (body: object) =>
      http().post("/api/admin/api-tokens").set(bearer(jwt)).send(body)
    const short = (await post({ name: "Short", expiresInDays: 7 }))
      .body as Listed

    expect(Date.parse(short.expiresAt) - Date.parse(short.createdAt)).toBe(
      7 * DAY,
    )

    for (const body of [
      {},
      { name: " " },
      { name: "x".repeat(101) },
      { name: "a", expiresInDays: 0 },
      { name: "a", expiresInDays: 366 },
      { name: "a", extra: 1 },
    ]) {
      const res = await post(body)
      expect(res.status, JSON.stringify(body)).toBe(400)
    }
  })

  it("revokes only the caller's own token", async () => {
    const owner = await webJwt("tok-owner")
    const made = await apiTokenFor(app!, "tok-owner")
    const del = (jwt: string, id: string) =>
      http().delete(`/api/admin/api-tokens/${id}`).set(bearer(jwt))

    expect((await del(await webJwt("tok-other"), made.id)).status).toBe(404)
    expect((await del(owner, UUID)).status).toBe(404)
    expect((await del(owner, "nope")).status).toBe(404)
    await me(bearer(made.token)).expect(200)

    await del(owner, made.id).expect(204)
    await me(bearer(made.token)).expect(401)
    await me({ "X-Api-Key": made.token }).expect(401)
  })

  it.each([
    ["the old MCP client", { clientId: "quiz-admin-mcp", isAdmin: true }, 403],
    ["the learner client", { clientId: "quiz-web", isAdmin: true }, 403],
    ["a non-admin", { clientId: "quiz-admin-web" }, 403],
  ])("does not let %s manage tokens", async (_name, claims, status) => {
    const jwt = await app!.mint({
      sub: "tok-refused",
      email: "r@example.com",
      ...claims,
    })

    await http()
      .post("/api/admin/api-tokens")
      .set(bearer(jwt))
      .send({ name: "n" })
      .expect(status)
    await http().get("/api/admin/api-tokens").set(bearer(jwt)).expect(status)
    await http()
      .delete(`/api/admin/api-tokens/${UUID}`)
      .set(bearer(jwt))
      .expect(status)
  })

  it("never lets an API token manage tokens", async () => {
    const { token, id } = await apiTokenFor(app!, "tok-self")

    for (const headers of [bearer(token), { "X-Api-Key": token }] as Array<
      Record<string, string>
    >) {
      await http()
        .post("/api/admin/api-tokens")
        .set(headers)
        .send({ name: "n" })
        .expect(401)
      await http().get("/api/admin/api-tokens").set(headers).expect(401)
      await http()
        .delete(`/api/admin/api-tokens/${id}`)
        .set(headers)
        .expect(401)
    }
  })

  it("acts as its owner on admin routes, by Bearer or X-Api-Key", async () => {
    const { token, id } = await apiTokenFor(app!, "tok-acting")

    for (const headers of [
      bearer(token),
      { "X-Api-Key": token },
      { ...bearer(token), "X-Api-Key": token },
    ] as Array<Record<string, string>>) {
      const res = await me(headers)
      expect(res.status).toBe(200)
      expect(res.body).toEqual({
        subject: "tok-acting",
        email: null,
        clientId: "quiz-api-token",
      })
    }

    await http()
      .post("/api/admin/tests/import")
      .set(bearer(token))
      .send({
        title: "By token",
        slug: "by-token",
        durationSeconds: 60,
        sections: [
          {
            title: "S",
            type: "reading",
            durationSeconds: 60,
            navigation: "free",
            allowAnswerChange: true,
            playback: null,
            groups: [
              {
                questions: [
                  {
                    questionKey: "q1",
                    prompt: "Q?",
                    type: "single_choice",
                    points: 1,
                    choices: [
                      { label: "y", isCorrect: true },
                      { label: "n", isCorrect: false },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      })
      .expect(201)
    const audit = await sql().query(
      `SELECT metadata FROM admin_audit_log WHERE admin_subject = 'tok-acting' AND action <> 'api_token_created'`,
    )
    expect(audit.rows.length).toBeGreaterThan(0)
    expect(audit.rows).toEqual(
      audit.rows.map(() => ({
        metadata: expect.objectContaining({
          clientId: "quiz-api-token",
        }) as unknown,
      })),
    )

    const used = await sql().query<{ last_used_at: Date | null }>(
      `SELECT last_used_at FROM api_token WHERE id = $1`,
      [id],
    )
    expect(used.rows[0].last_used_at).not.toBeNull()
  })

  it("refuses an expired, unknown, conflicting or JWT X-Api-Key credential", async () => {
    const expired = await apiTokenFor(app!, "tok-expired")
    await sql().query(
      `UPDATE api_token SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE id = $1`,
      [expired.id],
    )
    const live = await apiTokenFor(app!, "tok-live")
    const jwt = await webJwt("tok-jwt")

    await me(bearer(expired.token)).expect(401)
    await me(bearer(`qzt_${"a".repeat(43)}`)).expect(401)
    await me({ "X-Api-Key": jwt }).expect(401)
    await me({ ...bearer(jwt), "X-Api-Key": live.token }).expect(401)
    await me({ ...bearer(live.token), "X-Api-Key": expired.token }).expect(401)
    await me(bearer(jwt)).expect(200)
  })
})

describe("personal API tokens when the database fails", () => {
  it("fails closed", async () => {
    const app = await createTestApp({
      poolFault: {
        matches: (statement) => statement.includes("api_token"),
        error: new Error("boom"),
      },
    })

    try {
      const res = await request(app.http.getHttpServer() as App)
        .get("/api/admin/me")
        .set("Authorization", `Bearer qzt_${"a".repeat(43)}`)

      expect(res.status).toBe(500)
    } finally {
      await app.close()
    }
  })
})
