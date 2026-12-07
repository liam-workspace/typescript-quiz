import { describe, expect, it } from "vitest"
import {
  SECTION_TYPES,
  choiceIssues,
  playbackProblems,
  questionBaseSchema,
  stimulusSchema,
  testDocumentSchema,
} from "../src/index.js"

function doc(question: Record<string, unknown>, type = "geometry") {
  return {
    title: "Shapes",
    slug: "shapes",
    durationSeconds: 60,
    sections: [
      {
        title: "Geometry",
        type,
        durationSeconds: 60,
        navigation: "free",
        allowAnswerChange: true,
        playback: null,
        groups: [
          {
            questions: [
              {
                questionKey: "g1",
                prompt: "What is the area of this rectangle?",
                type: "single_choice",
                points: 1,
                choices: [
                  { label: "40 cm²", isCorrect: true },
                  { label: "13 cm²", isCorrect: false },
                ],
                ...question,
              },
            ],
          },
        ],
      },
    ],
  }
}

describe("geometry in the interchange document", () => {
  it("lists geometry among the section types", () => {
    expect(SECTION_TYPES).toContain("geometry")
  })

  it("accepts a geometry section with a figure", () => {
    const parsed = testDocumentSchema.safeParse(
      doc({ figure: { kind: "rect", w: 8, h: 5 } }),
    )

    expect(parsed.success).toBe(true)
  })

  it("refuses a bad figure at the figure path", () => {
    const parsed = testDocumentSchema.safeParse(
      doc({ figure: { kind: "rect", w: 0, h: 5 } }),
    )

    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues.some((i) => i.path.includes("figure"))).toBe(true)
  })

  it("refuses a marked answer that disagrees with the figure", () => {
    const parsed = testDocumentSchema.safeParse(
      doc({
        figure: { kind: "rect", w: 9, h: 5 },
      }),
    )

    expect(parsed.success).toBe(false)
    expect(JSON.stringify(parsed.error?.issues)).toContain("It should be 45 cm²")
  })

  it("keeps the old choice rules", () => {
    const parsed = testDocumentSchema.safeParse(
      doc({
        type: "single_choice",
        choices: [
          { label: "a", isCorrect: true },
          { label: "b", isCorrect: true },
        ],
      }),
    )

    expect(parsed.success).toBe(false)
    expect(JSON.stringify(parsed.error?.issues)).toContain(
      "a single_choice question needs exactly one correct choice, found 2",
    )
  })
})

describe("shared pieces", () => {
  it("choiceIssues names each broken rule", () => {
    expect(choiceIssues({ type: "single_choice", choices: [{ isCorrect: false }] })).toEqual([
      "a single_choice question needs exactly one correct choice, found 0",
    ])
    expect(choiceIssues({ type: "multi_choice", choices: [{ isCorrect: false }] })).toEqual([
      "a multi_choice question needs a correct choice",
    ])
    expect(choiceIssues({ type: "multi_choice", choices: [{ isCorrect: true }] })).toEqual([])
  })

  it("playbackProblems lets a stimulus only tighten the section", () => {
    const section = { maxPlays: 2, allowPause: false, allowSeek: false }

    expect(playbackProblems(section, { maxPlays: 3 })).toEqual([
      "a stimulus may only tighten the section cap (3 > 2)",
    ])
    expect(playbackProblems(section, { allowPause: true, allowSeek: true })).toEqual([
      "a stimulus may only tighten allowPause",
      "a stimulus may only tighten allowSeek",
    ])
    expect(playbackProblems(section, { maxPlays: 1 })).toEqual([])
    expect(playbackProblems(null, { maxPlays: 9 })).toEqual([])
    expect(playbackProblems(section, undefined)).toEqual([])
  })

  it("exports the pieces later schemas extend", () => {
    expect(questionBaseSchema.shape.figure).toBeDefined()
    expect(stimulusSchema.shape.type).toBeDefined()
  })
})
