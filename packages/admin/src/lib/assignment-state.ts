import {
  dueStatus,
  type AdminAssignmentState,
  type AdminLearnerLevel,
} from "@pp/common"
import { localToday } from "./day.js"

// Overdue / due today is the VIEWER's calendar day against the bare due date;
// the server only says whether the quiz is done.
export function stateChip(
  state: AdminAssignmentState,
  dueDate: string | null,
  today: string = localToday(),
): {
  tone: "good" | "bad" | "warn" | ""
  label: string
} {
  if (state === "done") {
    return { tone: "good", label: "Done" }
  }

  const due = dueStatus(dueDate, today)

  if (due === "overdue") {
    return { tone: "bad", label: "Overdue" }
  }

  return due === "today"
    ? { tone: "warn", label: "Due today" }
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
