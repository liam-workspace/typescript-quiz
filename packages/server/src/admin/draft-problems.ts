import { HttpStatus } from "@nestjs/common"
import {
  AmbiguousDraftTextError,
  DraftChangedError,
  DraftExistsError,
  DraftNodeNotFoundError,
  DraftQuestionNotFoundError,
  DraftRuleError,
  DraftVersionNotFoundError,
  InvalidDraftChoicesError,
  InvalidOrderError,
  MediaAssetVanishedError,
  MathQuestionLockedError,
  MediaNotFoundError,
  NoPublishedVersionError,
  OnlyVersionError,
  PublishedVersionMutationError,
  QuestionKeyTakenError,
  QuizNotFoundError,
  QuizPublishedError,
  SlugTakenError,
  UploadTicketError,
} from "@pp/db/admin"
import type { ZodType } from "zod"
import { ProblemException } from "../attempts/problem.exception.js"

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu

const problem = (status: number, type: string, title: string, extra: Record<string, unknown> = {}) =>
  new ProblemException({ type, title, status, ...extra })

export const notFound = (type: string, title: string): ProblemException => problem(HttpStatus.NOT_FOUND, type, title)

export function requireUuid(id: string, missing: ProblemException): void {
  if (!UUID_PATTERN.test(id)) {
    throw missing
  }
}

export function parseBody<T>(schema: ZodType<T>, body: unknown, type: string, title: string): T {
  const parsed = schema.safeParse(body)

  if (!parsed.success) {
    throw problem(HttpStatus.BAD_REQUEST, type, title, { issues: parsed.error.issues })
  }

  return parsed.data
}

const TICKET_PROBLEMS = {
  not_found: [HttpStatus.NOT_FOUND, "upload_ticket_not_found", "No such upload ticket."],
  used: [HttpStatus.CONFLICT, "upload_ticket_used", "This upload ticket was already used."],
  expired: [HttpStatus.GONE, "upload_ticket_expired", "This upload ticket has expired."],
  not_yours: [HttpStatus.FORBIDDEN, "upload_ticket_not_yours", "This upload ticket belongs to another admin."],
  mime_mismatch: [HttpStatus.UNSUPPORTED_MEDIA_TYPE, "mime_kind_mismatch", "The file type does not match the ticket."],
} as const

type ErrorClass = abstract new (...args: never[]) => Error

const SIMPLE_PROBLEMS: ReadonlyArray<readonly [ErrorClass, number, string, string]> = [
  [PublishedVersionMutationError, HttpStatus.CONFLICT, "published_version_immutable", "Published versions cannot be edited."],
  [DraftVersionNotFoundError, HttpStatus.NOT_FOUND, "draft_not_found", "No such draft exists."],
  [DraftQuestionNotFoundError, HttpStatus.NOT_FOUND, "draft_question_not_found", "No such draft question exists in this version."],
  [QuizNotFoundError, HttpStatus.NOT_FOUND, "test_not_found", "No such test exists."],
  [MathQuestionLockedError, HttpStatus.CONFLICT, "math_question_locked", "This question has a verified solution and cannot be edited. Move it, or remove it and add a new one."],
  [InvalidOrderError, HttpStatus.BAD_REQUEST, "invalid_order", "The new order does not name each item exactly once."],
  [QuestionKeyTakenError, HttpStatus.CONFLICT, "question_key_taken", "Another question in this draft already has this key."],
  [SlugTakenError, HttpStatus.CONFLICT, "slug_taken", "A quiz with this slug already exists."],
  [DraftExistsError, HttpStatus.CONFLICT, "draft_exists", "This quiz already has a draft. Edit or delete it first."],
  [NoPublishedVersionError, HttpStatus.CONFLICT, "no_published_version", "This quiz was never published, so there is nothing to revise."],
  [OnlyVersionError, HttpStatus.CONFLICT, "only_version", "This draft is the quiz's only version. Delete the quiz instead."],
  [QuizPublishedError, HttpStatus.CONFLICT, "quiz_published", "A published quiz keeps its results. Archive it instead."],
  [MediaNotFoundError, HttpStatus.BAD_REQUEST, "media_not_found", "No media file has this filename."],
  [InvalidDraftChoicesError, HttpStatus.BAD_REQUEST, "invalid_draft_choices", "Each choice id must belong to this question and appear once."],
  [MediaAssetVanishedError, HttpStatus.SERVICE_UNAVAILABLE, "media_busy", "The media file changed while it was being recorded. Try again."],
  [AmbiguousDraftTextError, HttpStatus.CONFLICT, "ambiguous_draft_text", "Flat editing cannot safely modify rich content with multiple text blocks."],
]

const LOCK_NOT_AVAILABLE = "55P03"
const QUERY_CANCELED = "57014"

const POOL_ACQUIRE_TIMEOUT = "timeout exceeded when trying to connect"

/**
 * A statement, lock or pool-acquire wait that ran out of time: the work did not
 * happen and may be retried. pg's pool-acquire timeout carries no SQLSTATE, only this message.
 */
function isWaitTimeout(error: unknown): boolean {
  if (error instanceof Error && error.message === POOL_ACQUIRE_TIMEOUT) {
    return true
  }

  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined

  return code === LOCK_NOT_AVAILABLE || code === QUERY_CANCELED
}

/** The one place a database error becomes an API problem. Null: not one of ours. */
export function toProblem(error: unknown): ProblemException | null {
  if (error instanceof DraftChangedError) {
    return problem(HttpStatus.CONFLICT, "draft_changed", "The draft changed since you read it.", { revision: error.revision })
  }

  if (error instanceof DraftRuleError) {
    return problem(HttpStatus.UNPROCESSABLE_ENTITY, "validation_failed", "The change was refused; the draft is unchanged.", { violations: error.violations })
  }

  if (error instanceof UploadTicketError) {
    const [status, type, title] = TICKET_PROBLEMS[error.code]

    return problem(status, type, title)
  }

  if (error instanceof DraftNodeNotFoundError) {
    return notFound(`${error.kind}_not_found`, `No such ${error.kind} exists in this draft.`)
  }

  if (isWaitTimeout(error)) {
    return problem(HttpStatus.SERVICE_UNAVAILABLE, "busy_try_again", "The server was busy with this resource. Try again.")
  }

  const hit = SIMPLE_PROBLEMS.find(([type]) => error instanceof type)

  return hit ? problem(hit[1], hit[2], hit[3]) : null
}

export async function mapErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    throw toProblem(error) ?? error
  }
}
