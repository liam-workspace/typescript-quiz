import type { PgPool } from "@liam-workspace/node-postgres"
import { HttpStatus, Inject, Injectable } from "@nestjs/common"
import { adminAssignmentSchema, adminVisibilitySchema, type AdminTestAccess, type Clock } from "@pp/common"
import { loadTestAccess, removeAssignment, setTestVisibility, upsertAssignment, type AssignOutcome, type AuditActor } from "@pp/db/admin"
import { ProblemException } from "../attempts/problem.exception.js"
import { CLOCK, JOB_POOL, REQUEST_POOL } from "../database/tokens.js"
import { calendarDay, isUuid, learnerNotFound, testNotFound } from "./params.js"

const FOREIGN_KEY_VIOLATION_SQLSTATE = "23503"

const invalid = (type: string, title: string, issues: unknown): ProblemException =>
  new ProblemException({ type, title, status: HttpStatus.BAD_REQUEST, issues })

/**
 * A quiz or learner deleted between the existence check and the insert
 * surfaces as a foreign-key violation. Name what vanished when the
 * constraint says so; otherwise answer 409 rather than 500.
 */
function vanishedParent(error: unknown): ProblemException | null {
  if (typeof error !== "object" || error === null || (error as { code?: unknown }).code !== FOREIGN_KEY_VIOLATION_SQLSTATE) {
    return null
  }

  const named = (error as { constraint?: unknown }).constraint
  const constraint = typeof named === "string" ? named : ""

  if (constraint === "test_assignment_test_id_fkey") {
    return testNotFound()
  }

  if (constraint === "test_assignment_student_id_fkey") {
    return learnerNotFound()
  }

  return new ProblemException({
    type: "assignment_conflict",
    title: "The quiz or learner changed while the assignment was saved. Try again.",
    status: HttpStatus.CONFLICT,
  })
}

@Injectable()
export class AdminAssignmentsService {
  constructor(
    @Inject(JOB_POOL) private readonly pool: PgPool,
    @Inject(REQUEST_POOL) private readonly readPool: PgPool,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async access(testId: string): Promise<AdminTestAccess> {
    const found = isUuid(testId) ? await loadTestAccess(this.readPool, { testId, today: calendarDay(this.clock) }) : null

    if (!found) {
      throw testNotFound()
    }

    return found
  }

  async setVisibility(testId: string, body: unknown, actor: AuditActor) {
    if (!isUuid(testId)) {
      throw testNotFound()
    }

    const parsed = adminVisibilitySchema.safeParse(body)

    if (!parsed.success) {
      throw invalid("invalid_visibility", "The visibility request failed validation.", parsed.error.issues)
    }

    const done = await setTestVisibility(this.pool, { testId, visibility: parsed.data.visibility }, actor)

    if (!done) {
      throw testNotFound()
    }

    return { testId: done.testId, visibility: done.visibility }
  }

  async assign(testId: string, studentId: string, body: unknown, actor: AuditActor) {
    if (!isUuid(testId)) {
      throw testNotFound()
    }

    if (!isUuid(studentId)) {
      throw learnerNotFound()
    }

    const parsed = adminAssignmentSchema.safeParse(body ?? {})

    if (!parsed.success) {
      throw invalid("invalid_assignment", "The assignment request failed validation.", parsed.error.issues)
    }

    const outcome: AssignOutcome = await upsertAssignment(this.pool, { testId, studentId, dueDate: parsed.data.dueDate }, actor).catch(
      (error: unknown) => {
        throw vanishedParent(error) ?? error
      },
    )

    if (outcome.kind === "test_not_found") {
      throw testNotFound()
    }

    if (outcome.kind === "learner_not_found") {
      throw learnerNotFound()
    }

    return { testId, studentId, dueDate: outcome.dueDate, created: outcome.created }
  }

  async unassign(testId: string, studentId: string, actor: AuditActor) {
    if (!isUuid(testId)) {
      throw testNotFound()
    }

    if (!isUuid(studentId) || !(await removeAssignment(this.pool, { testId, studentId }, actor))) {
      throw new ProblemException({
        type: "assignment_not_found",
        title: "That learner is not assigned to this quiz.",
        status: HttpStatus.NOT_FOUND,
      })
    }

    return { testId, studentId, removed: true as const }
  }
}
