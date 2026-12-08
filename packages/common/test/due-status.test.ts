import { afterEach, describe, expect, it } from "vitest"
import { dueStatus, localCalendarDay } from "../src/due-status.js"

const realTz = process.env.TZ

afterEach(() => {
  if (realTz === undefined) {
    delete process.env.TZ
  } else {
    process.env.TZ = realTz
  }
})

describe("dueStatus", () => {
  it("compares the bare due date with the caller's today", () => {
    expect(dueStatus(null, "2026-12-08")).toBe("none")
    expect(dueStatus("2026-12-07", "2026-12-08")).toBe("overdue")
    expect(dueStatus("2026-12-08", "2026-12-08")).toBe("today")
    expect(dueStatus("2026-12-09", "2026-12-08")).toBe("upcoming")
  })
})

describe("localCalendarDay", () => {
  // 2026-12-07 18:30 UTC: already the 8th at UTC+7, still the 7th at UTC-5.
  const instant = new Date("2026-12-07T18:30:00Z")

  it("is the viewer's day at UTC+7 just after local midnight", () => {
    process.env.TZ = "Asia/Bangkok"
    expect(localCalendarDay(instant)).toBe("2026-12-08")
    expect(dueStatus("2026-12-07", localCalendarDay(instant))).toBe("overdue")
    expect(dueStatus("2026-12-08", localCalendarDay(instant))).toBe("today")
  })

  it("is the viewer's day at UTC-5", () => {
    process.env.TZ = "America/Bogota"
    expect(localCalendarDay(instant)).toBe("2026-12-07")
    expect(dueStatus("2026-12-07", localCalendarDay(instant))).toBe("today")
    expect(dueStatus("2026-12-06", localCalendarDay(instant))).toBe("overdue")
  })
})
