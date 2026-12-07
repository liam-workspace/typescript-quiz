import { z } from "zod"

export const adminPaginationSchema = z
  .object({
    limit: z.number().int().min(1).max(100),
    cursor: z.string().min(1).nullable(),
  })
  .strict()

export type AdminPagination = z.infer<typeof adminPaginationSchema>

export const adminTestFilterSchema = z
  .object({
    status: z.enum(["draft", "published", "archived"]).optional(),
    search: z.string().trim().max(200).optional(),
  })
  .strict()

export type AdminTestFilter = z.infer<typeof adminTestFilterSchema>

export interface AdminOverview {
  tests: { total: number; drafts: number; published: number }
  attempts: { total: number; inProgress: number; completed: number }
  learners: { total: number }
}

export interface AdminTestSummary {
  id: string
  title: string
  status: "draft" | "published" | "archived"
  currentVersionId: string | null
  updatedAt: string
  // Added in phase 2: always sent by the server, optional here so older
  // fixtures and clients still type-check.
  slug?: string
  level?: "primary-step-1" | "primary-step-2" | null
  archived?: boolean
  publishedVersion?: number | null
  draftVersionId?: string | null
  draftVersion?: number | null
  draftRevision?: number | null
  questionCount?: number
  durationSeconds?: number
}

export interface AdminTestPage {
  items: AdminTestSummary[]
  nextCursor: string | null
}

export interface AdminVersionRow {
  versionId: string
  version: number
  publishedAt: string | null
  revision: number
  attemptCount: number
}

export interface AdminTestDetail extends AdminTestSummary {
  versionId: string
  description: string | null
  durationSeconds: number
  sections: Array<{ id: string; title: string; questionCount: number }>
  revision?: number
  versions?: AdminVersionRow[]
}

export interface AdminQuestion {
  id: string
  prompt: string
  choices: Array<{ id: string; label: string; isCorrect: boolean }>
  /** Returned by the draft patch: the draft's revision after the change. */
  revision?: number
  /** The search list also says where the question lives. */
  testId?: string
  testTitle?: string
  versionId?: string
  /** True when the quiz's latest version is a draft. */
  draft?: boolean
  sectionTitle?: string
  sectionType?: string
}

export interface AdminQuestionPage {
  items: AdminQuestion[]
  nextCursor: string | null
}

export interface AdminResultSummary {
  attemptId: string
  testId: string
  testTitle: string
  learnerId: string
  score: number
  maxScore: number
  completedAt: string
}

export interface AdminResultRollup {
  id: string
  label: string
  attemptCount: number
  score: number
  maxScore: number
  answeredCount: number
  correctCount: number
}

/** Completed-attempt totals, with each dimension bounded independently. */
export interface AdminResultRollups {
  tests: AdminResultRollup[]
  versions: AdminResultRollup[]
  sections: AdminResultRollup[]
  questions: AdminResultRollup[]
}

export interface AdminResultPage {
  items: AdminResultSummary[]
  nextCursor: string | null
}

export interface AdminAttemptDetail extends AdminResultSummary {
  learnerName: string
  answers: Array<{
    questionId: string
    response: unknown
    score: number
    maxScore: number
  }>
}

export interface AdminLearnerSummary {
  id: string
  displayName: string
  email: string
  attemptCount: number
  lastAttemptAt: string | null
}

export interface AdminLearnerPage {
  items: AdminLearnerSummary[]
  nextCursor: string | null
}

export type AdminAuditAction =
  | "test.created"
  | "test.updated"
  | "test.published"
  | "question.updated"
  | "math_candidate.reviewed"
  | "math_candidate.imported"
  | "test_created"
  | "test_deleted"
  | "test_archived"
  | "test_unarchived"
  | "draft_revised"
  | "draft_deleted"
  | "draft_updated"
  | "draft_reordered"
  | "section_added"
  | "section_updated"
  | "section_removed"
  | "group_added"
  | "group_updated"
  | "group_removed"
  | "question_added"
  | "question_removed"
  | "media_upload_ticket_created"
  | "media_upload_ticket_completed"
  | "attempt_detail_viewed"
  | "draft_question_updated"
