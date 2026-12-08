import { apiFetch } from "./api-client.js"
import type {
  MathCandidateDetail,
  MathCandidatePage,
  MathCandidateStatus,
  MathImportInput,
  MathRequestInput,
  MathRequestPage,
  MathReviewDecision,
} from "./math-types.js"

export type * from "./math-types.js"

const base = "/admin/math"

function withQuery(
  path: string,
  params: Record<string, string | number | undefined>,
) {
  const query = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      query.set(key, String(value))
    }
  }

  return query.size > 0 ? `${path}?${query}` : path
}

const candidatePath = (id: string) =>
  `${base}/candidates/${encodeURIComponent(id)}`

export function listMathGenerationRequests(
  cursor?: string,
  signal?: AbortSignal,
) {
  return apiFetch<MathRequestPage>(
    withQuery(`${base}/generation-requests`, { limit: 25, cursor }),
    { signal },
  )
}

export function createMathGenerationRequest(input: MathRequestInput) {
  return apiFetch<{
    requestId: string
    status: "queued"
    candidatesUrl: string
  }>(`${base}/generation-requests`, {
    method: "POST",
    body: JSON.stringify({
      templateCode: input.templateCode,
      count: input.count,
      curriculumBrief: {
        level: input.level,
        objectiveTags: input.objectiveTags,
        language: "en",
        difficulty: "introductory",
        solutionPolicy: input.solutionPolicy,
      },
    }),
  })
}

export function listMathCandidatePage(
  filter: {
    status?: MathCandidateStatus
    requestId?: string
    unimported?: boolean
  },
  page: { cursor?: string; limit?: number } = {},
  signal?: AbortSignal,
) {
  return apiFetch<MathCandidatePage>(
    withQuery(`${base}/candidates`, {
      status: filter.status,
      requestId: filter.requestId,
      unimported: filter.unimported ? "true" : undefined,
      limit: page.limit,
      cursor: page.cursor,
    }),
    { cache: "no-store", signal },
  )
}

export function getMathCandidate(id: string, signal?: AbortSignal) {
  return apiFetch<MathCandidateDetail>(candidatePath(id), {
    cache: "no-store",
    signal,
  })
}

export function reviewMathCandidate(
  id: string,
  decision: MathReviewDecision,
  reason?: string,
) {
  return apiFetch<MathCandidateDetail>(`${candidatePath(id)}/review`, {
    method: "PATCH",
    body: JSON.stringify({ decision, reason }),
  })
}

export function importMathCandidates(input: MathImportInput) {
  return apiFetch<{ testId: string; versionId: string; version: number }>(
    `${base}/imports`,
    { method: "POST", body: JSON.stringify(input) },
  )
}
