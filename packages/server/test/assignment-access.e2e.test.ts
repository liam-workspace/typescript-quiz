import type { PgPool } from "@liam-workspace/node-postgres"
import { randomUUID } from "node:crypto"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { createTestApp, type TestApp } from "./helpers/app.js"
import { seedOfflineFixture, type OfflineFixture } from "./helpers/offline-fixture.js"
import { provisionStudent } from "./helpers/write-fixture.js"

const NOW = new Date("2026-12-02T09:00:00.000Z")
const NOT_PUBLISHED = { type: "test_not_published", title: "The test is not published.", status: 409 } as const

interface Learner {
  studentId: string
  token: string
}
interface Quiz {
  slug: string
  testId: string
  fx: OfflineFixture
}

describe("who sees a quiz, over HTTP", () => {
  let app: TestApp | undefined = undefined

  beforeAll(async () => {
    app = await createTestApp({ now: NOW })
  })
  afterAll(async () => {
    await app?.close()
  })

  const pool = () => app!.get<PgPool>(REQUEST_POOL)
  const http = () => app!.http.getHttpServer() as App
  const as = (token: string) => ({
    get: (path: string) => request(http()).get(path).set("Authorization", `Bearer ${token}`),
    post: (path: string) => request(http()).post(path).set("Authorization", `Bearer ${token}`),
  })
  // Access changes are written straight to the tables, not through the admin endpoints: those append to
  // admin_audit_log, which is append-only and counted by admin-assignments.e2e on the same shared database.
  // The endpoints themselves are covered in admin-assignments.e2e.test.ts.
  const setVisibility = (target: Quiz, visibility: "everyone" | "assigned") =>
    pool().query(`UPDATE test SET visibility = $2 WHERE id = $1`, [target.testId, visibility])
  const assign = (target: Quiz, studentId: string, dueDate: string | null = null) =>
    pool().query(
      `INSERT INTO test_assignment (test_id, student_id, due_date, assigned_by) VALUES ($1, $2, $3::date, 'access-e2e')`,
      [target.testId, studentId, dueDate],
    )
  const unassign = (target: Quiz, studentId: string) =>
    pool().query(`DELETE FROM test_assignment WHERE test_id = $1 AND student_id = $2`, [target.testId, studentId])
  const archive = (target: Quiz) => pool().query(`UPDATE test SET archived_at = now() WHERE id = $1`, [target.testId])
  // Scoped to this test's own quizzes: the database is shared with other files, so the whole catalogue is not ours to assert on.
  const slugsFor = async (token: string, own: Quiz[]) =>
    (((await as(token).get("/api/tests").expect(200)).body as { tests: Array<{ slug: string }> }).tests)
      .map((t) => t.slug)
      .filter((slug) => own.some((q) => q.slug === slug))
      .sort()

  async function quiz(slug: string): Promise<Quiz> {
    const fx = await seedOfflineFixture(app!, slug)
    const { rows } = await pool().query<{ id: string }>(`SELECT id FROM test WHERE slug = $1`, [slug])

    return { slug, testId: rows[0]?.id ?? "", fx }
  }
  const learner = (sub: string): Promise<Learner> => provisionStudent(app!, sub)
  const attemptCount = async (studentId: string) =>
    (await pool().query(`SELECT 1 FROM attempt WHERE student_id = $1`, [studentId])).rowCount
  const startEvent = (q: Quiz) => ({
    eventSeq: 1,
    type: "start",
    clientAt: new Date(NOW.getTime() - 60_000).toISOString(),
    payload: { slug: q.slug, testVersionId: q.fx.versionId },
  })
  const sync = (token: string, attemptId: string, q: Quiz) =>
    as(token).post("/api/attempts/offline-sync").send({ attemptId, clientSentAt: NOW.toISOString(), events: [startEvent(q)] })
  const journalRefusal = (capturedAs: unknown) => ({
    type: "offline_journal_invalid",
    title: "The offline journal is structurally impossible.",
    status: 422,
    reason: "version_unavailable",
    eventSeq: 1,
    retryable: false,
    capturedAs,
  })
  const failedWrites = async (attemptId: string) =>
    (await pool().query<{ reason: string }>(`SELECT reason FROM failed_write WHERE attempt_id = $1`, [attemptId])).rows.map((r) => r.reason)

  it("hides a quiz in all four places from an unassigned learner and shows the assigned one its due date", async () => {
    const gated = await quiz("acc-four-gated")
    const open = await quiz("acc-four-open")
    const mia = await learner("sub-four-mia")
    const leo = await learner("sub-four-leo")
    await setVisibility(gated, "assigned")
    await assign(gated, mia.studentId, "2026-12-05")

    expect(await slugsFor(leo.token, [gated, open])).toEqual([open.slug])
    expect(await slugsFor(mia.token, [gated, open])).toEqual([gated.slug, open.slug])
    await as(leo.token).get(`/api/tests/${gated.slug}`).expect(404)
    await as(leo.token).get(`/api/tests/${gated.slug}/offline-bundle`).expect(404)
    const refused = await as(leo.token).post("/api/attempts").send({ slug: gated.slug }).expect(409)
    expect(refused.body).toEqual(NOT_PUBLISHED)
    // A hidden quiz reads exactly like one that does not exist: no existence leak.
    const missing = await as(leo.token).post("/api/attempts").send({ slug: "acc-no-such-quiz" })
    expect(missing.status).toBe(409)
    expect(missing.body).toEqual(refused.body)
    expect(await attemptCount(leo.studentId)).toBe(0)

    const cards = ((await as(mia.token).get("/api/tests").expect(200)).body as { tests: Array<{ slug: string; assigned: boolean; dueDate: string | null }> }).tests
    expect(cards.find((t) => t.slug === gated.slug)).toMatchObject({ assigned: true, dueDate: "2026-12-05" })
    expect(cards.find((t) => t.slug === open.slug)).toMatchObject({ assigned: false, dueDate: null })
    await as(mia.token).get(`/api/tests/${gated.slug}`).expect(200)
    await as(mia.token).get(`/api/tests/${gated.slug}/offline-bundle`).expect(200)
    await as(mia.token).post("/api/attempts").send({ slug: gated.slug }).expect(201)
    // The control quiz is open to the unassigned learner in every place.
    await as(leo.token).get(`/api/tests/${open.slug}`).expect(200)
    await as(leo.token).get(`/api/tests/${open.slug}/offline-bundle`).expect(200)
    await as(leo.token).post("/api/attempts").send({ slug: open.slug }).expect(201)
  })

  it("lets a learner mid-attempt carry on when the quiz is unassigned, and refuses a new start", async () => {
    const gated = await quiz("acc-resume-gated")
    const open = await quiz("acc-resume-open")
    const mia = await learner("sub-resume-mia")
    const leo = await learner("sub-resume-leo")
    await setVisibility(gated, "assigned")
    await assign(gated, mia.studentId)
    const started = await as(mia.token).post("/api/attempts").send({ slug: gated.slug }).expect(201)
    const attemptId = (started.body as { id: string }).id

    await unassign(gated, mia.studentId)
    const resumed = await as(mia.token).post("/api/attempts").send({ slug: gated.slug }).expect(200)
    expect((resumed.body as { id: string }).id).toBe(attemptId)
    await as(mia.token).get(`/api/attempts/${attemptId}`).expect(200)
    // Inside the attempt, the rules screen stays reachable.
    await as(mia.token).get(`/api/tests/${gated.slug}`).expect(200)
    // A learner with no attempt cannot see it; the attempt owner's other routes are unaffected.
    await as(leo.token).get(`/api/tests/${gated.slug}`).expect(404)
    await as(mia.token).get(`/api/tests/${open.slug}`).expect(200)
  })

  it("narrowing visibility to assigned mid-attempt lets the attempt continue but refuses the next start", async () => {
    const narrowed = await quiz("acc-narrow-a")
    const control = await quiz("acc-narrow-b")
    const mia = await learner("sub-narrow-mia")
    const leo = await learner("sub-narrow-leo")
    const started = await as(leo.token).post("/api/attempts").send({ slug: narrowed.slug }).expect(201)
    const attemptId = (started.body as { id: string }).id

    await setVisibility(narrowed, "assigned")
    // Neither learner is assigned: the in-progress attempt continues, and nobody can start a new one.
    const resumed = await as(leo.token).post("/api/attempts").send({ slug: narrowed.slug }).expect(200)
    expect((resumed.body as { id: string }).id).toBe(attemptId)
    await as(leo.token).get(`/api/attempts/${attemptId}`).expect(200)
    await as(mia.token).post("/api/attempts").send({ slug: narrowed.slug }).expect(409)
    expect(await attemptCount(mia.studentId)).toBe(0)
    await as(mia.token).post("/api/attempts").send({ slug: control.slug }).expect(201)
  })

  it("syncs an offline journal for a hidden quiz only when its bundle was issued, never when guessed", async () => {
    const gated = await quiz("acc-sync-gated")
    const control = await quiz("acc-sync-control")
    const mia = await learner("sub-sync-mia")
    const leo = await learner("sub-sync-leo")
    await setVisibility(gated, "assigned")
    await assign(gated, mia.studentId)
    await as(mia.token).get(`/api/tests/${gated.slug}/offline-bundle`).expect(200)
    await unassign(gated, mia.studentId)

    // Leo guessed the version id: refused as an unknown version, the journal kept, no attempt created.
    const guessedId = randomUUID()
    const guessed = await sync(leo.token, guessedId, gated).expect(422)
    expect(guessed.body).toEqual(journalRefusal(expect.any(String)))
    expect(await attemptCount(leo.studentId)).toBe(0)
    expect(await failedWrites(guessedId)).toEqual(["offline_journal_invalid"])

    // Mia was issued the bundle while visible, then unassigned: her offline attempt is adopted.
    const issuedId = randomUUID()
    const adopted = await sync(mia.token, issuedId, gated).expect(200)
    expect(adopted.body).toEqual({ attemptId: issuedId, ackedThrough: 1, applied: 1, late: 0, rejected: 0, answersAcked: 0, finalized: null })
    expect(await attemptCount(mia.studentId)).toBe(1)

    // Control: an open quiz syncs for a learner who never fetched its bundle.
    const controlId = randomUUID()
    await sync(leo.token, controlId, control).expect(200)
  })

  it("refuses to sync a new attempt on an archived quiz even when its bundle was issued", async () => {
    const doomed = await quiz("acc-archive-a")
    const control = await quiz("acc-archive-b")
    const mia = await learner("sub-archive-mia")
    const leo = await learner("sub-archive-leo")
    await as(mia.token).get(`/api/tests/${doomed.slug}/offline-bundle`).expect(200)
    await as(leo.token).get(`/api/tests/${control.slug}/offline-bundle`).expect(200)
    await archive(doomed)

    const id = randomUUID()
    const refused = await sync(mia.token, id, doomed).expect(422)
    expect(refused.body).toEqual(journalRefusal(expect.any(String)))
    expect(await attemptCount(mia.studentId)).toBe(0)
    expect(await failedWrites(id)).toEqual(["offline_journal_invalid"])
    await sync(leo.token, randomUUID(), control).expect(200)
  })

  it("keeps a paused learner at 403 student_disabled on the start and sync routes", async () => {
    const q = await quiz("acc-paused-a")
    const open = await quiz("acc-paused-b")
    const mia = await learner("sub-paused-mia")
    const leo = await learner("sub-paused-leo")
    await pool().query(`UPDATE student SET disabled_at = now() WHERE id = $1`, [mia.studentId])

    for (const res of [
      await as(mia.token).post("/api/attempts").send({ slug: q.slug }),
      await sync(mia.token, randomUUID(), q),
      await as(mia.token).get(`/api/tests/${q.slug}`),
    ]) {
      expect(res.status).toBe(403)
      expect(res.body).toMatchObject({ type: "student_disabled", status: 403 })
    }
    expect(await attemptCount(mia.studentId)).toBe(0)
    await as(leo.token).post("/api/attempts").send({ slug: open.slug }).expect(201)
  })
})
