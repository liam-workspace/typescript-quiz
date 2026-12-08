import { type DbConfig, loadDbConfig } from "./config.js"
import { createJobPool, createRequestPool, JOB_POOL_MAX } from "./pool.js"
import {
  enterSection,
  enterSectionInTransaction,
  finishSection,
  finishSectionInTransaction,
  finalizeAttempt,
  finalizeExpiredAttempt,
  loadOwnedAttempt,
  loadRunningOwnedAttempt,
  setPosition,
  setPositionInTransaction,
  startOrResumeAttempt,
  submitAttempt,
  TestNotFoundError,
  type AttemptRow,
  type AttemptScoreRow,
  type FinalizedAttemptRow,
  type FinishSectionOutcome,
  type SectionEntryRow,
  type StartResult,
  type SubmitOutcome,
} from "./repositories/attempt.repository.js"
import {
  listAttemptHistory,
  loadAttemptResult,
  type AttemptHistoryRow,
  type AttemptResultOutcome,
  type ListAttemptHistoryResult,
} from "./repositories/attempt-result.repository.js"
import { AttemptNotInProgressError } from "./repositories/attempt-not-in-progress.error.js"
import { SectionExpiredError } from "./repositories/section-expired.error.js"
import {
  InvalidCursorError,
  listPublishedTests,
  loadSectionBrief,
  loadTestBrief,
  type ListPublishedTestsResult,
  type SectionBriefRow,
  type StudentSummary,
  type TestBriefRow,
  type TestCardRow,
} from "./repositories/catalog.repository.js"
import {
  loadOfflineBundle,
  type OfflineBundleRow,
  type OfflineBundleSectionRow,
  type OfflineMediaRow,
} from "./repositories/offline-bundle.repository.js"
import {
  advanceJournalCursor,
  createOfflineAttempt,
  createOfflineAttemptInTransaction,
  getJournalCursor,
  loadJournalContext,
  type CreateOfflineAttemptInput,
  type CreateOfflineAttemptOutcome,
  type JournalContextRows,
} from "./repositories/offline-journal.repository.js"
import {
  insertFailedWrite,
  type FailedWriteRow,
} from "./repositories/failed-write.repository.js"
import {
  claimPlay,
  isFilenameCapped,
  type PlayClaimResult,
} from "./repositories/media-play.repository.js"
import {
  applyResponse,
  loadResponse,
  writeResponse,
  type ResponseWriteInput,
  type WriteOutcome,
} from "./repositories/response.repository.js"
import {
  loadQuestionSectionInfo,
  type QuestionSectionInfo,
} from "./repositories/section-lookup.repository.js"
import {
  loadRunnerEnvelope,
  type RunnerEnvelopeRow,
} from "./repositories/runner.repository.js"
import { loadForRunner } from "./repositories/test-version.repository.js"
import {
  findStudentBySubject,
  isStudentDisabled,
  upsertStudentBySubject,
  type StudentRow,
} from "./repositories/student.repository.js"
import {
  claimReminderSend,
  deleteReminderSubscription,
  deleteReminderSubscriptionByEndpoint,
  findReminderSubscription,
  listReminderCandidates,
  releaseReminderClaim,
  upsertReminderSubscription,
  type ReminderCandidateRow,
  type ReminderClaim,
  type ReminderLocale,
  type ReminderSubscriptionInput,
  type ReminderSubscriptionRow,
} from "./repositories/reminder.repository.js"

export { migrateToLatest } from "./migrate.js"

export type { DbConfig }

export type { StudentRow }

export type {
  ReminderCandidateRow,
  ReminderClaim,
  ReminderLocale,
  ReminderSubscriptionInput,
  ReminderSubscriptionRow,
}

export type {
  ListPublishedTestsResult,
  SectionBriefRow,
  StudentSummary,
  TestBriefRow,
  TestCardRow,
}

export type {
  AttemptRow,
  AttemptScoreRow,
  FinalizedAttemptRow,
  FinishSectionOutcome,
  SectionEntryRow,
  StartResult,
  SubmitOutcome,
}

export type {
  AttemptHistoryRow,
  AttemptResultOutcome,
  ListAttemptHistoryResult,
}

export type { RunnerEnvelopeRow }

export type { PlayClaimResult }

export type { FailedWriteRow }

export type { OfflineBundleRow, OfflineBundleSectionRow, OfflineMediaRow }

export type {
  CreateOfflineAttemptInput,
  CreateOfflineAttemptOutcome,
  JournalContextRows,
}

export type { ResponseWriteInput, WriteOutcome }

export type { QuestionSectionInfo }

export {
  loadDbConfig,
  createJobPool,
  JOB_POOL_MAX,
  createRequestPool,
  loadForRunner,
  loadRunnerEnvelope,
  upsertStudentBySubject,
  findStudentBySubject,
  isStudentDisabled,
  upsertReminderSubscription,
  findReminderSubscription,
  deleteReminderSubscription,
  listReminderCandidates,
  claimReminderSend,
  releaseReminderClaim,
  deleteReminderSubscriptionByEndpoint,
  listPublishedTests,
  loadTestBrief,
  loadOfflineBundle,
  createOfflineAttempt,
  createOfflineAttemptInTransaction,
  getJournalCursor,
  advanceJournalCursor,
  loadJournalContext,
  loadSectionBrief,
  InvalidCursorError,
  loadOwnedAttempt,
  listAttemptHistory,
  loadAttemptResult,
  finalizeAttempt,
  finalizeExpiredAttempt,
  loadRunningOwnedAttempt,
  AttemptNotInProgressError,
  SectionExpiredError,
  setPosition,
  setPositionInTransaction,
  startOrResumeAttempt,
  submitAttempt,
  enterSection,
  enterSectionInTransaction,
  finishSection,
  finishSectionInTransaction,
  TestNotFoundError,
  claimPlay,
  isFilenameCapped,
  insertFailedWrite,
  loadResponse,
  writeResponse,
  applyResponse,
  loadQuestionSectionInfo,
}

export {
  formatOffenders,
  isSafeStoredSvg,
  scanStoredSvg,
  withReadOnlyTransaction,
  type Offender,
  type ScanCount,
  type ScanResult,
} from "./svg-scan.js"
