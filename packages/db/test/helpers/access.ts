import { randomUUID } from "node:crypto"
import type pg from "pg"
import { finalizeAttempt } from "../../src/repositories/attempt.repository.js"

export const ACTOR = { subject: "oidc|admin-1", clientId: "quiz-admin-mcp" }

export async function addStudent(pool: pg.Pool, name: string): Promise<string> {
  const id = randomUUID()

  await pool.query(`INSERT INTO student (id, subject_claim, email, display_name) VALUES ($1, $2, $3, $4)`, [id, `sub-${id}`, `${name.toLowerCase()}@example.test`, name])

  return id
}

export async function setVisibility(pool: pg.Pool, testId: string, visibility: "everyone" | "assigned"): Promise<void> {
  await pool.query(`UPDATE test SET visibility = $2 WHERE id = $1`, [testId, visibility])
}

// eslint-disable-next-line max-params -- Fixed shape the later access tests call.
export async function assignRow(pool: pg.Pool, testId: string, studentId: string, dueDate: string | null = null): Promise<void> {
  await pool.query(`INSERT INTO test_assignment (test_id, student_id, assigned_by, due_date) VALUES ($1, $2, 'oidc|admin-1', $3)`, [testId, studentId, dueDate])
}

/** A submitted attempt, finished at `at` (default: two hours ago). */
// eslint-disable-next-line max-params -- Fixed shape the later access tests call.
export async function finishAttempt(pool: pg.Pool, studentId: string, versionId: string, at: Date = new Date(Date.now() - 2 * 3_600_000)): Promise<string> {
  const id = randomUUID()

  await pool.query(
    `INSERT INTO attempt (id, student_id, test_version_id, status, started_at, expires_at)
     VALUES ($1, $2, $3, 'in_progress', $4::timestamptz - interval '30 minutes', $4)`,
    [id, studentId, versionId, at],
  )
  await finalizeAttempt(pool, { attemptId: id, status: "submitted", submittedAt: at })

  return id
}

/** A second published quiz (no sections), hidden from learners unless assigned. */
export async function addHiddenQuiz(pool: pg.Pool, slug: string): Promise<{ testId: string, versionId: string }> {
  const testId = randomUUID()
  const versionId = randomUUID()

  await pool.query(`INSERT INTO test (id, slug, visibility) VALUES ($1, $2, 'assigned')`, [testId, slug])
  await pool.query(`INSERT INTO test_version (id, test_id, version, title, duration_seconds) VALUES ($1, $2, 1, $3, 3000)`, [versionId, testId, `Quiz ${slug}`])
  await pool.query(`UPDATE test_version SET published_at = now() WHERE id = $1`, [versionId])
  await pool.query(`UPDATE test SET current_version_id = $1 WHERE id = $2`, [versionId, testId])

  return { testId, versionId }
}
