/**
 * The admin-only surface. `importTestDocument` and `exportTestDocument` live
 * here rather than the default barrel because `exportTestDocument` emits the
 * answer key (test-import.repository.ts pushes `isCorrect` onto every
 * choice) -- the same disclosure risk `@pp/db/scoring` fences `loadForScoring`
 * against. `AdminGuard` protects the route; this file is what stops a future
 * student-facing route from importing the function directly and getting the
 * key for free. `importTestDocument` carries no disclosure risk on its own,
 * but shares the module and an admin-only lifecycle, so it is fenced
 * alongside its counterpart rather than split out.
 *
 * `publishDraftVersion` and `resolveVersionId` belong to the same admin-only
 * lifecycle (import, publish, export) and have no other caller, so they are
 * exposed only from here too, never from the default barrel.
 *
 * `recordMediaAsset` joins them for the same reason, not a disclosure one:
 * `POST /admin/media` is admin-only and has no other caller either.
 */
import {
  insertAdminAudit,
  type AuditActor,
} from "./repositories/admin-audit.repository.js"
import {
  loadTestAccess,
  removeAssignment,
  setTestVisibility,
  upsertAssignment,
  type AssignOutcome,
} from "./repositories/admin-access.repository.js"
import {
  loadAdminLearner,
  updateAdminLearner,
  type AdminLearnerRow,
  type UpdateLearnerOutcome,
} from "./repositories/admin-learner.repository.js"
import {
  exportTestDocument,
  importTestDocument,
  importApprovedMathCandidates,
  InvalidMathCandidateImportError,
  MathImportQuizExistsError,
  blocksCanBeShown,
} from "./repositories/test-import.repository.js"
import {
  DraftNotFoundError,
  publishDraftVersion,
  resolveVersionId,
  type PublishViolation,
} from "./repositories/publish.repository.js"
import {
  collectViolations,
  validateDraft,
} from "./repositories/draft-validation.repository.js"
import {
  MediaAssetVanishedError,
  recordMediaAsset,
  recordMediaAssetOrExisting,
  type MediaAssetRow,
  type MediaKind,
} from "./repositories/media.repository.js"
import {
  UPLOAD_TICKET_TTL_MS,
  UploadTicketError,
  completeUploadTicket,
  createUploadTicket,
  findTicketByToken,
  hashUploadToken,
  loadUploadTicket,
  ticketState,
  type TicketState,
  type UploadTicketRow,
} from "./repositories/media-upload-ticket.repository.js"
import {
  listAdminLearners,
  listAdminMedia,
  listAdminQuestions,
  listAdminResults,
  listAdminTests,
  loadAdminAttemptDetail,
  loadAdminMedia,
  loadAdminOverview,
  loadAdminResultRollups,
  loadAdminTestDetail,
} from "./repositories/admin-read.repository.js"
import {
  AmbiguousDraftTextError,
  DraftQuestionNotFoundError,
  InvalidDraftChoicesError,
  PublishedVersionMutationError,
  patchDraftQuestion,
} from "./repositories/admin-draft.repository.js"

import {
  CandidateReviewError,
  claimQueuedGenerationRequest,
  completeGenerationRequest,
  createGenerationRequest,
  createReplacementGenerationRequest,
  insertGenerationCandidate,
  isMathProblemTaken,
  listCandidatePage,
  listCandidates,
  listGenerationRequests,
  loadCandidateDetail,
  renewGenerationClaim,
  reviewCandidate,
  type CandidateDetail,
  type CandidateFilter,
  type CandidatePresentation,
  type CandidateStatus,
  type GenerationClaim,
  type CandidateSummary,
  type GenerationCandidateInput,
  type GenerationRequest,
  type GenerationRequestInput,
  type GenerationRequestListItem,
} from "./repositories/math-generation.repository.js"

export type {
  AdminLearnerRow,
  UpdateLearnerOutcome,
  AssignOutcome,
  AuditActor,
  PublishViolation,
  MediaAssetRow,
  MediaKind,
  TicketState,
  UploadTicketRow,
  CandidateDetail,
  CandidateFilter,
  CandidatePresentation,
  CandidateStatus,
  GenerationClaim,
  CandidateSummary,
  GenerationCandidateInput,
  GenerationRequest,
  GenerationRequestInput,
  GenerationRequestListItem,
}

export { loadAdminLearner, updateAdminLearner }

export {
  DraftChangedError,
  DraftExistsError,
  DraftNodeNotFoundError,
  DraftRuleError,
  DraftVersionNotFoundError,
  InvalidOrderError,
  MathQuestionLockedError,
  MediaNotFoundError,
  NoPublishedVersionError,
  OnlyVersionError,
  QuestionKeyTakenError,
  QuizNotFoundError,
  QuizPublishedError,
  SlugTakenError,
} from "./repositories/draft-errors.js"

export {
  loadTestAccess,
  removeAssignment,
  setTestVisibility,
  upsertAssignment,
  insertAdminAudit,
  CandidateReviewError,
  claimQueuedGenerationRequest,
  completeGenerationRequest,
  createGenerationRequest,
  createReplacementGenerationRequest,
  insertGenerationCandidate,
  isMathProblemTaken,
  listCandidatePage,
  listCandidates,
  listGenerationRequests,
  loadCandidateDetail,
  renewGenerationClaim,
  reviewCandidate,
  AmbiguousDraftTextError,
  DraftNotFoundError,
  DraftQuestionNotFoundError,
  InvalidDraftChoicesError,
  PublishedVersionMutationError,
  exportTestDocument,
  importTestDocument,
  importApprovedMathCandidates,
  InvalidMathCandidateImportError,
  MathImportQuizExistsError,
  blocksCanBeShown,
  publishDraftVersion,
  collectViolations,
  validateDraft,
  recordMediaAsset,
  recordMediaAssetOrExisting,
  MediaAssetVanishedError,
  UPLOAD_TICKET_TTL_MS,
  UploadTicketError,
  completeUploadTicket,
  createUploadTicket,
  findTicketByToken,
  hashUploadToken,
  loadUploadTicket,
  ticketState,
  resolveVersionId,
  listAdminLearners,
  listAdminMedia,
  listAdminQuestions,
  listAdminResults,
  listAdminTests,
  loadAdminAttemptDetail,
  loadAdminMedia,
  loadAdminOverview,
  loadAdminResultRollups,
  loadAdminTestDetail,
  patchDraftQuestion,
}

export {
  bumpDraft,
  lockDraft,
  type LockedDraft,
} from "./repositories/draft-lock.repository.js"

export { loadVersionDetail } from "./repositories/version-detail.repository.js"

export {
  addQuestion,
  removeQuestion,
} from "./repositories/draft-questions.repository.js"

export { reorderDraft } from "./repositories/draft-order.repository.js"

export {
  addGroup,
  addSection,
  commitChange,
  insertStimulus,
  patchDraftSettings,
  removeGroup,
  removeSection,
  renumber,
  updateGroup,
  updateSection,
} from "./repositories/draft-content.repository.js"

export {
  createQuiz,
  deleteDraft,
  deleteNeverPublishedQuiz,
  removeVersionRows,
  reviseQuiz,
  setQuizArchived,
} from "./repositories/quiz-lifecycle.repository.js"

export {
  API_TOKEN_PREFIX,
  authenticateApiToken,
  createApiToken,
  listApiTokens,
  revokeApiToken,
  type ApiTokenRow,
} from "./repositories/api-token.repository.js"
