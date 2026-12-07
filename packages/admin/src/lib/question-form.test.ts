import { describe, expect, it } from "vitest"
import { questionOf } from "../test/fixtures.js"
import {
  checkQuestionForm, defaultFigure, emptyQuestionForm, figureFromForm, figureToForm,
  formFromQuestion, toAddBody, toPatchBody, type QuestionForm,
} from "./question-form.js"

const valid = (): QuestionForm => ({
  prompt: "What is $\\frac{1}{4} + \\frac{2}{4}$ ?", type: "single_choice", points: "1", tags: "fractions, add", figure: null,
  choices: [{ text: "$\\frac{3}{4}$", isCorrect: true, imageSvg: null }, { text: "$\\frac{3}{8}$", isCorrect: false, imageSvg: null }],
})

describe("figure fields", () => {
  it("starts each kind from the prototype's sample and converts both ways", () => {
    expect(figureFromForm(defaultFigure("rect"))).toEqual({ kind: "rect", w: 8, h: 5 })
    expect(figureFromForm(defaultFigure("triangle"))).toEqual({ kind: "triangle", a: 50, b: 60 })
    expect(figureFromForm(defaultFigure("circle"))).toEqual({ kind: "circle", r: 6 })
    expect(figureFromForm(defaultFigure("angle"))).toEqual({ kind: "angle", deg: 40 })
    expect(figureToForm({ kind: "angle", deg: "?" })).toEqual({ kind: "angle", deg: "?" })
    expect(figureFromForm({ kind: "angle", deg: "?" })).toEqual({ kind: "angle", deg: "?" })
    expect(figureToForm(null)).toBeNull()
  })

  it.each([
    { kind: "rect", w: "", h: "5" }, { kind: "rect", w: "abc", h: "5" }, { kind: "rect", w: "0", h: "5" },
    { kind: "triangle", a: "100", b: "80" }, { kind: "angle", deg: "180" }, { kind: "angle", deg: "" }, { kind: "circle", r: "-2" },
  ] as const)("%j is not a figure", (form) => {
    expect(figureFromForm(form)).toBeNull()
  })

  it("accepts decimals and spaces", () => {
    expect(figureFromForm({ kind: "rect", w: " 2.5 ", h: "4" })).toEqual({ kind: "rect", w: 2.5, h: 4 })
  })

  it("does not read blanks or whitespace as zero", () => {
    expect(figureFromForm({ kind: "angle", deg: "  " })).toBeNull()
    expect(figureFromForm({ kind: "angle", deg: " ? " })).toEqual({ kind: "angle", deg: "?" })
  })
})

describe("checkQuestionForm", () => {
  it("passes a valid question", () => {
    expect(checkQuestionForm(valid())).toEqual([])
  })

  it("uses the prototype's wording", () => {
    const f = valid()

    expect(checkQuestionForm({ ...f, prompt: "  " }).map((p) => p.message)).toContain("Enter the question.")
    expect(checkQuestionForm({ ...f, points: "0" }).map((p) => p.message)).toContain("Points must be 1 or more.")
    expect(checkQuestionForm({ ...f, choices: [f.choices[0]] }).map((p) => p.message)).toContain("Add at least 2 choices.")
    expect(checkQuestionForm({ ...f, choices: [f.choices[0], { ...f.choices[1], text: " " }] }).map((p) => p.message)).toContain("Every choice needs text.")
    expect(checkQuestionForm({ ...f, choices: f.choices.map((c) => ({ ...c, isCorrect: false })) }).map((p) => p.message)).toContain("Mark exactly one correct answer.")
    expect(checkQuestionForm({ ...f, choices: f.choices.map((c) => ({ ...c, isCorrect: true })) }).map((p) => p.message)).toContain("Mark exactly one correct answer.")
    expect(checkQuestionForm({ ...f, points: "1.5" }).map((p) => p.message)).toContain("Points must be 1 or more.")
    expect(checkQuestionForm({ ...f, type: "multi_choice", choices: f.choices.map((c) => ({ ...c, isCorrect: false })) }).map((p) => p.message)).toContain("Mark at least one correct answer.")
  })

  it("refuses a formula that cannot be read, in the prompt or in a choice", () => {
    const f = valid()

    expect(checkQuestionForm({ ...f, prompt: "Costs 5$" })).toEqual([{ field: "prompt", message: "A formula is missing its closing $ sign." }])
    expect(checkQuestionForm({ ...f, choices: [{ ...f.choices[0], text: "$$" }, f.choices[1]] })[0]).toMatchObject({ field: "choices.0", message: "A formula between $ signs is empty." })
  })

  it("checks the figure sizes and that the marked answer fits the figure", () => {
    const f = { ...valid(), prompt: "What is the area of this rectangle?", choices: [{ text: "13 cm²", isCorrect: true, imageSvg: null }, { text: "40 cm²", isCorrect: false, imageSvg: null }] }

    expect(checkQuestionForm({ ...f, figure: { kind: "rect", w: "0", h: "5" } })).toEqual([{ field: "figure", message: "Check the figure sizes. Angles in a triangle must add up to less than 180." }])
    expect(checkQuestionForm({ ...f, figure: { kind: "rect", w: "8", h: "5" } })).toEqual([
      { field: "figure", message: "The marked answer does not match the figure. It should be 40 cm²." },
    ])
    expect(checkQuestionForm({ ...f, figure: { kind: "rect", w: "13", h: "1" } })).toEqual([])

    const math = { ...f, prompt: "What is the $\\text{area}$ of this rectangle?", choices: [{ text: "$40$ cm²", isCorrect: true, imageSvg: null }, { text: "13 cm²", isCorrect: false, imageSvg: null }] }

    expect(checkQuestionForm({ ...math, figure: { kind: "rect", w: "8", h: "5" } })).toEqual([])
  })
})

describe("payloads", () => {
  it("add: plain text goes as text, a formula also as blocks, tags split, figure parsed", () => {
    const body = toAddBody({ ...valid(), figure: null }, "g1", 4)

    expect(body).toMatchObject({ revision: 4, groupId: "g1", type: "single_choice", points: 1, tags: ["fractions", "add"] })
    expect(body.prompt).toBe("What is \\frac{1}{4} + \\frac{2}{4} ?")
    expect(body.promptBlocks).toEqual([{ kind: "text", value: "What is " }, { kind: "math", tex: "\\frac{1}{4} + \\frac{2}{4}", display: false }, { kind: "text", value: " ?" }])
    expect(body.choices[0]).toMatchObject({ label: "\\frac{3}{4}", isCorrect: true })
    expect("figure" in body).toBe(false)

    const plain = toAddBody({ ...valid(), prompt: "Plain?", choices: [{ text: "a", isCorrect: true, imageSvg: null }, { text: "b", isCorrect: false, imageSvg: null }] }, "g1", 1)
    expect("promptBlocks" in plain).toBe(false)
    expect(plain.choices[0]).toEqual({ label: "a", isCorrect: true })
    expect("tags" in toAddBody({ ...valid(), tags: " , " }, "g1", 1)).toBe(false)
    expect(body.choices[0]).toHaveProperty("labelBlocks")

    const full = toAddBody({ ...valid(), figure: { kind: "circle", r: "6" }, choices: [{ text: "x", isCorrect: true, imageSvg: "<svg></svg>" }, { text: "y", isCorrect: false, imageSvg: null }] }, "g1", 1)
    expect(full.figure).toEqual({ kind: "circle", r: 6 })
    expect(full.choices[0]).toEqual({ label: "x", isCorrect: true, imageSvg: "<svg></svg>" })
    expect(full.choices[1]).toEqual({ label: "y", isCorrect: false })
  })

  it("patch: whole choice list with ids kept, blocks cleared when no formula is left, figure null removes it", () => {
    const q = questionOf()
    const form = formFromQuestion(q)
    const body = toPatchBody({ ...form, prompt: "Plain now", figure: null }, 7)

    expect(body).toMatchObject({ revision: 7, prompt: "Plain now", promptBlocks: [], figure: null, type: "single_choice", points: 1, tags: ["area"] })
    expect(body.choices).toEqual([
      { id: q.choices[0].id, label: "40 cm²", labelBlocks: [], isCorrect: true },
      { id: q.choices[1].id, label: "13 cm²", labelBlocks: [], isCorrect: false },
    ])
  })

  it("patch keeps an image and sends a figure; an unreadable text is sent trimmed", () => {
    const body = toPatchBody({ ...valid(), prompt: "  Costs 5$ ", figure: { kind: "circle", r: "6" }, choices: [{ id: "c1", text: "a", isCorrect: true, imageSvg: "<svg></svg>" }, { text: "b", isCorrect: false, imageSvg: null }] }, 2)

    expect(body.prompt).toBe("Costs 5$")
    expect(body.figure).toEqual({ kind: "circle", r: 6 })
    expect(body.choices).toEqual([{ id: "c1", label: "a", labelBlocks: [], isCorrect: true, imageSvg: "<svg></svg>" }, { label: "b", labelBlocks: [], isCorrect: false }])
  })

  it("formFromQuestion shows formulas as $...$ text and keeps ids and svg", () => {
    const q = questionOf({
      promptBlocks: [{ kind: "text", value: "Add " }, { kind: "math", tex: "1+1", display: false }], prompt: "Add 1+1",
      choices: [{ id: "c1", label: "2", labelBlocks: [{ kind: "math", tex: "2", display: false }], isCorrect: true, imageSvg: "<svg></svg>" }, { id: "c2", label: "3", labelBlocks: null, isCorrect: false, imageSvg: null }],
    })

    expect(formFromQuestion(q)).toMatchObject({ prompt: "Add $1+1$", choices: [{ id: "c1", text: "$2$", imageSvg: "<svg></svg>" }, { id: "c2", text: "3" }], figure: { kind: "rect", w: "8", h: "5" } })
    expect(emptyQuestionForm()).toMatchObject({ type: "single_choice", points: "1", figure: null })
    expect(emptyQuestionForm().choices).toHaveLength(2)
  })
})
