import type pg from "pg"
import { describe, expect, it } from "vitest"
import { type AuditActor, listAdminLearners, loadAdminLearner, updateAdminLearner, upsertAssignment } from "../src/admin.js"
import { upsertStudentBySubject } from "../src/repositories/student.repository.js"
import { ACTOR, addHiddenQuiz, addStudent, finishAttempt } from "./helpers/access.js"
import { withDatabase } from "./helpers/database.js"
import { seedPublishedTest } from "./helpers/fixtures.js"

const TODAY = "2026-12-02"
const actions = async (pool: pg.Pool) => (await pool.query<{ action: string }>(`SELECT action FROM admin_audit_log ORDER BY created_at, id`)).rows.map((r) => r.action)
// eslint-disable-next-line max-params -- Test shorthand: pool, learner, patch, optional actor.
const patch = (pool: pg.Pool, id: string, p: Parameters<typeof updateAdminLearner>[1]["patch"], actor: AuditActor = ACTOR) => updateAdminLearner(pool, { id, patch: p }, actor)

describe("admin learner detail and list", () => {
  it("returns profile, status, assignments and recent attempts; the list carries status", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      await upsertAssignment(pool, { testId: fx.testId, studentId: fx.studentId, dueDate: "2026-11-01" }, ACTOR)
      await finishAttempt(pool, fx.studentId, fx.versionId)
      await patch(pool, fx.studentId, { disabled: true, level: "primary-step-1" })
      const learner = await loadAdminLearner(pool, { id: fx.studentId, today: TODAY })
      expect(learner).toMatchObject({ id: fx.studentId, displayName: "Tom", level: "primary-step-1", disabled: true, subjectClaim: "sub-tom", attemptCount: 1 })
      expect(learner?.disabledAt).toEqual(expect.any(String))
      expect(learner?.assignments).toEqual([expect.objectContaining({ testId: fx.testId, dueDate: "2026-11-01", state: "done" })])
      expect(learner?.attempts).toHaveLength(1)
      expect((await listAdminLearners(pool, { limit: 20, cursor: null })).items[0]).toMatchObject({ displayName: "Tom", level: "primary-step-1", disabled: true })
      expect(await loadAdminLearner(pool, { id: "00000000-0000-4000-8000-000000000000", today: TODAY })).toBeNull()
    })
  }, 120_000)
})

describe("updating a learner", () => {
  it("renames, sets and clears the level, pauses and resumes: one audit row each", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      expect(await patch(pool, fx.studentId, { displayName: "Tommy", level: "primary-step-2" })).toEqual({ kind: "ok", changed: ["displayName", "level"] })
      expect(await patch(pool, fx.studentId, { level: null })).toEqual({ kind: "ok", changed: ["level"] })
      expect(await patch(pool, fx.studentId, { disabled: true })).toEqual({ kind: "ok", changed: ["access"] })
      expect((await loadAdminLearner(pool, { id: fx.studentId, today: TODAY }))?.disabled).toBe(true)
      expect(await patch(pool, fx.studentId, { disabled: false })).toEqual({ kind: "ok", changed: ["access"] })
      expect(await actions(pool)).toEqual(["learner_profile_updated", "learner_profile_updated", "learner_access_paused", "learner_access_resumed"])
    })
  }, 120_000)

  it("a no-op patch writes no audit row and keeps updated_at", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const read = async () => (await pool.query<{ updated_at: Date }>(`SELECT updated_at FROM student WHERE id = $1`, [fx.studentId])).rows[0].updated_at
      const before = await read()
      expect(await patch(pool, fx.studentId, { displayName: "Tom", disabled: false })).toEqual({ kind: "ok", changed: [] })
      expect(await actions(pool)).toEqual([])
      expect(await read()).toEqual(before)
    })
  }, 120_000)

  it("refuses to pause the admin's own profile and changes nothing; renaming oneself is fine", async () => {
    await withDatabase(async (pool) => {
      const { student } = await upsertStudentBySubject(pool, { subjectClaim: ACTOR.subject, email: "me@example.test", displayName: "Me" })
      expect(await patch(pool, student.id, { disabled: true, displayName: "Renamed" })).toEqual({ kind: "self_disable" })
      expect(await loadAdminLearner(pool, { id: student.id, today: TODAY })).toMatchObject({ disabled: false, displayName: "Me" })
      expect(await actions(pool)).toEqual([])
      expect(await patch(pool, student.id, { displayName: "Me too" })).toEqual({ kind: "ok", changed: ["displayName"] })
    })
  }, 120_000)

  it("reports an unknown learner and rolls back when the audit insert fails", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      expect(await patch(pool, "00000000-0000-4000-8000-000000000000", { disabled: true })).toEqual({ kind: "not_found" })
      await expect(patch(pool, fx.studentId, { disabled: true }, { subject: " ", clientId: null })).rejects.toThrow()
      expect((await loadAdminLearner(pool, { id: fx.studentId, today: TODAY }))?.disabled).toBe(false)
    })
  }, 120_000)
})

describe("learner isolation", () => {
  it("detail and updates touch only the named learner; another learner's rows never leak in", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const other = await addStudent(pool, "Ann")
      const quiz2 = await addHiddenQuiz(pool, "second")
      await upsertAssignment(pool, { testId: fx.testId, studentId: fx.studentId, dueDate: null }, ACTOR)
      await upsertAssignment(pool, { testId: quiz2.testId, studentId: other, dueDate: "2026-12-01" }, ACTOR)
      await finishAttempt(pool, fx.studentId, fx.versionId)
      await finishAttempt(pool, other, quiz2.versionId)
      await finishAttempt(pool, other, quiz2.versionId)
      await patch(pool, other, { disabled: true, level: "primary-step-2", displayName: "Anna" })

      const tom = await loadAdminLearner(pool, { id: fx.studentId, today: TODAY })
      expect(tom).toMatchObject({ displayName: "Tom", level: null, disabled: false, disabledAt: null, attemptCount: 1 })
      expect(tom?.assignments.map((a) => a.testId)).toEqual([fx.testId])
      expect(tom?.attempts.map((a) => a.testId)).toEqual([fx.testId])

      const ann = await loadAdminLearner(pool, { id: other, today: TODAY })
      expect(ann).toMatchObject({ displayName: "Anna", level: "primary-step-2", disabled: true, attemptCount: 2 })
      expect(ann?.assignments).toEqual([expect.objectContaining({ testId: quiz2.testId, dueDate: "2026-12-01", state: "done" })])
      expect(ann?.attempts.map((a) => a.testId)).toEqual([quiz2.testId, quiz2.testId])

      const list = (await listAdminLearners(pool, { limit: 20, cursor: null })).items
      expect(list.map((i) => [i.displayName, i.level, i.disabled])).toEqual([["Anna", "primary-step-2", true], ["Tom", null, false]])
    })
  }, 120_000)
})

describe("learner detail shape", () => {
  it("returns every field with distinct seeded values", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const other = await addStudent(pool, "Ann")
      const quiz2 = await addHiddenQuiz(pool, "second")
      await upsertAssignment(pool, { testId: fx.testId, studentId: fx.studentId, dueDate: "2026-12-10" }, ACTOR)
      await upsertAssignment(pool, { testId: quiz2.testId, studentId: fx.studentId, dueDate: "2026-11-01" }, ACTOR)
      await upsertAssignment(pool, { testId: quiz2.testId, studentId: other, dueDate: null }, ACTOR)
      const at = new Date("2026-12-01T10:00:00.000Z")
      const a1 = await finishAttempt(pool, fx.studentId, fx.versionId, at)
      await pool.query(`UPDATE attempt SET points_earned = 3, points_possible = 5 WHERE id = $1`, [a1])
      const a2 = await finishAttempt(pool, other, quiz2.versionId, at)
      await pool.query(`UPDATE attempt SET points_earned = 1, points_possible = 9 WHERE id = $1`, [a2])
      const student = (await pool.query<{ created_at: Date; a: Date }>(
        `SELECT s.created_at, (SELECT max(created_at) FROM attempt WHERE student_id = s.id) AS a FROM student s WHERE s.id = $1`, [fx.studentId])).rows[0]
      const created = (await pool.query<{ test_id: string; created_at: Date }>(`SELECT test_id, created_at FROM test_assignment WHERE student_id = $1`, [fx.studentId])).rows
      const assignedAt = (testId: string) => created.find((r) => r.test_id === testId)!.created_at.toISOString()

      expect(await loadAdminLearner(pool, { id: fx.studentId, today: TODAY })).toEqual({
        id: fx.studentId,
        subjectClaim: "sub-tom",
        displayName: "Tom",
        email: "tom@example.test",
        level: null,
        disabled: false,
        disabledAt: null,
        createdAt: student.created_at.toISOString(),
        attemptCount: 1,
        lastAttemptAt: student.a.toISOString(),
        assignments: [
          { testId: quiz2.testId, testTitle: "Quiz second", dueDate: "2026-11-01", state: "overdue", assignedAt: assignedAt(quiz2.testId) },
          { testId: fx.testId, testTitle: "TOEFL Primary — Practice Test 04", dueDate: "2026-12-10", state: "done", assignedAt: assignedAt(fx.testId) },
        ],
        attempts: [{ attemptId: a1, testId: fx.testId, testTitle: "TOEFL Primary — Practice Test 04", learnerId: fx.studentId, score: 3, maxScore: 5, completedAt: at.toISOString() }],
      })
    })
  }, 120_000)
})
