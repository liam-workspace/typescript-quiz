import { withTransaction, type PgPool, type PgQueryable } from "@liam-workspace/node-postgres"
import type { AdminAssignment, AdminTestAccess, AdminTestVisibility } from "@pp/common"
import { insertAdminAudit, type AuditActor } from "./admin-audit.repository.js"

/** A family has a handful of learners; the cap only bounds a runaway table. */
const ASSIGNMENT_LIST_CAP = 500

interface AssignmentDbRow {
  id: string
  student_id: string
  display_name: string
  email: string
  disabled: boolean
  due_date: string | null
  assigned_by: string
  created_at: Date
  state: AdminAssignment["state"]
}

export async function loadTestAccess(
  db: PgQueryable,
  input: { testId: string; today: string },
): Promise<AdminTestAccess | null> {
  const test = await db.query<{ visibility: AdminTestVisibility }>(
    `SELECT visibility FROM test WHERE id = $1`,
    [input.testId],
  )

  if (test.rows.length === 0) {
    return null
  }

  // `done` beats `overdue`: a finished quiz is never late.
  const { rows } = await db.query<AssignmentDbRow>(
    `SELECT ta.id, ta.student_id, s.display_name, s.email,
            s.disabled_at IS NOT NULL AS disabled, ta.due_date::text AS due_date,
            ta.assigned_by, ta.created_at,
            CASE
              WHEN EXISTS (SELECT 1 FROM attempt a JOIN test_version v ON v.id = a.test_version_id
                            WHERE a.student_id = ta.student_id AND v.test_id = ta.test_id
                              AND a.status <> 'in_progress') THEN 'done'
              WHEN ta.due_date IS NOT NULL AND ta.due_date < $2::date THEN 'overdue'
              ELSE 'not_started'
            END AS state
       FROM test_assignment ta JOIN student s ON s.id = ta.student_id
      WHERE ta.test_id = $1
      ORDER BY s.display_name, s.id LIMIT ${ASSIGNMENT_LIST_CAP}`,
    [input.testId, input.today],
  )

  return {
    testId: input.testId,
    visibility: test.rows[0].visibility,
    assignments: rows.map((row) => ({
      id: row.id,
      learnerId: row.student_id,
      learnerName: row.display_name,
      learnerEmail: row.email,
      learnerDisabled: row.disabled,
      dueDate: row.due_date,
      assignedBy: row.assigned_by,
      assignedAt: row.created_at.toISOString(),
      state: row.state,
    })),
  }
}

export async function setTestVisibility(
  db: PgPool,
  input: { testId: string; visibility: AdminTestVisibility },
  actor: AuditActor,
): Promise<{ testId: string; visibility: AdminTestVisibility; changed: boolean } | null> {
  return withTransaction(db, async (tx) => {
    const { rows } = await tx.query<{ visibility: AdminTestVisibility }>(
      `SELECT visibility FROM test WHERE id = $1 FOR UPDATE`,
      [input.testId],
    )

    if (rows.length === 0) {
      return null
    }

    const from = rows[0].visibility
    const changed = from !== input.visibility

    if (changed) {
      await tx.query(`UPDATE test SET visibility = $2, updated_at = now() WHERE id = $1`, [input.testId, input.visibility])
      await insertAdminAudit(tx, actor, {
        action: "quiz_visibility_changed",
        resourceType: "test",
        resourceId: input.testId,
        metadata: { from, to: input.visibility },
      })
    }

    return { testId: input.testId, visibility: input.visibility, changed }
  })
}

export type AssignOutcome =
  | { kind: "test_not_found" }
  | { kind: "learner_not_found" }
  | { kind: "ok"; id: string; created: boolean; changed: boolean; dueDate: string | null }

export async function upsertAssignment(
  db: PgPool,
  input: { testId: string; studentId: string; dueDate: string | null },
  actor: AuditActor,
): Promise<AssignOutcome> {
  return withTransaction(db, async (tx): Promise<AssignOutcome> => {
    const found = await tx.query<{ test: boolean; learner: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM test WHERE id = $1) AS test,
              EXISTS (SELECT 1 FROM student WHERE id = $2) AS learner`,
      [input.testId, input.studentId],
    )

    if (!found.rows[0].test) {
      return { kind: "test_not_found" }
    }

    if (!found.rows[0].learner) {
      return { kind: "learner_not_found" }
    }

    const prior = await tx.query<{ id: string; due_date: string | null }>(
      `SELECT id, due_date::text AS due_date FROM test_assignment
        WHERE test_id = $1 AND student_id = $2 FOR UPDATE`,
      [input.testId, input.studentId],
    )
    const was = prior.rows.length > 0 ? prior.rows[0] : null

    if (was !== null && was.due_date === input.dueDate) {
      return { kind: "ok", id: was.id, created: false, changed: false, dueDate: was.due_date }
    }

    // ON CONFLICT covers two admins racing on a first assignment.
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO test_assignment (test_id, student_id, due_date, assigned_by)
       VALUES ($1, $2, $3::date, $4)
       ON CONFLICT (test_id, student_id)
       DO UPDATE SET due_date = EXCLUDED.due_date, updated_at = now()
       RETURNING id`,
      [input.testId, input.studentId, input.dueDate, actor.subject],
    )
    const ids = { testId: input.testId, studentId: input.studentId }

    await insertAdminAudit(tx, actor, {
      action: was === null ? "quiz_assigned" : "quiz_assignment_due_changed",
      resourceType: "test_assignment",
      resourceId: rows[0].id,
      metadata: was === null ? { ...ids, dueDate: input.dueDate } : { ...ids, from: was.due_date, to: input.dueDate },
    })

    return { kind: "ok", id: rows[0].id, created: was === null, changed: true, dueDate: input.dueDate }
  })
}

export async function removeAssignment(
  db: PgPool,
  input: { testId: string; studentId: string },
  actor: AuditActor,
): Promise<boolean> {
  return withTransaction(db, async (tx) => {
    const { rows } = await tx.query<{ id: string; due_date: string | null }>(
      `DELETE FROM test_assignment WHERE test_id = $1 AND student_id = $2
       RETURNING id, due_date::text AS due_date`,
      [input.testId, input.studentId],
    )

    if (rows.length === 0) {
      return false
    }

    await insertAdminAudit(tx, actor, {
      action: "quiz_unassigned",
      resourceType: "test_assignment",
      resourceId: rows[0].id,
      metadata: { ...input, dueDate: rows[0].due_date },
    })

    return true
  })
}
