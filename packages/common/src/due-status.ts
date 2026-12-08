export type DueStatus = "none" | "overdue" | "today" | "upcoming"

/**
 * Where a bare `YYYY-MM-DD` due date stands against the VIEWER's calendar day.
 * `today` is supplied by the caller (see `localCalendarDay`): the server never
 * decides this, because its UTC day is not the viewer's day.
 */
export function dueStatus(dueDate: string | null, today: string): DueStatus {
  if (dueDate === null) {
    return "none"
  }

  if (dueDate < today) {
    return "overdue"
  }

  return dueDate === today ? "today" : "upcoming"
}

/** The runtime's LOCAL calendar day as `YYYY-MM-DD` (not the UTC day). */
export function localCalendarDay(now: Date = new Date()): string {
  const two = (value: number): string => String(value).padStart(2, "0")

  return `${String(now.getFullYear())}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}
