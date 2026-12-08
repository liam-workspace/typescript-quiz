import { slugify } from "@pp/common"
import { describe, expect, it } from "vitest"
import {
  candidateChip,
  defaultQuizTitle,
  hasPending,
  parseTags,
  questionCount,
  requestOutcome,
  validateImportForm,
  validateRequestForm,
} from "./math-patterns.js"
import type { MathGenerationRequest } from "./math-types.js"

const valid = {
  templateCode: "rectangle-area-v1",
  count: "5",
  level: "primary-step-1",
  tags: "area, shapes",
  solutionPolicy: "after_test",
}
const request = (
  over: Partial<MathGenerationRequest>,
): MathGenerationRequest => ({
  id: "r1",
  templateId: null,
  parameters: {},
  provider: "local",
  model: "template-v1",
  promptTemplateVersion: "1",
  seed: "s",
  createdAt: "2026-12-02T08:00:00Z",
  status: "completed",
  candidateCount: 3,
  validCount: 3,
  inReviewCount: 3,
  ...over,
})

describe("validateRequestForm", () => {
  it("builds the request from a valid form, normalising the goals", () => {
    expect(validateRequestForm(valid)).toEqual({
      ok: true,
      input: {
        templateCode: "rectangle-area-v1",
        count: 5,
        level: "primary-step-1",
        objectiveTags: ["area", "shapes"],
        solutionPolicy: "after_test",
      },
    })
    expect(
      validateRequestForm({
        ...valid,
        tags: " Shapes:Triangles ,  Right Angles ",
        solutionPolicy: "hidden",
      }),
    ).toMatchObject({
      ok: true,
      input: {
        objectiveTags: ["shapes:triangles", "right-angles"],
        solutionPolicy: "hidden",
      },
    })
  })

  it.each(["", "0", "21", "2.5", "abc", "-1"])(
    "refuses a count of %j with the prototype wording",
    (count) => {
      expect(validateRequestForm({ ...valid, count })).toEqual({
        ok: false,
        errors: { count: "Choose a number from 1 to 20." },
      })
    },
  )

  it.each([
    ["", "Add at least one learning goal."],
    [" , ,", "Add at least one learning goal."],
    ["a b!", "Use letters, numbers, colons and dashes, separated by commas."],
    [
      "x".repeat(81),
      "Use letters, numbers, colons and dashes, separated by commas.",
    ],
    ["a,b,c,d,e,f,g,h,i,j,k", "Use at most 10 learning goals."],
  ])("refuses the goals %j", (tags, tagsError) => {
    expect(validateRequestForm({ ...valid, tags })).toEqual({
      ok: false,
      errors: { tags: tagsError },
    })
  })

  it("refuses an unknown pattern or level", () => {
    expect(
      validateRequestForm({ ...valid, templateCode: "circle-area-v1" }),
    ).toMatchObject({
      ok: false,
      errors: { form: "Choose a pattern and a level." },
    })
    expect(
      validateRequestForm({ ...valid, level: "primary-step-9" }),
    ).toMatchObject({ ok: false })
  })

  it("parses goals one by one", () => {
    expect(parseTags("a,, b ")).toEqual(["a", "b"])
  })
})

describe("validateImportForm", () => {
  const ok = {
    candidateIds: ["c1", "c2"],
    title: "Shape Practice",
    minutes: "10",
    level: "primary-step-1",
  }

  it("turns the form into the import body", () => {
    expect(validateImportForm(ok)).toEqual({
      ok: true,
      input: {
        candidateIds: ["c1", "c2"],
        title: "Shape Practice",
        slug: "shape-practice",
        durationSeconds: 600,
        level: "primary-step-1",
      },
    })
  })

  it.each([
    [{ candidateIds: [] }, "Choose at least one question."],
    [{ title: "   " }, "Enter a quiz title."],
    [{ title: "!!!" }, "Use letters or numbers in the title."],
    [{ title: "x".repeat(121) }, "Keep the title under 120 characters."],
    [{ minutes: "0" }, "The time limit must be at least 1 minute."],
    [{ minutes: "" }, "The time limit must be at least 1 minute."],
    [{ minutes: "1.5" }, "The time limit must be at least 1 minute."],
    [{ minutes: "601" }, "The time limit can be at most 600 minutes."],
  ])("refuses %j", (over, error) => {
    expect(validateImportForm({ ...ok, ...over })).toEqual({ ok: false, error })
  })

  it("derives the slug with the shared rule, accents stripped as in common and MCP", () => {
    const slugOf = (title: string) => {
      const result = validateImportForm({ ...ok, title })

      return result.ok ? result.input.slug : result.error
    }

    expect(slugOf("  Shape   Practice! ")).toBe("shape-practice")
    expect(slugOf("Hình học")).toBe("hinh-hoc")
    expect(slugOf("Hình học")).toBe(slugify("Hình học"))
    expect(slugOf("Ünïcode & 3 more")).toBe("unicode-3-more")
    expect(slugOf("x".repeat(100))).toHaveLength(80)
  })

  it("suggests a title from what was picked", () => {
    expect(
      defaultQuizTitle([
        { figure: { kind: "rect", w: 1, h: 2 } },
        { figure: { kind: "triangle", a: 1, b: 2 } },
      ]),
    ).toBe("Shape Practice")
    expect(
      defaultQuizTitle([
        { figure: null },
        { figure: { kind: "rect", w: 1, h: 2 } },
      ]),
    ).toBe("Math Practice")
    expect(defaultQuizTitle([])).toBe("Math Practice")
  })
})

describe("request and candidate labels", () => {
  it("reads a request as generating, ready or failed", () => {
    expect(
      requestOutcome(
        request({ status: "queued", candidateCount: 0, validCount: 0 }),
      ),
    ).toBe("generating")
    expect(requestOutcome(request({ status: "processing" }))).toBe("generating")
    expect(requestOutcome(request({}))).toBe("ready")
    expect(requestOutcome(request({ validCount: 0 }))).toBe("failed")
    expect(requestOutcome(request({ candidateCount: 0, validCount: 0 }))).toBe(
      "failed",
    )
  })

  it("polls only while something is pending", () => {
    expect(hasPending([request({}), request({ status: "queued" })])).toBe(true)
    expect(hasPending([request({}), request({ validCount: 0 })])).toBe(false)
    expect(hasPending([])).toBe(false)
  })

  it.each([
    [{ status: "in_review", testVersionId: null }, ["warn", "To review"]],
    [{ status: "approved", testVersionId: null }, ["good", "Approved"]],
    [{ status: "approved", testVersionId: "v1" }, ["teal", "In a quiz"]],
    [{ status: "rejected", testVersionId: null }, ["bad", "Rejected"]],
    [
      { status: "regeneration_requested", testVersionId: null },
      ["", "Asked again"],
    ],
    [{ status: "draft", testVersionId: null }, ["", "Draft"]],
  ] as const)("labels %j", (candidate, chip) => {
    expect(candidateChip(candidate)).toEqual(chip)
  })

  it("counts questions", () => {
    expect([questionCount(1), questionCount(5)]).toEqual([
      "1 question",
      "5 questions",
    ])
  })
})
