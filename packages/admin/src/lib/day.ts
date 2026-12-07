// "3 Dec 2026" from `YYYY-MM-DD` or a timestamp; shown as is when unreadable.
// Unlike format.ts#formatDay it reads the calendar day itself, so a due date
// never shifts by a day in another time zone.
export function formatCalendarDay(value: string): string {
  const day = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)

  if (!day) {
    return value
  }

  // Built from the parts: no time zone can move the day.
  const date = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]))

  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date)
}

// The browser's LOCAL calendar day, the "today" a person means.
export function localToday(now: Date = new Date()): string {
  const two = (n: number): string => String(n).padStart(2, "0")

  return `${String(now.getFullYear())}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}
