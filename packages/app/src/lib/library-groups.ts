import type { TestCard } from "./api-types.js"

export interface LibraryGroups {
  readonly carryOn: TestCard[]
  readonly assigned: TestCard[]
  readonly more: TestCard[]
}

export type DueState = "none" | "upcoming" | "overdue"

const dueOf = (test: TestCard): string | null => test.dueDate ?? null
const unfinished = (test: TestCard): boolean => test.attemptCount === 0

/** Earliest due date first; a quiz with no date after those that have one. */
function byDue(a: TestCard, b: TestCard): number {
  const x = dueOf(a)
  const y = dueOf(b)

  if (x === y) {
    return a.title.localeCompare(b.title)
  }

  if (x === null) {
    return 1
  }

  return y === null ? -1 : x.localeCompare(y)
}

const isAssignedToDo = (test: TestCard): boolean =>
  test.assigned === true &&
  test.inProgressAttemptId === null &&
  unfinished(test)

export function groupLibrary(tests: readonly TestCard[]): LibraryGroups {
  const carryOn = tests.filter((test) => test.inProgressAttemptId !== null)
  const assigned = tests.filter(isAssignedToDo).sort(byDue)
  const placed = new Set<TestCard>([...carryOn, ...assigned])

  return { carryOn, assigned, more: tests.filter((test) => !placed.has(test)) }
}

export const assignedWaitingCount = (tests: readonly TestCard[]): number =>
  tests.filter(isAssignedToDo).length

/** Quizzes with a due date and no finished attempt, soonest first. */
export function comingDue(tests: readonly TestCard[]): TestCard[] {
  return tests
    .filter((test) => dueOf(test) !== null && unfinished(test))
    .sort(byDue)
}

/** A finished or undated quiz has no due state; the date never blocks anything. */
export function dueState(test: TestCard, today: string): DueState {
  const day = dueOf(test)

  if (day === null || !unfinished(test)) {
    return "none"
  }

  return day < today ? "overdue" : "upcoming"
}

/** The phone's LOCAL calendar day: a learner at 23:30 is not "tomorrow" in UTC. */
export function localToday(now: Date = new Date()): string {
  const two = (value: number): string => String(value).padStart(2, "0")

  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

/** "3 Dec": built from the day's parts so no time zone can shift it. */
export function formatDueDay(day: string, locale: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)

  if (!match) {
    return day
  }

  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
  )

  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
  }).format(date)
}
