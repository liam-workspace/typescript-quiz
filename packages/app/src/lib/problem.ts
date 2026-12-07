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
 * A problem body is checked, never cast: whatever the response held (a
 * proxy's HTML page, an empty 502, JSON of another shape) yields a problem
 * that carries the HTTP status. The HTTP status wins over any `status` the
 * body claims, so retry classification cannot be steered by the body.
 */
export function readProblem(body: unknown, status: number): Problem {
  if (
    !isRecord(body) ||
    typeof body.type !== "string" ||
    typeof body.title !== "string"
  ) {
    return { type: "about:blank", title: `HTTP ${String(status)}`, status }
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
