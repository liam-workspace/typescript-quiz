import type { PgPool } from "@liam-workspace/node-postgres"
import type { AdminLearnerDetail, AdminLearnerPage } from "@pp/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { createTestApp, type TestApp } from "./helpers/app.js"
import { provisionStudent } from "./helpers/write-fixture.js"

const ADMIN_SUB = "oidc|learner-admin"

const ANY_STRING = expect.any(String) as string

const detail = (res: request.Response): AdminLearnerDetail => res.body as AdminLearnerDetail
const problem = (res: request.Response): { type: string; status: number } => res.body as { type: string; status: number }

describe("admin learners", () => {
  let app: TestApp | undefined = undefined
  let admin = ""
  let kid = { studentId: "", token: "" }

  beforeAll(async () => {
    app = await createTestApp()
    admin = await app.mint({ sub: ADMIN_SUB, email: "admin@example.test", isAdmin: true, clientId: "quiz-admin-mcp" })
    kid = await provisionStudent(app, "sub-learner-kid")
  })
  afterAll(async () => {
    await app?.close()
  })

  const http = () => app!.http.getHttpServer() as App
  const get = (path: string, token = admin) => request(http()).get(path).set("Authorization", `Bearer ${token}`)
  const patch = (id: string, body: object, token = admin) =>
    request(http()).patch(`/api/admin/learners/${id}`).set("Authorization", `Bearer ${token}`).send(body)
  const me = (token: string) => request(http()).get("/api/me").set("Authorization", `Bearer ${token}`)

  it("shows the exact profile, with no subject claim; unknown, malformed, learner-token and anonymous callers are refused", async () => {
    const res = await get(`/api/admin/learners/${kid.studentId}`).expect(200)
    expect(res.headers["cache-control"]).toBe("no-store")
    expect(detail(res)).toEqual({
      id: kid.studentId,
      displayName: ANY_STRING,
      email: "response-write@example.com",
      level: null,
      disabled: false,
      disabledAt: null,
      createdAt: ANY_STRING,
      attemptCount: 0,
      lastAttemptAt: null,
      isSelf: false,
      assignments: [],
      attempts: [],
    })
    expect(JSON.stringify(res.body)).not.toContain("subjectClaim")
    expect(JSON.stringify(res.body)).not.toContain("sub-learner-kid")
    await get("/api/admin/learners/00000000-0000-4000-8000-000000000000").expect(404)
    await get("/api/admin/learners/not-a-uuid").expect(404)
    await patch("not-a-uuid", { disabled: true }).expect(404)
    await patch("00000000-0000-4000-8000-000000000000", { disabled: true }).expect(404)
    await get(`/api/admin/learners/${kid.studentId}`, kid.token).expect(403)
    await patch(kid.studentId, { displayName: "Nope" }, kid.token).expect(403)
    await request(http()).get(`/api/admin/learners/${kid.studentId}`).expect(401)
    await request(http()).patch(`/api/admin/learners/${kid.studentId}`).send({ disabled: true }).expect(401)
    await me(kid.token).expect(200)
  })

  it("renames and sets the level; the audit row names the admin and the client", async () => {
    const res = await patch(kid.studentId, { displayName: "Mia Tran", level: "primary-step-1" }).expect(200)
    expect(res.headers["cache-control"]).toBe("no-store")
    expect(detail(res)).toEqual({
      id: kid.studentId,
      displayName: "Mia Tran",
      email: "response-write@example.com",
      level: "primary-step-1",
      disabled: false,
      disabledAt: null,
      createdAt: ANY_STRING,
      attemptCount: 0,
      lastAttemptAt: null,
      isSelf: false,
      assignments: [],
      attempts: [],
    })
    const { rows } = await app!
      .get<PgPool>(REQUEST_POOL)
      .query(`SELECT admin_subject, metadata FROM admin_audit_log WHERE action = 'learner_profile_updated' AND resource_id = $1`, [kid.studentId])
    expect(rows).toEqual([{ admin_subject: ADMIN_SUB, metadata: { fields: ["displayName", "level"], clientId: "quiz-admin-mcp" } }])
  })

  it("pauses: the learner is refused on the next request; resuming restores them; the list shows it", async () => {
    await me(kid.token).expect(200)
    const paused = await patch(kid.studentId, { disabled: true }).expect(200)
    expect(detail(paused)).toMatchObject({ disabled: true, disabledAt: ANY_STRING, isSelf: false })
    expect(JSON.stringify(paused.body)).not.toContain("subjectClaim")
    expect(problem(await me(kid.token).expect(403)).type).toBe("student_disabled")
    const list = ((await get("/api/admin/learners?search=Mia").expect(200)).body as AdminLearnerPage).items
    expect(list.find((i) => i.id === kid.studentId)).toMatchObject({ disabled: true, level: "primary-step-1" })
    const resumed = await patch(kid.studentId, { disabled: false }).expect(200)
    expect(detail(resumed)).toMatchObject({ disabled: false, disabledAt: null })
    await me(kid.token).expect(200)
  })

  it("will not pause the admin's own profile, says so, and reports isSelf true only for the admin", async () => {
    const mine = await provisionStudent(app!, ADMIN_SUB)
    const own = await get(`/api/admin/learners/${mine.studentId}`).expect(200)
    expect(detail(own).isSelf).toBe(true)
    expect(JSON.stringify(own.body)).not.toContain("subjectClaim")
    expect(detail(await get(`/api/admin/learners/${kid.studentId}`).expect(200)).isSelf).toBe(false)
    const res = await patch(mine.studentId, { disabled: true }).expect(409)
    expect(problem(res)).toMatchObject({ type: "cannot_disable_self", status: 409 })
    expect(JSON.stringify(res.body)).not.toContain("subjectClaim")
    await me(mine.token).expect(200)
    expect(detail(await get(`/api/admin/learners/${mine.studentId}`).expect(200))).toMatchObject({ disabled: false, isSelf: true })
  })

  it.each([[{}], [{ disabled: "yes" }], [{ displayName: "" }], [{ displayName: "a\u0000b" }], [{ level: "step-9" }], [{ email: "x@example.test" }]])(
    "rejects the patch %j with a 400 problem",
    async (body) => {
      expect(problem(await patch(kid.studentId, body).expect(400))).toMatchObject({ type: "invalid_learner_patch", status: 400 })
    },
  )
})
