import { describe, expect, it } from "vitest"
import { quizChips } from "./quiz-status.js"

const labels = (
  status: "draft" | "published" | "archived",
  currentVersionId: string | null,
) => quizChips({ status, currentVersionId }).map((chip) => chip.label)

describe("quizChips", () => {
  it("reads a never published draft", () => {
    expect(labels("draft", null)).toEqual(["Never published", "Draft"])
  })

  it("keeps the published pointer visible next to a newer draft", () => {
    expect(labels("draft", "v1")).toEqual(["Published", "Draft changes"])
  })

  it("reads a published quiz, whatever its pointer", () => {
    expect(labels("published", "v1")).toEqual(["Published"])
    expect(labels("published", null)).toEqual(["Published"])
  })

  it("reads an archived quiz", () => {
    expect(labels("archived", "v1")).toEqual(["Archived"])
  })
})
