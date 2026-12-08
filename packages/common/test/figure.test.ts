import { describe, expect, it } from "vitest"
import {
  escapeText,
  figureAlt,
  figureHtml,
  expectedAnswer,
  figureProblem,
  figureSchema,
  renderFigure,
} from "../src/index.js"

const choices = (labels: string[], correct: number[]) =>
  labels.map((label, i) => ({ label, isCorrect: correct.includes(i) }))

describe("figureSchema", () => {
  it.each([
    { kind: "rect", w: 8, h: 5 },
    { kind: "rect", w: 0.5, h: 100000 },
    { kind: "triangle", a: 50, b: 60 },
    { kind: "triangle", a: 89.9, b: 90 },
    { kind: "circle", r: 6 },
    { kind: "angle", deg: 40 },
    { kind: "angle", deg: "?" },
    { kind: "angle", deg: 179.5 },
  ])("accepts %j", (figure) => {
    expect(figureSchema.safeParse(figure).success).toBe(true)
  })

  it.each([
    { kind: "rect", w: 0, h: 5 },
    { kind: "rect", w: -1, h: 5 },
    { kind: "rect", w: "8", h: 5 },
    { kind: "rect", w: Number.NaN, h: 5 },
    { kind: "rect", w: Number.POSITIVE_INFINITY, h: 5 },
    { kind: "rect", w: -0, h: 5 },
    { kind: "rect", w: 100001, h: 5 },
    { kind: "rect", w: 1e-9, h: 5 },
    { kind: "rect", w: 5e-324, h: 5e-324 },
    { kind: "circle", r: 1e-9 },
    { kind: "triangle", a: 1e-9, b: 5 },
    { kind: "angle", deg: 1e-9 },
    { kind: "angle", deg: 5e-324 },
    { kind: "rect", w: 8, h: 5, unit: "cm" },
    { kind: "triangle", a: 90, b: 90 },
    { kind: "triangle", a: 100, b: 80.5 },
    { kind: "circle", r: 0 },
    { kind: "angle", deg: 0 },
    { kind: "angle", deg: 180 },
    { kind: "angle", deg: "40" },
    { kind: "hexagon", r: 3 },
    null,
    "rect",
  ])("refuses %j", (figure) => {
    expect(figureSchema.safeParse(figure).success).toBe(false)
  })
})

describe("renderFigure", () => {
  it("draws a rectangle with its sizes and describes it", () => {
    const out = renderFigure({ kind: "rect", w: 8, h: 5 })

    expect(out?.alt).toBe(
      "Rectangle, 8 cm long and 5 cm wide. Not drawn to scale.",
    )
    expect(out?.caption).toBe("Not drawn to scale")
    expect(out?.svg).toContain('viewBox="0 0 240 140"')
    expect(out?.svg).toContain('role="img"')
    expect(out?.svg).toContain(`aria-label="${out?.alt}"`)
    expect(out?.svg).toContain(">8 cm<")
    expect(out?.svg).toContain(">5 cm<")
  })

  it("describes every kind", () => {
    expect(figureAlt({ kind: "triangle", a: 50, b: 60 })).toBe(
      "Triangle with angles of 50° and 60° and one angle to find. Not drawn to scale.",
    )
    expect(figureAlt({ kind: "circle", r: 6 })).toBe(
      "Circle with a radius of 6 cm. Not drawn to scale.",
    )
    expect(figureAlt({ kind: "angle", deg: 40 })).toBe(
      "An angle of 40°. Not drawn to scale.",
    )
    expect(figureAlt({ kind: "angle", deg: "?" })).toBe(
      "An angle to find. Not drawn to scale.",
    )
  })

  it("labels an unknown angle with a question mark, not a number", () => {
    expect(renderFigure({ kind: "angle", deg: "?" })?.svg).toContain(">?<")
    expect(renderFigure({ kind: "triangle", a: 50, b: 60 })?.svg).toContain(
      ">?<",
    )
  })

  it.each([
    { kind: "rect", w: 100000, h: 0.00001 },
    { kind: "rect", w: 0.00001, h: 100000 },
    { kind: "circle", r: 0.0001 },
    { kind: "circle", r: 100000 },
    { kind: "triangle", a: 179.9, b: 0.05 },
    { kind: "angle", deg: 0.0001 },
    { kind: "angle", deg: 179.9999 },
  ])("extreme sizes draw finite numbers only: %j", (figure) => {
    const svg = renderFigure(figure)?.svg ?? ""
    const drawn = svg.replace(/aria-label="[^"]*"/u, "")

    expect(svg).not.toBe("")
    expect(drawn).not.toMatch(/NaN|Infinity/u)
    expect(drawn).not.toMatch(/\d[eE][+-]?\d/u)
  })

  it("draws the smallest and largest allowed sizes with plain numbers", () => {
    for (const figure of [
      { kind: "rect", w: 0.00001, h: 0.00001 },
      { kind: "rect", w: 100000, h: 100000 },
      { kind: "circle", r: 0.00001 },
      { kind: "circle", r: 100000 },
      { kind: "angle", deg: 0.00001 },
      { kind: "angle", deg: 179.99999 },
    ]) {
      const drawn = (renderFigure(figure)?.svg ?? "").replace(/aria-label="[^"]*"/u, "")

      expect(drawn).not.toBe("")
      expect(drawn).not.toMatch(/NaN|Infinity|\de[+-]?\d/u)
    }
  })

  it("escapes text in labels", () => {
    expect(escapeText(`<script>&"'`)).toBe("&lt;script&gt;&amp;&quot;&#39;")
  })

  it("returns null instead of drawing something wrong", () => {
    expect(renderFigure({ kind: "rect", w: 0, h: 5 })).toBeNull()
    expect(renderFigure(undefined)).toBeNull()
    expect(figureHtml({ kind: "triangle", a: 100, b: 100 })).toBeNull()
  })

  it("wraps the drawing with the visible caption", () => {
    const html = figureHtml({ kind: "circle", r: 6 })

    expect(html?.startsWith('<figure class="fig"><svg')).toBe(true)
    expect(html?.endsWith("<figcaption>Not drawn to scale</figcaption></figure>")).toBe(true)
  })
})

describe("figureProblem", () => {
  const rect = { kind: "rect", w: 8, h: 5 }

  it("is silent without a figure", () => {
    expect(
      figureProblem({ prompt: "Area?", choices: [], figure: undefined }),
    ).toBeNull()
    expect(figureProblem({ prompt: "Area?", choices: [], figure: null })).toBeNull()
  })

  it("reports bad numbers as invalid_figure", () => {
    expect(
      figureProblem({ prompt: "Area?", choices: [], figure: { kind: "rect", w: 0, h: 1 } })
        ?.rule,
    ).toBe("invalid_figure")
  })

  it.each([
    ["What is the area of this rectangle?", "40 cm²"],
    ["What is the area of this rectangle?", "40 cm2"],
    ["What is the area of this rectangle?", "  40   CM²  "],
    ["What is the perimeter of this rectangle?", "26 cm"],
  ])("%s accepts %s", (prompt, label) => {
    expect(
      figureProblem({ prompt, choices: choices([label, "13 cm", "9 cm"], [0]), figure: rect }),
    ).toBeNull()
  })

  it("names the expected answer when the marked one is wrong", () => {
    expect(
      figureProblem({
        prompt: "What is the area of this rectangle?",
        choices: choices(["13 cm²", "40 cm²"], [0]),
        figure: rect,
      }),
    ).toEqual({
      rule: "figure_mismatch",
      detail: "The marked answer does not match the figure. It should be 40 cm².",
    })
  })

  it("a multi-choice question matches when the computed answer is among the marked ones", () => {
    expect(
      figureProblem({
        prompt: "Which are the area of this rectangle?",
        choices: choices(["40 cm²", "13 cm²", "80 cm²"], [0, 1]),
        figure: rect,
      }),
    ).toBeNull()
    expect(
      figureProblem({
        prompt: "Which are the area of this rectangle?",
        choices: choices(["40 cm²", "13 cm²", "80 cm²"], [1, 2]),
        figure: rect,
      })?.rule,
    ).toBe("figure_mismatch")
  })

  it.each([
    [{ kind: "triangle", a: 50, b: 60 }, "What is the third angle?", "70°"],
    [{ kind: "circle", r: 6 }, "What is the diameter of this circle?", "12 cm"],
    [{ kind: "rect", w: 2.5, h: 4 }, "What is the area?", "10 cm²"],
  ])("computes %j", (figure, prompt, answer) => {
    expect(
      figureProblem({ prompt, choices: choices([answer, "1 cm"], [0]), figure }),
    ).toBeNull()
  })

  it("checks the angles quoted in a triangle's text against the figure", () => {
    const figure = { kind: "triangle", a: 50, b: 60 }

    expect(
      figureProblem({
        prompt: "Two angles of this triangle are 55° and 60°. Find x.",
        choices: choices(["a", "b"], [0]),
        figure,
      })?.detail,
    ).toBe("The angles in the question text do not match the figure.")
    expect(
      figureProblem({
        prompt: "Two angles of this triangle are 50° and 60°. Find x.",
        choices: choices(["a", "b"], [0]),
        figure,
      }),
    ).toBeNull()
  })

  it("compares whole angle numbers, not pieces of them", () => {
    const figure = { kind: "triangle", a: 50, b: 60 }
    const detail = (prompt: string) =>
      figureProblem({ prompt, choices: choices(["a", "b"], [0]), figure })?.detail

    expect(detail("Two angles are 150° and 60°. Find x.")).toBe(
      "The angles in the question text do not match the figure.",
    )
    expect(detail("Two angles are 50° and 160°. Find x.")).toBe(
      "The angles in the question text do not match the figure.",
    )
    expect(detail("The angles add up to 180°. Two are 50° and 60°.")).toBeUndefined()
  })

  it("refuses to guess when a prompt asks for both area and perimeter", () => {
    expect(
      figureProblem({
        prompt: "Find the area and the perimeter of this rectangle.",
        choices: choices(["13 cm", "x"], [0]),
        figure: rect,
      }),
    ).toBeNull()
    expect(expectedAnswer("Find the area and the perimeter", { kind: "rect", w: 8, h: 5 })).toBeNull()
    expect(expectedAnswer("What is the postarea code?", { kind: "rect", w: 8, h: 5 })).toBeNull()
  })

  it("does not guess at prompts it does not recognise", () => {
    expect(
      figureProblem({
        prompt: "Which shape is shown?",
        choices: choices(["a", "b"], [1]),
        figure: rect,
      }),
    ).toBeNull()
  })
})
