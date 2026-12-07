import { randomUUID } from "node:crypto"
import type { PgPool } from "@liam-workspace/node-postgres"
import { Inject, Injectable } from "@nestjs/common"
import {
  createQuizSchema,
  revisionQuerySchema,
  slugify,
  type ValidationResult,
  type VersionDetail,
} from "@pp/common"
import {
  createQuiz,
  deleteDraft,
  deleteNeverPublishedQuiz,
  loadVersionDetail,
  reviseQuiz,
  setQuizArchived,
  validateDraft,
  type AuditActor,
} from "@pp/db/admin"
import { JOB_POOL, REQUEST_POOL } from "../database/tokens.js"
import { mapErrors, notFound, parseBody, requireUuid } from "./draft-problems.js"

const TEST_MISSING = () => notFound("test_not_found", "No such test exists.")
const DRAFT_MISSING = () => notFound("draft_not_found", "No such draft exists.")

@Injectable()
export class DraftsService {
  constructor(
    @Inject(JOB_POOL) readonly pool: PgPool,
    @Inject(REQUEST_POOL) private readonly readPool: PgPool,
  ) {}

  createQuiz(body: unknown, actor: AuditActor) {
    const input = parseBody(createQuizSchema, body, "invalid_quiz", "The new quiz failed validation.")
    const slug = input.slug ?? (slugify(input.title) || `quiz-${randomUUID().slice(0, 8)}`)

    return mapErrors(() => createQuiz(this.pool, { title: input.title, slug, level: input.level ?? null, actor }))
  }

  reviseQuiz(testId: string, actor: AuditActor) {
    requireUuid(testId, TEST_MISSING())

    return mapErrors(() => reviseQuiz(this.pool, { testId, actor }))
  }

  deleteDraft(testId: string, query: unknown, actor: AuditActor) {
    requireUuid(testId, TEST_MISSING())

    const { revision } = parseBody(revisionQuerySchema, query, "invalid_revision", "Send the draft revision you read as ?revision=.")

    return mapErrors(() => deleteDraft(this.pool, { testId, revision, actor }))
  }

  deleteQuiz(testId: string, actor: AuditActor) {
    requireUuid(testId, TEST_MISSING())

    return mapErrors(() => deleteNeverPublishedQuiz(this.pool, { testId, actor }))
  }

  setArchived(testId: string, archived: boolean, actor: AuditActor) {
    requireUuid(testId, TEST_MISSING())

    return mapErrors(() => setQuizArchived(this.pool, { testId, archived, actor }))
  }

  async version(versionId: string): Promise<VersionDetail> {
    requireUuid(versionId, notFound("version_not_found", "No such version exists."))

    const detail = await loadVersionDetail(this.readPool, versionId)

    if (!detail) {
      throw notFound("version_not_found", "No such version exists.")
    }

    return detail
  }

  async validation(versionId: string): Promise<ValidationResult> {
    requireUuid(versionId, DRAFT_MISSING())

    const result = await validateDraft(this.readPool, versionId)

    if (!result) {
      throw DRAFT_MISSING()
    }

    return { ...result, valid: result.violations.length === 0 }
  }
}
