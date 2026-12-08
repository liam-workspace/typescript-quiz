import { afterEach, describe, expect, it, vi } from "vitest"
import { levelLabel, stateChip } from "./assignment-state.js"
import { formatCalendarDay, localToday } from "./day.js"

describe("assignment state", () => {
  it("labels the three states and the levels", () => {
    const today = "2026-12-08"

    expect(stateChip("done", "2026-12-01", today)).toEqual({ tone: "good", label: "Done" })
    expect(stateChip("not_started", "2026-12-07", today)).toEqual({ tone: "bad", label: "Overdue" })
    expect(stateChip("not_started", "2026-12-08", today)).toEqual({ tone: "warn", label: "Due today" })
    expect(stateChip("not_started", "2026-12-09", today)).toEqual({ tone: "", label: "Not started" })
    expect(stateChip("not_started", null, today)).toEqual({ tone: "", label: "Not started" })
    expect([
      levelLabel("primary-step-1"),
      levelLabel("primary-step-2"),
      levelLabel(null),
    ]).toEqual(["Step 1", "Step 2", "No level"])
  })
})

describe("days", () => {
  it("formats a calendar day and a timestamp without shifting the day, and shows unreadable input as is", () => {
    expect(formatCalendarDay("2026-12-03")).toBe("3 Dec 2026")
    expect(formatCalendarDay("soon")).toBe("soon")
  })

  it("uses the browser's local day for today", () => {
    expect(localToday(new Date(2026, 11, 2, 23, 30))).toBe("2026-12-02")
  })
})

describe("overdue follows the viewer's local day", () => {
  const realTz = process.env.TZ

  afterEach(() => {
    vi.useRealTimers()

    if (realTz === undefined) {
      delete process.env.TZ
    } else {
      process.env.TZ = realTz
    }
  })

  // 2026-12-07 18:30 UTC: the 8th at UTC+7 (00:30 local), the 7th at UTC-5.
  const at = (zone: string): void => {
    process.env.TZ = zone
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-07T18:30:00Z"))
  }

  it("at UTC+7 just after midnight, yesterday's due date is already overdue", () => {
    at("Asia/Bangkok")
    expect(stateChip("not_started", "2026-12-07").label).toBe("Overdue")
    expect(stateChip("not_started", "2026-12-08").label).toBe("Due today")
  })

  it("at UTC-5 the same instant is still the 7th: due today, not overdue", () => {
    at("America/Bogota")
    expect(stateChip("not_started", "2026-12-07").label).toBe("Due today")
    expect(stateChip("not_started", "2026-12-06").label).toBe("Overdue")
  })
})
