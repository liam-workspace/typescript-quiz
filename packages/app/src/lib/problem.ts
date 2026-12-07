import type { FinalizedAttempt } from "./api-types.js"

export interface Problem {
  type: string
  title: string
  status: number
  detail?: string
  // Present only on `410 attempt_expired` (openapi.yaml `AttemptExpiredProblem`).
  attempt?: FinalizedAttempt
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function readAttempt(value: unknown): FinalizedAttempt | null {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    value.status !== "expired" ||
    typeof value.submittedAt !== "string" ||
    typeof value.resultUrl !== "string"
  ) {
    return null
  }

  return {
    id: value.id,
    status: "expired",
    submittedAt: value.submittedAt,
    resultUrl: value.resultUrl,
  }
}

/**
 * Strict reading: the problem document our API sends, or null for anything
 * else (a proxy's HTML page, an empty 502, JSON of another shape). The HTTP
 * status always wins over any `status` the body claims, so retry
 * classification cannot be steered by the body.
 */
export function parseProblem(body: unknown, status: number): Problem | null {
  if (
    !isRecord(body) ||
    typeof body.type !== "string" ||
    typeof body.title !== "string"
  ) {
    return null
  }

  const attempt = readAttempt(body.attempt)

  return {
    type: body.type,
    title: body.title,
    status,
    ...(typeof body.detail === "string" ? { detail: body.detail } : {}),
    ...(attempt ? { attempt } : {}),
  }
}

/** The problem for a response that carried none of ours. */
export function unreadableProblem(status: number): Problem {
  return { type: "about:blank", title: `HTTP ${String(status)}`, status }
}

/** A problem body is checked, never cast; see parseProblem. */
export function readProblem(body: unknown, status: number): Problem {
  return parseProblem(body, status) ?? unreadableProblem(status)
}
