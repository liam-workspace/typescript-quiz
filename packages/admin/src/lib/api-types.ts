import type {
  AdminAttemptDetail,
  AdminLearnerPage,
  AdminLearnerSummary,
  AdminOverview,
  AdminPagination,
  AdminQuestion,
  AdminQuestionPage,
  AdminResultPage,
  AdminResultRollups,
  AdminResultSummary,
  AdminTestDetail,
  AdminTestFilter,
  AdminTestPage,
  AdminTestSummary,
  DraftQuestionPatch,
} from "@pp/common"

// Use the server's shared admin contracts, including authoritative answer data.
export type {
  AdminAttemptDetail,
  AdminLearnerPage,
  AdminLearnerSummary,
  AdminOverview,
  AdminQuestion,
  AdminQuestionPage,
  AdminResultPage,
  AdminResultRollups,
  AdminResultSummary,
  AdminTestDetail,
  AdminTestPage,
  AdminTestSummary,
  DraftQuestionPatch,
}

export type AdminPageQuery = Partial<AdminPagination>

export type AdminTestQuery = AdminPageQuery & AdminTestFilter

export type AdminQuestionQuery = AdminPageQuery &
  Pick<AdminTestFilter, "search"> & { testId?: string }

export type AdminResultQuery = AdminPageQuery & {
  testId?: string
  learnerId?: string
}

export interface AdminResultRollupQuery {
  testId?: string
  limit?: number
}

export type AdminLearnerQuery = AdminPageQuery & Pick<AdminTestFilter, "search">
