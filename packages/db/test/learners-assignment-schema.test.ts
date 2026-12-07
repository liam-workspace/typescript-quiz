import { randomUUID } from "node:crypto"
import { describe, expect, it } from "vitest"
import { withDatabase } from "./helpers/database.js"
import { seedPublishedTest } from "./helpers/fixtures.js"

const assign = `INSERT INTO test_assignment (test_id, student_id, assigned_by, due_date)
                VALUES ($1, $2, $3, $4)`

describe("migration 1019: learners and assignment", () => {
  it("starts students active and quizzes open; rejects an unknown visibility", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const s = await pool.query<{ disabled_at: Date | null }>(
        `SELECT disabled_at FROM student WHERE id = $1`,
        [fx.studentId],
      )
      const t = await pool.query<{ visibility: string }>(
        `SELECT visibility FROM test WHERE id = $1`,
        [fx.testId],
      )
      expect(s.rows[0].disabled_at).toBeNull()
      expect(t.rows[0].visibility).toBe("everyone")
      await expect(
        pool.query(`UPDATE test SET visibility = 'hidden' WHERE id = $1`, [
          fx.testId,
        ]),
      ).rejects.toMatchObject({ constraint: "test_visibility_known" })
    })
  }, 120_000)

  it("holds one assignment per quiz and learner, no blank assigner, a due date is a day", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      await pool.query(assign, [
        fx.testId,
        fx.studentId,
        "admin-1",
        "2026-12-03",
      ])
      const day = await pool.query<{ due: string }>(
        `SELECT due_date::text AS due FROM test_assignment`,
      )
      expect(day.rows[0].due).toBe("2026-12-03")
      await expect(
        pool.query(assign, [fx.testId, fx.studentId, "admin-2", null]),
      ).rejects.toMatchObject({
        code: "23505",
        constraint: "test_assignment_unique",
      })
      const other = randomUUID()
      await pool.query(
        `INSERT INTO student (id, subject_claim, email, display_name) VALUES ($1, 'sub-b', 'b@example.test', 'B')`,
        [other],
      )
      await expect(
        pool.query(assign, [fx.testId, other, "  ", null]),
      ).rejects.toMatchObject({
        constraint: "test_assignment_assigned_by_not_blank",
      })
    })
  }, 120_000)
})
