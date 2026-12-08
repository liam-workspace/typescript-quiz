import type { ChipTone } from "../components/Chip.js"
import type { AdminTestSummary } from "./api-types.js"

export interface QuizChip {
  readonly tone: ChipTone | undefined
  readonly label: string
}

// `status` is that of the LATEST version, `currentVersionId` the version
// learners see. A published quiz with a newer draft has both.
export function quizChips(
  quiz: Pick<AdminTestSummary, "status" | "currentVersionId">,
): QuizChip[] {
  if (quiz.status === "archived") {
    return [{ tone: undefined, label: "Archived" }]
  }

  if (quiz.status === "published") {
    return [{ tone: "good", label: "Published" }]
  }

  return quiz.currentVersionId === null
    ? [
        { tone: "warn", label: "Never published" },
        { tone: "clay", label: "Draft" },
      ]
    : [
        { tone: "good", label: "Published" },
        { tone: "clay", label: "Draft changes" },
      ]
}
