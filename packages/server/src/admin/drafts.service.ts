import { randomUUID } from "node:crypto"
import type { PgPool } from "@liam-workspace/node-postgres"
import { Inject, Injectable } from "@nestjs/common"
import {
  addGroupSchema,
  addQuestionSchema,
  addSectionSchema,
  createQuizSchema,
  patchDraftSchema,
  reorderSchema,
  revisionQuerySchema,
  slugify,
  updateGroupSchema,
  updateSectionSchema,
  type ValidationResult,
  type VersionDetail,
} from "@pp/common"
import {
  addGroup,
  addQuestion,
  addSection,
  createQuiz,
  deleteDraft,
  deleteNeverPublishedQuiz,
  loadVersionDetail,
  patchDraftSettings,
  removeGroup,
  removeQuestion,
  removeSection,
  reorderDraft,
  reviseQuiz,
  setQuizArchived,
  updateGroup,
  updateSection,
  validateDraft,
  type AuditActor,
} from "@pp/db/admin"
import { JOB_POOL, REQUEST_POOL } from "../database/tokens.js"
import { mapErrors, notFound, parseBody, requireUuid } from "./draft-problems.js"

const TEST_MISSING = () => notFound("test_not_found", "No such test exists.")
const DRAFT_MISSING = () => notFound("draft_not_found", "No such draft exists.")

function draftId(versionId: string): void {
  requireUuid(versionId, DRAFT_MISSING())
}

function nodeId(id: string, type: string, title: string): void {
  requireUuid(id, notFound(type, title))
}

function revisionOf(query: unknown): number {
  return parseBody(revisionQuerySchema, query, "invalid_revision", "Send the draft revision you read as ?revision=.").revision
}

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

    return mapErrors(() => deleteDraft(this.pool, { testId, revision: revisionOf(query), actor }))
  }

  deleteQuiz(testId: string, actor: AuditActor) {
    requireUuid(testId, TEST_MISSING())

    return mapErrors(() => deleteNeverPublishedQuiz(this.pool, { testId, actor }))
  }

  setArchived(testId: string, archived: boolean, actor: AuditActor) {
    requireUuid(testId, TEST_MISSING())

    return mapErrors(() => setQuizArchived(this.pool, { testId, archived, actor }))
  }

  patchSettings(versionId: string, body: unknown, actor: AuditActor) {
    draftId(versionId)

    const { revision, ...changes } = parseBody(patchDraftSchema, body, "invalid_draft", "The draft settings failed validation.")

    return mapErrors(() => patchDraftSettings(this.pool, { versionId, revision, ...changes, actor }))
  }

  addSection(versionId: string, body: unknown, actor: AuditActor) {
    draftId(versionId)

    const { revision, ...section } = parseBody(addSectionSchema, body, "invalid_draft_section", "The section failed validation.")

    return mapErrors(() => addSection(this.pool, { versionId, revision, section, actor }))
  }

  updateSection(versionId: string, sectionId: string, body: unknown, actor: AuditActor) {
    draftId(versionId)
    nodeId(sectionId, "section_not_found", "No such section exists in this draft.")

    const { revision, ...changes } = parseBody(updateSectionSchema, body, "invalid_draft_section", "The section failed validation.")

    return mapErrors(() => updateSection(this.pool, { versionId, sectionId, revision, changes, actor }))
  }

  removeSection(versionId: string, sectionId: string, query: unknown, actor: AuditActor) {
    draftId(versionId)
    nodeId(sectionId, "section_not_found", "No such section exists in this draft.")

    return mapErrors(() => removeSection(this.pool, { versionId, sectionId, revision: revisionOf(query), actor }))
  }

  addGroup(versionId: string, body: unknown, actor: AuditActor) {
    draftId(versionId)

    const input = parseBody(addGroupSchema, body, "invalid_draft_group", "The question group failed validation.")

    return mapErrors(() => addGroup(this.pool, { versionId, ...input, actor }))
  }

  updateGroup(versionId: string, groupId: string, body: unknown, actor: AuditActor) {
    draftId(versionId)
    nodeId(groupId, "group_not_found", "No such question group exists in this draft.")

    const input = parseBody(updateGroupSchema, body, "invalid_draft_group", "The question group failed validation.")

    return mapErrors(() => updateGroup(this.pool, { versionId, groupId, ...input, actor }))
  }

  removeGroup(versionId: string, groupId: string, query: unknown, actor: AuditActor) {
    draftId(versionId)
    nodeId(groupId, "group_not_found", "No such question group exists in this draft.")

    return mapErrors(() => removeGroup(this.pool, { versionId, groupId, revision: revisionOf(query), actor }))
  }

  addQuestion(versionId: string, body: unknown, actor: AuditActor) {
    draftId(versionId)

    const { revision, groupId, ...question } = parseBody(addQuestionSchema, body, "invalid_draft_question", "The question failed validation.")

    return mapErrors(() => addQuestion(this.pool, { versionId, revision, groupId, question, actor }))
  }

  removeQuestion(versionId: string, questionId: string, query: unknown, actor: AuditActor) {
    draftId(versionId)
    nodeId(questionId, "draft_question_not_found", "No such draft question exists in this version.")

    return mapErrors(() => removeQuestion(this.pool, { versionId, questionId, revision: revisionOf(query), actor }))
  }

  reorder(versionId: string, body: unknown, actor: AuditActor) {
    draftId(versionId)

    const { revision, ...order } = parseBody(reorderSchema, body, "invalid_order", "The new order failed validation.")

    return mapErrors(() => reorderDraft(this.pool, { versionId, revision, order, actor }))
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
