import { problemOf } from "./problem.js"

const TEXT: Record<string, string> = {
  invalid_candidate_transition:
    "This question was already decided. Reload the list.",
  quiz_exists: "A quiz with this title already exists.",
  invalid_candidate_selection:
    "One of these questions changed or is already in a quiz. Reload the list.",
  math_candidate_not_found: "That question isn't here any more.",
}

/** Plain words for an admin; the server's title when there is no special text. */
export function describeMathError(error: unknown): string {
  const problem = problemOf(error)

  if (problem) {
    return TEXT[problem.type] ?? problem.title
  }

  return "Something went wrong. Try again."
}
