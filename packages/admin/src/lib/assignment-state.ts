import type { AdminAssignmentState, AdminLearnerLevel } from "@pp/common"

export function stateChip(state: AdminAssignmentState): {
  tone: "good" | "bad" | ""
  label: string
} {
  if (state === "done") {
    return { tone: "good", label: "Done" }
  }

  return state === "overdue"
    ? { tone: "bad", label: "Overdue" }
    : { tone: "", label: "Not started" }
}

export const LEVELS: ReadonlyArray<{
  value: AdminLearnerLevel
  label: string
}> = [
  { value: "primary-step-1", label: "Step 1" },
  { value: "primary-step-2", label: "Step 2" },
]

export function levelLabel(level: AdminLearnerLevel | null): string {
  return LEVELS.find((l) => l.value === level)?.label ?? "No level"
}
