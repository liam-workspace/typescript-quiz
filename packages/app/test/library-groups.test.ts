import { describe, expect, it } from "vitest"
import type { TestCard } from "../src/lib/api-types.js"
import {
  assignedWaitingCount,
  comingDue,
  dueState,
  formatDueDay,
  groupLibrary,
  localToday,
} from "../src/lib/library-groups.js"

const card = (id: string, over: Partial<TestCard> = {}): TestCard => ({
  id,
  slug: id,
  title: id,
  level: "primary-step-1",
  durationSeconds: 600,
  sections: [],
  inProgressAttemptId: null,
  attemptCount: 0,
  bestAttempt: null,
  testVersionId: "v1",
  mediaBytes: 0,
  ...over,
})
const names = (list: readonly TestCard[]) => list.map((t) => t.id)

describe("groupLibrary", () => {
  it("puts a running quiz in Carry on, an unfinished assigned one in Assigned (earliest due first, undated last), the rest in More", () => {
    const tests = [
      card("plain"),
      card("late", { assigned: true, dueDate: "2026-12-10" }),
      card("running", {
        assigned: true,
        dueDate: "2026-12-01",
        inProgressAttemptId: "a1",
      }),
      card("undated", { assigned: true, dueDate: null }),
      card("soon", { assigned: true, dueDate: "2026-12-03" }),
      card("done", { assigned: true, dueDate: "2026-11-01", attemptCount: 2 }),
    ]
    const groups = groupLibrary(tests)

    expect(names(groups.carryOn)).toEqual(["running"])
    expect(names(groups.assigned)).toEqual(["soon", "late", "undated"])
    expect(names(groups.more)).toEqual(["plain", "done"])
  })

  it("never lists a quiz twice, and treats a card with no assigned/dueDate fields (stale cache) as plain", () => {
    const stale = card("stale")

    expect("assigned" in stale).toBe(false)
    expect(names(groupLibrary([stale]).more)).toEqual(["stale"])
    expect(
      assignedWaitingCount([
        stale,
        card("a", { assigned: true }),
        card("b", { assigned: true, attemptCount: 1 }),
      ]),
    ).toBe(1)
  })
})

describe("due dates", () => {
  const today = "2026-12-02"

  it("is overdue only before today, upcoming today or later, none once attempted or undated", () => {
    expect(dueState(card("a", { dueDate: "2026-12-01" }), today)).toBe(
      "overdue",
    )
    expect(dueState(card("a", { dueDate: "2026-12-02" }), today)).toBe(
      "upcoming",
    )
    expect(dueState(card("a", { dueDate: "2026-12-03" }), today)).toBe(
      "upcoming",
    )
    expect(
      dueState(card("a", { dueDate: "2026-12-01", attemptCount: 1 }), today),
    ).toBe("none")
    expect(dueState(card("a", { dueDate: null }), today)).toBe("none")
    expect(dueState(card("a"), today)).toBe("none")
  })

  it("comes due in date order and skips finished and undated quizzes", () => {
    const tests = [
      card("b", { dueDate: "2026-12-09" }),
      card("a", { dueDate: "2026-12-03" }),
      card("x"),
      card("d", { dueDate: "2026-12-01", attemptCount: 1 }),
    ]

    expect(names(comingDue(tests))).toEqual(["a", "b"])
  })

  it("uses the phone's local calendar day, not UTC", () => {
    // Pin a zone ahead of UTC so the answer differs from UTC whatever the host
    // TZ is: 23:30 on 2 Dec in Tokyo is 14:30 UTC on the same day, 00:05 on
    // 5 Jan in Tokyo is 15:05 UTC on 4 Jan.
    const previous = process.env.TZ

    process.env.TZ = "Asia/Tokyo"

    try {
      expect(localToday(new Date("2026-12-02T14:30:00Z"))).toBe("2026-12-02")
      expect(localToday(new Date("2026-12-02T15:30:00Z"))).toBe("2026-12-03")
      expect(localToday(new Date("2026-01-04T15:05:00Z"))).toBe("2026-01-05")
    } finally {
      if (previous === undefined) {
        delete process.env.TZ
      } else {
        process.env.TZ = previous
      }
    }
  })

  it("decides overdue on the phone's local day at UTC+7 and UTC-5", () => {
    const previous = process.env.TZ
    // 2026-12-07 18:30 UTC: the 8th at UTC+7, still the 7th at UTC-5.
    const instant = new Date("2026-12-07T18:30:00Z")
    const state = (due: string): string =>
      dueState(card("a", { dueDate: due }), localToday(instant))

    try {
      process.env.TZ = "Asia/Bangkok"
      expect(state("2026-12-07")).toBe("overdue")
      process.env.TZ = "America/Bogota"
      expect(state("2026-12-07")).toBe("upcoming")
      expect(state("2026-12-06")).toBe("overdue")
    } finally {
      if (previous === undefined) {
        delete process.env.TZ
      } else {
        process.env.TZ = previous
      }
    }
  })

  it("formats a day without shifting it, and returns unreadable input unchanged", () => {
    expect(formatDueDay("2026-12-03", "en")).toMatch(/3/)
    expect(formatDueDay("2026-12-03", "en")).toMatch(/Dec/)
    expect(formatDueDay("soon", "en")).toBe("soon")
  })
})
