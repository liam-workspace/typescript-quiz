import type { PgPool } from "@liam-workspace/node-postgres"
import type { AdminAssignment, AdminTestAccess } from "@pp/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { createTestApp, type TestApp } from "./helpers/app.js"
import { seedOfflineFixture } from "./helpers/offline-fixture.js"
import { provisionStudent } from "./helpers/write-fixture.js"

const NOW = new Date("2026-12-02T09:00:00.000Z")
const ADMIN_SUB = "oidc|assign-admin"
const NOBODY = "00000000-0000-4000-8000-000000000000"
const typeOf = (res: request.Response): string => (res.body as { type: string }).type
const ANY_STRING = expect.any(String) as string

const assignment = (learnerId: string, over: Partial<AdminAssignment>): AdminAssignment => ({
  id: ANY_STRING,
  learnerId,
  learnerName: ANY_STRING,
  learnerEmail: "response-write@example.com",
  learnerDisabled: false,
  dueDate: null,
  assignedBy: ADMIN_SUB,
  assignedAt: ANY_STRING,
  state: "not_started",
  ...over,
})

describe("admin visibility and assignments", () => {
  let app: TestApp | undefined = undefined
  let admin = ""
  let testId = ""
  let otherTestId = ""
  let kid = { studentId: "", token: "" }
  let sib = { studentId: "", token: "" }

  const pool = () => app!.get<PgPool>(REQUEST_POOL)
  const idOf = async (slug: string) => (await pool().query<{ id: string }>(`SELECT id FROM test WHERE slug = $1`, [slug])).rows[0].id

  beforeAll(async () => {
    app = await createTestApp({ now: NOW })
    admin = await app.mint({ sub: ADMIN_SUB, email: "admin@example.test", isAdmin: true, clientId: "quiz-admin-mcp" })
    await seedOfflineFixture(app, "assign-quiz")
    await seedOfflineFixture(app, "assign-quiz-b")
    kid = await provisionStudent(app, "sub-assign-kid")
    sib = await provisionStudent(app, "sub-assign-sib")
    testId = await idOf("assign-quiz")
    otherTestId = await idOf("assign-quiz-b")
  })
  afterAll(async () => {
    await app?.close()
  })

  const http = () => app!.http.getHttpServer() as App
  const send = (method: "get" | "put" | "delete", path: string, body?: object, token = admin) => {
    const call = request(http())[method](path).set("Authorization", `Bearer ${token}`)

    return body === undefined ? call : call.send(body)
  }
  const accessOf = async (id: string) => (await send("get", `/api/admin/tests/${id}/assignments`).expect(200)).body as AdminTestAccess
  const access = () => accessOf(testId)
  const assignPath = (learner = kid.studentId, test = testId) => `/api/admin/tests/${test}/assignments/${learner}`
  const visibilityPath = (test = testId) => `/api/admin/tests/${test}/visibility`
  const audits = async (action: string) =>
    (await pool().query(`SELECT admin_subject, resource_id, metadata FROM admin_audit_log WHERE action = $1 ORDER BY id`, [action])).rows as Array<{
      admin_subject: string
      resource_id: string
      metadata: object
    }>

  it("starts open; switching visibility audits once, on that quiz only, and a repeat is quiet", async () => {
    const res = await send("get", `/api/admin/tests/${testId}/assignments`).expect(200)
    expect(res.headers["cache-control"]).toBe("no-store")
    expect(res.body).toEqual({ testId, visibility: "everyone", assignments: [] })
    const first = await send("put", visibilityPath(), { visibility: "assigned" }).expect(200)
    expect(first.body).toEqual({ testId, visibility: "assigned" })
    expect(first.headers["cache-control"]).toBe("no-store")
    await send("put", visibilityPath(), { visibility: "assigned" }).expect(200)
    expect(await accessOf(testId)).toEqual({ testId, visibility: "assigned", assignments: [] })
    expect(await accessOf(otherTestId)).toEqual({ testId: otherTestId, visibility: "everyone", assignments: [] })
    expect(await audits("quiz_visibility_changed")).toEqual([
      { admin_subject: ADMIN_SUB, resource_id: testId, metadata: { from: "everyone", to: "assigned", clientId: "quiz-admin-mcp" } },
    ])
    await send("put", visibilityPath(), { visibility: "everyone" }).expect(200)
    expect((await accessOf(testId)).visibility).toBe("everyone")
    expect(await audits("quiz_visibility_changed")).toHaveLength(2)
  })

  it("assigns with a due date, lists the state, moves the date, takes none, unassigns", async () => {
    const made = await send("put", assignPath(), { dueDate: "2026-12-01" }).expect(200)
    expect(made.headers["cache-control"]).toBe("no-store")
    expect(made.body).toEqual({ testId, studentId: kid.studentId, dueDate: "2026-12-01", created: true })
    expect(await access()).toEqual({
      testId,
      visibility: "everyone",
      assignments: [assignment(kid.studentId, { dueDate: "2026-12-01", state: "not_started" })],
    })
    expect(await accessOf(otherTestId)).toEqual({ testId: otherTestId, visibility: "everyone", assignments: [] })
    expect((await send("put", assignPath(), { dueDate: "2026-12-20" }).expect(200)).body).toEqual({
      testId,
      studentId: kid.studentId,
      dueDate: "2026-12-20",
      created: false,
    })
    expect((await access()).assignments).toEqual([assignment(kid.studentId, { dueDate: "2026-12-20", state: "not_started" })])
    expect((await send("put", assignPath(), {}).expect(200)).body).toEqual({ testId, studentId: kid.studentId, dueDate: null, created: false })
    expect((await access()).assignments).toEqual([assignment(kid.studentId, { dueDate: null })])
    expect((await send("delete", assignPath()).expect(200)).body).toEqual({ testId, studentId: kid.studentId, removed: true })
    expect((await access()).assignments).toEqual([])
    expect(typeOf(await send("delete", assignPath()).expect(404))).toBe("assignment_not_found")
    const assigned = await audits("quiz_assigned")
    expect(assigned).toHaveLength(1)
    expect(assigned[0]).toMatchObject({ admin_subject: ADMIN_SUB, metadata: { testId, studentId: kid.studentId } })
    expect((await audits("quiz_assignment_due_changed")).map((row) => row.admin_subject)).toEqual([ADMIN_SUB, ADMIN_SUB])
    expect((await audits("quiz_unassigned")).map((row) => row.admin_subject)).toEqual([ADMIN_SUB])
  })

  it("keeps two quizzes and two learners apart", async () => {
    await send("put", assignPath(kid.studentId, testId), { dueDate: "2026-12-05" }).expect(200)
    await send("put", assignPath(sib.studentId, otherTestId), { dueDate: "2026-12-06" }).expect(200)
    expect((await accessOf(testId)).assignments).toEqual([assignment(kid.studentId, { dueDate: "2026-12-05" })])
    expect((await accessOf(otherTestId)).assignments).toEqual([assignment(sib.studentId, { dueDate: "2026-12-06" })])
    // Removing one learner from one quiz leaves the other pairs alone.
    await send("delete", assignPath(sib.studentId, testId)).expect(404)
    await send("delete", assignPath(kid.studentId, otherTestId)).expect(404)
    await send("delete", assignPath(kid.studentId, testId)).expect(200)
    expect((await accessOf(testId)).assignments).toEqual([])
    expect((await accessOf(otherTestId)).assignments).toEqual([assignment(sib.studentId, { dueDate: "2026-12-06" })])
    await send("delete", assignPath(sib.studentId, otherTestId)).expect(200)
  })

  it("answers 404 for what is not there, with the right problem type", async () => {
    expect(typeOf(await send("get", `/api/admin/tests/${NOBODY}/assignments`).expect(404))).toBe("test_not_found")
    expect(typeOf(await send("get", "/api/admin/tests/not-a-uuid/assignments").expect(404))).toBe("test_not_found")
    expect(typeOf(await send("put", visibilityPath(NOBODY), { visibility: "assigned" }).expect(404))).toBe("test_not_found")
    expect(typeOf(await send("put", visibilityPath("not-a-uuid"), { visibility: "assigned" }).expect(404))).toBe("test_not_found")
    expect(typeOf(await send("put", assignPath(NOBODY), {}).expect(404))).toBe("learner_not_found")
    expect(typeOf(await send("put", assignPath("not-a-uuid"), {}).expect(404))).toBe("learner_not_found")
    expect(typeOf(await send("put", assignPath(kid.studentId, NOBODY), {}).expect(404))).toBe("test_not_found")
    expect(typeOf(await send("put", assignPath(kid.studentId, "not-a-uuid"), {}).expect(404))).toBe("test_not_found")
    expect(typeOf(await send("delete", assignPath(NOBODY)).expect(404))).toBe("assignment_not_found")
    expect(typeOf(await send("delete", assignPath("not-a-uuid")).expect(404))).toBe("assignment_not_found")
    expect(typeOf(await send("delete", assignPath(kid.studentId, NOBODY)).expect(404))).toBe("assignment_not_found")
    expect(typeOf(await send("delete", assignPath(kid.studentId, "not-a-uuid")).expect(404))).toBe("test_not_found")
    expect((await access()).assignments).toEqual([])
  })

  it.each([
    ["visibility", { visibility: "hidden" }, "invalid_visibility"],
    ["visibility", {}, "invalid_visibility"],
    ["visibility", { visibility: "assigned", extra: 1 }, "invalid_visibility"],
    ["assignment", { dueDate: "2026-02-30" }, "invalid_assignment"],
    ["assignment", { dueDate: "2026-12-03T10:00:00Z" }, "invalid_assignment"],
    ["assignment", { dueDate: "0001-01-01" }, "invalid_assignment"],
    ["assignment", { dueDate: null, extra: 1 }, "invalid_assignment"],
  ])("rejects a bad %s body %j with %s and changes nothing", async (kind, body, type) => {
    const path = kind === "visibility" ? visibilityPath() : assignPath()
    const res = await send("put", path, body).expect(400)
    expect(typeOf(res)).toBe(type)
    expect(Array.isArray((res.body as { issues: unknown }).issues)).toBe(true)
    expect(await access()).toEqual({ testId, visibility: "everyone", assignments: [] })
  })

  it("refuses a learner token (403) and a missing token (401) on every route", async () => {
    const before = (await audits("quiz_assigned")).length
    const routes: Array<["get" | "put" | "delete", string, object | undefined]> = [
      ["get", `/api/admin/tests/${testId}/assignments`, undefined],
      ["put", visibilityPath(), { visibility: "assigned" }],
      ["put", assignPath(), {}],
      ["delete", assignPath(), undefined],
    ]

    for (const [method, path, body] of routes) {
      await send(method, path, body, kid.token).expect(403)
      const bare = request(http())[method](path)
      await (body === undefined ? bare : bare.send(body)).expect(401)
    }

    expect(await access()).toEqual({ testId, visibility: "everyone", assignments: [] })
    expect(await audits("quiz_assigned")).toHaveLength(before)
  })

  it("answers 404 or 409, never 500, when a parent vanishes mid-write", async () => {
    const p = pool()
    const trigger = (name: string, constraint: string) =>
      p.query(`
        CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'vanished' USING ERRCODE = '23503', CONSTRAINT = '${constraint}'; END $$;
        CREATE TRIGGER ${name} BEFORE INSERT ON test_assignment FOR EACH ROW EXECUTE FUNCTION ${name}()`)
    const drop = (name: string) => p.query(`DROP TRIGGER ${name} ON test_assignment; DROP FUNCTION ${name}()`)

    for (const [constraint, status, type] of [
      ["test_assignment_test_id_fkey", 404, "test_not_found"],
      ["test_assignment_student_id_fkey", 404, "learner_not_found"],
      ["test_assignment_other_fkey", 409, "assignment_conflict"],
    ] as const) {
      await trigger("vanish", constraint)

      try {
        expect(typeOf(await send("put", assignPath(), {}).expect(status))).toBe(type)
      } finally {
        await drop("vanish")
      }
    }

    expect((await access()).assignments).toEqual([])
  })

  it.each(["Asia/Bangkok", "America/Bogota"])("never reports overdue, whatever the server time zone (%s)", async (zone) => {
    const realTz = process.env.TZ
    process.env.TZ = zone

    try {
      await send("put", assignPath(), { dueDate: "2000-01-01" }).expect(200)
      expect((await access()).assignments).toEqual([assignment(kid.studentId, { dueDate: "2000-01-01", state: "not_started" })])
    } finally {
      await send("delete", assignPath())

      if (realTz === undefined) {
        delete process.env.TZ
      } else {
        process.env.TZ = realTz
      }
    }
  })
})
