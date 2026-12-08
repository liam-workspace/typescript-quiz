import type pg from "pg"
import { describe, expect, it } from "vitest"
import { loadTestAccess, removeAssignment, setTestVisibility, upsertAssignment } from "../src/admin.js"
import { ACTOR, addHiddenQuiz, addStudent, finishAttempt, setVisibility } from "./helpers/access.js"
import { withDatabase } from "./helpers/database.js"
import { seedPublishedTest } from "./helpers/fixtures.js"

const NOBODY = "00000000-0000-4000-8000-000000000000"
const BAD_ACTOR = { subject: " ", clientId: null }
interface AuditRow { action: string; resource_type: string; resource_id: string; admin_subject: string; metadata: Record<string, unknown> }
const audits = async (pool: pg.Pool) =>
  (await pool.query<AuditRow>(`SELECT action, resource_type, resource_id, admin_subject, metadata FROM admin_audit_log ORDER BY created_at, id`)).rows

describe("test visibility", () => {
  it("changes once and audits once; a repeat or an unknown quiz writes nothing", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const set = (testId: string) => setTestVisibility(pool, { testId, visibility: "assigned" }, ACTOR)
      expect(await set(fx.testId)).toEqual({ testId: fx.testId, visibility: "assigned", changed: true })
      expect((await set(fx.testId))?.changed).toBe(false)
      expect(await set(NOBODY)).toBeNull()
      expect(await audits(pool)).toEqual([{ action: "quiz_visibility_changed", resource_type: "test", resource_id: fx.testId, admin_subject: ACTOR.subject, metadata: { from: "everyone", to: "assigned", clientId: ACTOR.clientId } }])
    })
  }, 120_000)

  it("rolls the change back when its audit row cannot be written", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      await expect(setTestVisibility(pool, { testId: fx.testId, visibility: "assigned" }, BAD_ACTOR)).rejects.toThrow()
      expect((await pool.query<{ visibility: string }>(`SELECT visibility FROM test WHERE id = $1`, [fx.testId])).rows[0].visibility).toBe("everyone")
    })
  }, 120_000)
})

describe("assignments", () => {
  it("assigns, moves the due date, ignores a repeat; audits only real changes", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const put = (dueDate: string | null) => upsertAssignment(pool, { testId: fx.testId, studentId: fx.studentId, dueDate }, ACTOR)
      expect(await put("2026-12-10")).toMatchObject({ kind: "ok", created: true, changed: true, dueDate: "2026-12-10" })
      expect(await put("2026-12-10")).toMatchObject({ created: false, changed: false })
      expect(await put(null)).toMatchObject({ created: false, changed: true, dueDate: null })
      const rows = await audits(pool)
      expect(rows.map((r) => r.action)).toEqual(["quiz_assigned", "quiz_assignment_due_changed"])
      expect(rows[1].metadata).toMatchObject({ from: "2026-12-10", to: null })
    })
  }, 120_000)

  it("refuses unknown ids without writing; rolls back on an audit failure", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      expect(await upsertAssignment(pool, { testId: NOBODY, studentId: fx.studentId, dueDate: null }, ACTOR)).toEqual({ kind: "test_not_found" })
      expect(await upsertAssignment(pool, { testId: fx.testId, studentId: NOBODY, dueDate: null }, ACTOR)).toEqual({ kind: "learner_not_found" })
      await expect(upsertAssignment(pool, { testId: fx.testId, studentId: fx.studentId, dueDate: null }, BAD_ACTOR)).rejects.toThrow()
      expect((await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM test_assignment`)).rows[0].n).toBe(0)
      expect(await audits(pool)).toEqual([])
    })
  }, 120_000)

  it("unassigns once, audits it, and leaves past results", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const ids = { testId: fx.testId, studentId: fx.studentId }
      await upsertAssignment(pool, { ...ids, dueDate: null }, ACTOR)
      await finishAttempt(pool, fx.studentId, fx.versionId)
      expect([await removeAssignment(pool, ids, ACTOR), await removeAssignment(pool, ids, ACTOR)]).toEqual([true, false])
      expect((await audits(pool)).map((r) => r.action)).toEqual(["quiz_assigned", "quiz_unassigned"])
      expect((await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM attempt WHERE status <> 'in_progress'`)).rows[0].n).toBe(1)
    })
  }, 120_000)

  it("lists who is assigned: done, overdue, not started, paused", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const late = await addStudent(pool, "Late")
      const early = await addStudent(pool, "Early")
      for (const [studentId, dueDate] of [[fx.studentId, "2026-11-01"], [late, "2026-11-01"], [early, "2026-12-30"]] as const) {
        await upsertAssignment(pool, { testId: fx.testId, studentId, dueDate }, ACTOR)
      }
      await finishAttempt(pool, fx.studentId, fx.versionId)
      await pool.query(`UPDATE student SET disabled_at = now() WHERE id = $1`, [early])
      const access = await loadTestAccess(pool, { testId: fx.testId, today: "2026-12-02" })
      const by = Object.fromEntries((access?.assignments ?? []).map((a) => [a.learnerName, a]))
      expect(access?.visibility).toBe("everyone")
      expect(by.Tom.state).toBe("done")
      expect(by.Late.state).toBe("overdue")
      expect(by.Early).toMatchObject({ state: "not_started", learnerDisabled: true, assignedBy: ACTOR.subject })
      expect(await loadTestAccess(pool, { testId: NOBODY, today: "2026-12-02" })).toBeNull()
    })
  }, 120_000)
})

describe("correlations across quizzes and learners", () => {
  it("scopes state, the list, unassigning and the due-date timestamp to one quiz and learner", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const other = await addHiddenQuiz(pool, "other-quiz")
      const ann = await addStudent(pool, "Ann")
      const past = "2026-11-01"

      for (const testId of [fx.testId, other.testId]) {
        for (const studentId of [fx.studentId, ann]) {
          await upsertAssignment(pool, { testId, studentId, dueDate: past }, ACTOR)
        }
      }
      // Tom finishes only the other quiz; Ann finishes nothing.
      await finishAttempt(pool, fx.studentId, other.versionId)

      const state = async (testId: string) =>
        Object.fromEntries(((await loadTestAccess(pool, { testId, today: "2026-12-02" }))?.assignments ?? []).map((a) => [a.learnerName, a.state]))
      expect(await state(fx.testId)).toEqual({ Tom: "overdue", Ann: "overdue" })
      expect(await state(other.testId)).toEqual({ Tom: "done", Ann: "overdue" })

      const [{ updated_at: before }] = (await pool.query<{ updated_at: Date }>(`SELECT updated_at FROM test_assignment WHERE test_id = $1 AND student_id = $2`, [fx.testId, ann])).rows
      await upsertAssignment(pool, { testId: fx.testId, studentId: ann, dueDate: "2026-12-31" }, ACTOR)
      const { rows } = (await pool.query<{ test_id: string; student_id: string; due: string | null; updated_at: Date }>(`SELECT test_id, student_id, due_date::text AS due, updated_at FROM test_assignment`))
      const row = (t: string, s: string) => rows.find((r) => r.test_id === t && r.student_id === s) ?? { due: "missing", updated_at: new Date(0) }
      expect(row(fx.testId, ann).due).toBe("2026-12-31")
      expect(row(fx.testId, ann).updated_at.getTime()).toBeGreaterThan(before.getTime())
      expect(row(other.testId, ann).due).toBe(past)
      expect(row(fx.testId, fx.studentId).due).toBe(past)

      expect(await removeAssignment(pool, { testId: fx.testId, studentId: ann }, ACTOR)).toBe(true)
      expect((await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM test_assignment`)).rows[0].n).toBe(3)
      expect(await removeAssignment(pool, { testId: other.testId, studentId: NOBODY }, ACTOR)).toBe(false)

      const stamp = async () => (await pool.query<{ updated_at: Date }>(`SELECT updated_at FROM test WHERE id = $1`, [fx.testId])).rows[0].updated_at.getTime()
      const stampBefore = await stamp()
      await setVisibility(pool, other.testId, "everyone")
      await setTestVisibility(pool, { testId: fx.testId, visibility: "assigned" }, ACTOR)
      expect((await pool.query<{ visibility: string }>(`SELECT visibility FROM test WHERE id = $1`, [other.testId])).rows[0].visibility).toBe("everyone")
      expect(await stamp()).toBeGreaterThan(stampBefore)

      // A due date of today is not overdue yet.
      await upsertAssignment(pool, { testId: other.testId, studentId: ann, dueDate: "2026-12-02" }, ACTOR)
      expect((await state(other.testId)).Ann).toBe("not_started")
    })
  }, 120_000)
})
