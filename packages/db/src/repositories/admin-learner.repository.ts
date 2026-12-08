import { withTransaction, type PgPool, type PgQueryable } from "@liam-workspace/node-postgres"
import type { AdminLearnerDetail, AdminLearnerPatch } from "@pp/common"
import { insertAdminAudit, type AuditActor } from "./admin-audit.repository.js"

export type AdminLearnerRow = Omit<AdminLearnerDetail, "isSelf"> & { subjectClaim: string }

const RECENT_ATTEMPTS = 20

interface LearnerDbRow {
  id: string
  subject_claim: string
  display_name: string
  email: string
  level: AdminLearnerRow["level"]
  disabled_at: Date | null
  created_at: Date
  attempt_count: string
  last_attempt_at: Date | null
}

export async function loadAdminLearner(
  db: PgQueryable,
  input: { id: string; today: string },
): Promise<AdminLearnerRow | null> {
  const learner = await db.query<LearnerDbRow>(
    `SELECT s.id, s.subject_claim, s.display_name, s.email, s.level, s.disabled_at,
            s.created_at, activity.attempt_count, activity.last_attempt_at
       FROM student s
       LEFT JOIN LATERAL (
         SELECT count(*) AS attempt_count, max(created_at) AS last_attempt_at
           FROM attempt WHERE student_id = s.id
       ) activity ON true
      WHERE s.id = $1`,
    [input.id],
  )

  if (learner.rows.length === 0) {
    return null
  }

  const [row] = learner.rows
  const assignments = await db.query<{
    test_id: string
    title: string
    due_date: string | null
    created_at: Date
    state: AdminLearnerRow["assignments"][number]["state"]
  }>(
    `SELECT ta.test_id, latest.title, ta.due_date::text AS due_date, ta.created_at,
            CASE
              WHEN EXISTS (SELECT 1 FROM attempt a JOIN test_version v ON v.id = a.test_version_id
                            WHERE a.student_id = ta.student_id AND v.test_id = ta.test_id
                              AND a.status <> 'in_progress') THEN 'done'
              WHEN ta.due_date IS NOT NULL AND ta.due_date < $2::date THEN 'overdue'
              ELSE 'not_started'
            END AS state
       FROM test_assignment ta
       JOIN LATERAL (SELECT title FROM test_version WHERE test_id = ta.test_id
                      ORDER BY version DESC LIMIT 1) latest ON true
      WHERE ta.student_id = $1
      ORDER BY ta.due_date NULLS LAST, latest.title, ta.id`,
    [input.id, input.today],
  )
  const attempts = await db.query<{
    attempt_id: string
    test_id: string
    title: string
    points_earned: number
    points_possible: number
    submitted_at: Date
  }>(
    `SELECT a.id AS attempt_id, tv.test_id, tv.title, a.points_earned,
            a.points_possible, a.submitted_at
       FROM attempt a JOIN test_version tv ON tv.id = a.test_version_id
      WHERE a.student_id = $1 AND a.status <> 'in_progress'
      ORDER BY a.submitted_at DESC, a.id LIMIT ${RECENT_ATTEMPTS}`,
    [input.id],
  )

  return {
    id: row.id,
    subjectClaim: row.subject_claim,
    displayName: row.display_name,
    email: row.email,
    level: row.level,
    disabled: row.disabled_at !== null,
    disabledAt: row.disabled_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    attemptCount: Number(row.attempt_count),
    lastAttemptAt: row.last_attempt_at?.toISOString() ?? null,
    assignments: assignments.rows.map((a) => ({
      testId: a.test_id,
      testTitle: a.title,
      dueDate: a.due_date,
      state: a.state,
      assignedAt: a.created_at.toISOString(),
    })),
    attempts: attempts.rows.map((a) => ({
      attemptId: a.attempt_id,
      testId: a.test_id,
      testTitle: a.title,
      learnerId: row.id,
      score: a.points_earned,
      maxScore: a.points_possible,
      completedAt: a.submitted_at.toISOString(),
    })),
  }
}

export type UpdateLearnerOutcome =
  | { kind: "not_found" }
  | { kind: "self_disable" }
  | { kind: "ok"; changed: string[] }

export function updateAdminLearner(
  db: PgPool,
  input: { id: string; patch: AdminLearnerPatch },
  actor: AuditActor,
): Promise<UpdateLearnerOutcome> {
  return withTransaction(db, async (tx): Promise<UpdateLearnerOutcome> => {
    const { rows } = await tx.query<{
      subject_claim: string
      display_name: string
      level: AdminLearnerRow["level"]
      disabled_at: Date | null
    }>(
      `SELECT subject_claim, display_name, level, disabled_at
         FROM student WHERE id = $1 FOR UPDATE`,
      [input.id],
    )

    if (rows.length === 0) {
      return { kind: "not_found" }
    }

    const [row] = rows
    const { patch } = input

    // Under the row lock, before any write: an admin who is also a learner can
    // never lock themselves out, from any surface.
    if (patch.disabled === true && row.subject_claim === actor.subject) {
      return { kind: "self_disable" }
    }

    const name = patch.displayName ?? row.display_name
    const level = patch.level === undefined ? row.level : patch.level
    const fields: string[] = []

    if (name !== row.display_name) {
      fields.push("displayName")
    }

    if (level !== row.level) {
      fields.push("level")
    }

    // True = pause, false = resume, null = access unchanged.
    const access = patch.disabled === undefined || patch.disabled === (row.disabled_at !== null) ? null : patch.disabled
    const changed = access === null ? fields : [...fields, "access"]

    if (changed.length === 0) {
      return { kind: "ok", changed }
    }

    await tx.query(
      `UPDATE student
          SET display_name = $2, level = $3,
              disabled_at = CASE WHEN $4::boolean IS NULL THEN disabled_at
                                 WHEN $4 THEN COALESCE(disabled_at, now()) END,
              updated_at = now()
        WHERE id = $1`,
      [input.id, name, level, access],
    )

    if (fields.length > 0) {
      await insertAdminAudit(tx, actor, { action: "learner_profile_updated", resourceType: "student", resourceId: input.id, metadata: { fields } })
    }

    if (access !== null) {
      await insertAdminAudit(tx, actor, { action: access ? "learner_access_paused" : "learner_access_resumed", resourceType: "student", resourceId: input.id })
    }

    return { kind: "ok", changed }
  })
}
