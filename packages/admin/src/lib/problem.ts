import type { DraftViolation } from "@pp/common"
import { ApiError } from "./api-client.js"

export interface ProblemInfo {
  type: string
  title: string
  status: number
  revision?: number
  violations?: DraftViolation[]
  issues?: Array<{ message: string }>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const objectsWith = (
  value: unknown,
  key: string,
): Array<Record<string, unknown>> | null => {
  if (!Array.isArray(value)) {
    return null
  }

  const items = value.filter(
    (item): item is Record<string, unknown> =>
      isRecord(item) && typeof item[key] === "string",
  )

  return items.length > 0 ? items : null
}

// A problem body is checked, not cast: anything else yields null.
export function readProblem(value: unknown): ProblemInfo | null {
  if (
    !isRecord(value) ||
    typeof value.type !== "string" ||
    typeof value.title !== "string" ||
    typeof value.status !== "number"
  ) {
    return null
  }

  const violations = objectsWith(value.violations, "detail")
  const issues = objectsWith(value.issues, "message")

  return {
    type: value.type,
    title: value.title,
    status: value.status,
    ...(typeof value.revision === "number" ? { revision: value.revision } : {}),
    ...(violations
      ? { violations: violations as unknown as DraftViolation[] }
      : {}),
    ...(issues
      ? { issues: issues as unknown as Array<{ message: string }> }
      : {}),
  }
}

export function problemOf(error: unknown): ProblemInfo | null {
  return error instanceof ApiError ? readProblem(error.problem) : null
}

export const isDraftChanged = (error: unknown): boolean =>
  problemOf(error)?.type === "draft_changed"

/** What the server said, one line per violation or issue, or its title, or a generic line. */
export function problemMessages(error: unknown): string[] {
  const problem = problemOf(error)

  if (problem?.violations?.length) {
    return problem.violations.map((v) => v.detail)
  }

  if (problem?.issues?.length) {
    return problem.issues.map((i) => i.message)
  }

  return [problem?.title ?? "Something went wrong. Try again."]
}

export const describeProblem = (error: unknown): string =>
  problemMessages(error).join(" ")
