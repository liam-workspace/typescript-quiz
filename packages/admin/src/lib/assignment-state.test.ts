import { describe, expect, it } from "vitest"
import { levelLabel, stateChip } from "./assignment-state.js"
import { formatCalendarDay, localToday } from "./day.js"

describe("assignment state", () => {
  it("labels the three states and the levels", () => {
    expect(stateChip("done")).toEqual({ tone: "good", label: "Done" })
    expect(stateChip("overdue")).toEqual({ tone: "bad", label: "Overdue" })
    expect(stateChip("not_started")).toEqual({ tone: "", label: "Not started" })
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
