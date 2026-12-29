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

export type AdminLearnerLevel = "primary-step-1" | "primary-step-2"

export type AdminTestVisibility = "everyone" | "assigned"

/** Never "overdue": that depends on the viewer's calendar day (see `dueStatus`). */
export type AdminAssignmentState = "not_started" | "done"

export interface AdminLearnerSummary {
  id: string
  displayName: string
  email: string
  level: AdminLearnerLevel | null
  /** True while an admin has paused this learner's access. */
  disabled: boolean
  attemptCount: number
  lastAttemptAt: string | null
}

export interface AdminLearnerAssignment {
  testId: string
  testTitle: string
  dueDate: string | null
  state: AdminAssignmentState
  assignedAt: string
}

export interface AdminLearnerDetail extends AdminLearnerSummary {
  createdAt: string
  disabledAt: string | null
  /** True when the signed-in admin IS this learner: pausing is refused. */
  isSelf: boolean
  assignments: AdminLearnerAssignment[]
  /** The latest finished attempts (up to 20). */
  attempts: AdminResultSummary[]
}

export interface AdminAssignment {
  id: string
  learnerId: string
  learnerName: string
  learnerEmail: string
  learnerDisabled: boolean
  dueDate: string | null
  assignedBy: string
  assignedAt: string
  state: AdminAssignmentState
}

export interface AdminTestAccess {
  testId: string
  visibility: AdminTestVisibility
  assignments: AdminAssignment[]
}

/** No NUL (PostgreSQL text cannot hold it) and no lone surrogate. */
const cleanName = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => value.isWellFormed() && !value.includes("\0"), {
    message: "contains characters that cannot be stored",
  })

/** A real calendar day within a sane range; never a timestamp. */
const dueDate = z.iso
  .date()
  .refine((day) => day >= "2000-01-01" && day <= "2100-12-31", {
    message: "outside 2000-01-01 to 2100-12-31",
  })

export const adminLearnerPatchSchema = z
  .object({
    displayName: cleanName.optional(),
    level: z.enum(["primary-step-1", "primary-step-2"]).nullable().optional(),
    disabled: z.boolean().optional(),
  })
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, {
    message: "at least one field is required",
  })

export type AdminLearnerPatch = z.infer<typeof adminLearnerPatchSchema>

export const adminVisibilitySchema = z
  .object({ visibility: z.enum(["everyone", "assigned"]) })
  .strict()

/** PUT replaces the assignment: no `dueDate` means no due date. */
export const adminAssignmentSchema = z
  .object({ dueDate: dueDate.nullable().default(null) })
  .strict()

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
  | "quiz_visibility_changed"
  | "quiz_assigned"
  | "quiz_assignment_due_changed"
  | "quiz_unassigned"
  | "learner_profile_updated"
  | "learner_access_paused"
  | "learner_access_resumed"

/** Body of `POST /admin/api-tokens`. */
export const apiTokenCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    expiresInDays: z.number().int().min(1).max(365).default(90),
  })
  .strict()

export interface ApiTokenSummary {
  id: string
  name: string
  createdAt: string
  expiresAt: string
  lastUsedAt: string | null
  revokedAt: string | null
}

/** The only response that ever carries the token itself. */
export interface ApiTokenCreated extends ApiTokenSummary {
  token: string
}

export interface ApiTokenList {
  items: ApiTokenSummary[]
}
