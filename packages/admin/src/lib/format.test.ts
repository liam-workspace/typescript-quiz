import { describe, expect, it } from "vitest"
import {
  formatDay,
  greetingFor,
  initialOf,
  percent,
  plural,
  shortId,
} from "./format.js"

describe("format", () => {
  it("pluralises", () => {
    expect(plural(1, "quiz", "quizzes")).toBe("1 quiz")
    expect(plural(0, "quiz", "quizzes")).toBe("0 quizzes")
    expect(plural(2, "attempt")).toBe("2 attempts")
  })

  it.each([
    [3, 4, 75],
    [0, 4, 0],
    [4, 4, 100],
    [1, 3, 33],
    [5, 0, 0],
    [0, 0, 0],
    [-1, 4, 0],
    [9, 4, 100],
    [Number.NaN, 4, 0],
  ])("percent(%s, %s) is %s", (score, max, expected) => {
    expect(percent(score, max)).toBe(expected)
  })

  it("formats a day and survives a bad value", () => {
    // Browsers and Node disagree on the comma, so accept both.
    expect(formatDay("2026-12-01T09:30:00.000Z", "UTC")).toMatch(
      /^Tue,? 1 Dec$/u,
    )
    expect(formatDay("not a date")).toBe("Unknown date")
    expect(formatDay("")).toBe("Unknown date")
  })

  it("greets by the hour", () => {
    expect([0, 11, 12, 17, 18, 23].map(greetingFor)).toEqual([
      "Good morning",
      "Good morning",
      "Good afternoon",
      "Good afternoon",
      "Good evening",
      "Good evening",
    ])
  })

  it("shortens ids and initials", () => {
    expect(shortId("3f1c2a9e-0000-4000-8000-000000000000")).toBe("3f1c2a9e")
    expect(initialOf("  mia tran")).toBe("M")
    expect(initialOf("")).toBe("?")
  })
})
