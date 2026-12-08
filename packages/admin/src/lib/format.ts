export function plural(count: number, one: string, many = `${one}s`): string {
  return `${String(count)} ${count === 1 ? one : many}`
}

// Whole percent of `max`, 0 when there is nothing to score against.
export function percent(score: number, max: number): number {
  if (!Number.isFinite(score) || !Number.isFinite(max) || max <= 0) {
    return 0
  }

  return Math.min(100, Math.max(0, Math.round((score / max) * 100)))
}

// "Tue 1 Dec" (a comma after the weekday in some browsers), as the prototype shows days. A value that is not a date reads
// as "Unknown date" instead of "Invalid Date".
export function formatDay(value: string, timeZone?: string): string {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return "Unknown date"
  }

  return date.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone,
  })
}

export function greetingFor(hour: number): string {
  if (hour < 12) {
    return "Good morning"
  }

  return hour < 18 ? "Good afternoon" : "Good evening"
}

export function shortId(id: string): string {
  return id.slice(0, 8)
}

export function initialOf(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?"
}
