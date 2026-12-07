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

export function problemOf(error: unknown): ProblemInfo | null {
  if (!(error instanceof ApiError)) {
    return null
  }

  return (error.problem as unknown as ProblemInfo | undefined) ?? null
}

export const isDraftChanged = (error: unknown): boolean => problemOf(error)?.type === "draft_changed"

export function describeProblem(error: unknown): string {
  const problem = problemOf(error)

  if (problem?.violations?.length) {
    return problem.violations.map((v) => v.detail).join(" ")
  }

  if (problem?.issues?.length) {
    return problem.issues.map((i) => i.message).join(" ")
  }

  return problem?.title ?? "Something went wrong. Try again."
}
