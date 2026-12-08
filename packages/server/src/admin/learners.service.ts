import type { PgPool } from "@liam-workspace/node-postgres"
import { HttpStatus, Inject, Injectable } from "@nestjs/common"
import { adminLearnerPatchSchema, type AdminLearnerDetail, type Clock } from "@pp/common"
import { loadAdminLearner, updateAdminLearner, type AuditActor } from "@pp/db/admin"
import { ProblemException } from "../attempts/problem.exception.js"
import { CLOCK, JOB_POOL, REQUEST_POOL } from "../database/tokens.js"
import { calendarDay, isUuid, learnerNotFound } from "./params.js"

@Injectable()
export class AdminLearnersService {
  constructor(
    @Inject(JOB_POOL) private readonly pool: PgPool,
    @Inject(REQUEST_POOL) private readonly readPool: PgPool,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(id: string, actor: AuditActor): Promise<AdminLearnerDetail> {
    const row = isUuid(id) ? await loadAdminLearner(this.readPool, { id, today: calendarDay(this.clock) }) : null

    if (!row) {
      throw learnerNotFound()
    }

    // The subject claim is the learner's sign-in identity: it never leaves the server.
    const { subjectClaim, ...rest } = row

    return { ...rest, isSelf: subjectClaim === actor.subject }
  }

  async patch(id: string, body: unknown, actor: AuditActor): Promise<AdminLearnerDetail> {
    if (!isUuid(id)) {
      throw learnerNotFound()
    }

    const parsed = adminLearnerPatchSchema.safeParse(body)

    if (!parsed.success) {
      throw new ProblemException({
        type: "invalid_learner_patch",
        title: "The learner patch failed validation.",
        status: HttpStatus.BAD_REQUEST,
        issues: parsed.error.issues,
      })
    }

    const outcome = await updateAdminLearner(this.pool, { id, patch: parsed.data }, actor)

    if (outcome.kind === "not_found") {
      throw learnerNotFound()
    }

    if (outcome.kind === "self_disable") {
      throw new ProblemException({
        type: "cannot_disable_self",
        title: "You cannot pause your own profile.",
        status: HttpStatus.CONFLICT,
      })
    }

    return this.get(id, actor)
  }
}
