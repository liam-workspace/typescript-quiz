import { apiFetch } from "./api-client.js"
import type {
  AdminAttemptDetail,
  AdminLearnerPage,
  AdminLearnerQuery,
  AdminLearnerSummary,
  AdminOverview,
  AdminPageQuery,
  AdminQuestion,
  AdminQuestionPage,
  AdminQuestionQuery,
  AdminResultPage,
  AdminResultQuery,
  AdminResultRollupQuery,
  AdminResultRollups,
  AdminTestDetail,
  AdminTestPage,
  AdminTestQuery,
  DraftQuestionPatch,
} from "./api-types.js"

function listPath(path: string, query: AdminPageQuery): string {
  const params = new URLSearchParams()

  for (const [key, value] of Object.entries<string | number | null | undefined>(
    query,
  )) {
    if (value !== undefined && value !== null) {
      params.set(key, String(value))
    }
  }

  const search = params.toString()

  return search ? `${path}?${search}` : path
}

export function getAdminOverview(): Promise<AdminOverview> {
  return apiFetch<AdminOverview>("/admin/overview")
}

export function listAdminTests(
  query: AdminTestQuery = {},
): Promise<AdminTestPage> {
  return apiFetch<AdminTestPage>(listPath("/admin/tests", query))
}

export function getAdminTest(testId: string): Promise<AdminTestDetail> {
  return apiFetch<AdminTestDetail>(`/admin/tests/${encodeURIComponent(testId)}`)
}

export function listAdminQuestions(
  query: AdminQuestionQuery = {},
): Promise<AdminQuestionPage> {
  return apiFetch<AdminQuestionPage>(listPath("/admin/questions", query))
}

export function patchDraftQuestion(
  versionId: string,
  questionId: string,
  patch: DraftQuestionPatch,
): Promise<AdminQuestion> {
  return apiFetch<AdminQuestion>(
    `/admin/drafts/${encodeURIComponent(versionId)}/questions/${encodeURIComponent(questionId)}`,
    { method: "PATCH", body: JSON.stringify(patch) },
  )
}

export function listAdminResults(
  query: AdminResultQuery = {},
): Promise<AdminResultPage> {
  return apiFetch<AdminResultPage>(listPath("/admin/results", query))
}

export function getAdminResultRollups(
  query: AdminResultRollupQuery = {},
): Promise<AdminResultRollups> {
  return apiFetch<AdminResultRollups>(listPath("/admin/results/rollups", query))
}

export function getAdminAttempt(
  attemptId: string,
): Promise<AdminAttemptDetail> {
  return apiFetch<AdminAttemptDetail>(
    `/admin/results/attempts/${encodeURIComponent(attemptId)}`,
    { cache: "no-store" },
  )
}

export function listAdminLearners(
  query: AdminLearnerQuery = {},
): Promise<AdminLearnerPage> {
  return apiFetch<AdminLearnerPage>(listPath("/admin/learners", query))
}

interface CursorPage<T> {
  readonly items: T[]
  readonly nextCursor: string | null
}

export interface Walked<T> {
  readonly items: T[]
  // False when the walk stopped at its page limit with more still to read.
  readonly complete: boolean
}

// Cursors depend on the page before them, so the pages are read in sequence.
// The page limit keeps one screen from reading an unbounded table.
async function walkPages<T>(
  readPage: (cursor: string | null) => Promise<CursorPage<T>>,
  maxPages: number,
): Promise<Walked<T>> {
  const items: T[] = []
  let cursor: string | null = null

  for (let read = 0; read < maxPages; read += 1) {
    // eslint-disable-next-line no-await-in-loop
    const page: CursorPage<T> = await readPage(cursor)

    items.push(...page.items)
    cursor = page.nextCursor

    if (cursor === null) {
      return { items, complete: true }
    }
  }

  return { items, complete: false }
}

export const LEARNER_PAGE_LIMIT = 100

export const QUESTION_PAGE_LIMIT = 20

export function listAllAdminLearners(
  maxPages: number,
): Promise<Walked<AdminLearnerSummary>> {
  return walkPages(
    (cursor) => listAdminLearners({ limit: LEARNER_PAGE_LIMIT, cursor }),
    maxPages,
  )
}

// There is no `GET /admin/learners/:id` yet (plan 4 adds it), so look for the
// learner page by page and stop at the first hit.
export async function findAdminLearner(
  learnerId: string,
  maxPages = 10,
  cursor: string | null = null,
): Promise<AdminLearnerSummary | null> {
  const page = await listAdminLearners({ limit: LEARNER_PAGE_LIMIT, cursor })
  const hit = page.items.find((item) => item.id === learnerId)

  if (hit) {
    return hit
  }

  if (page.nextCursor === null || maxPages <= 1) {
    return null
  }

  return findAdminLearner(learnerId, maxPages - 1, page.nextCursor)
}

export function listAllAdminQuestions(
  testId: string,
  maxPages = 50,
): Promise<Walked<AdminQuestion>> {
  return walkPages(
    (cursor) =>
      listAdminQuestions({
        limit: QUESTION_PAGE_LIMIT,
        testId,
        ...(cursor ? { cursor } : {}),
      }),
    maxPages,
  )
}
