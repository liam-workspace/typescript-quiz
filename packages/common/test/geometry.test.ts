import { describe, expect, it } from "vitest"
import {
  GEOMETRY_CONSTRAINTS,
  type Figure,
  type GeometryFigure,
  geometryAnswer,
  escapeText,
  figureHtml,
  figureSchema,
  geometryFigure,
  geometryPromptErrors,
  isGeometryFamily,
  verifyMathProblem,
  type MathAnswer,
  type MathProblemSpec,
} from "../src/index.js"

const int = (value: number) => ({ kind: "integer" as const, value })
const answer = (n: number): MathAnswer => ({
  kind: "integer",
  numerator: n,
  denominator: 1,
})
const rect = (w: number, h: number): MathProblemSpec => ({
  family: "rectangle_area",
  seed: "s:0",
  variables: {},
  expression: { kind: "multiply", left: int(w), right: int(h) },
  answer: answer(w * h),
  constraints: GEOMETRY_CONSTRAINTS.rectangle_area,
  figure: { kind: "rect", w, h },
})
const triangle = (a: number, b: number): MathProblemSpec => ({
  family: "triangle_third_angle",
  seed: "s:0",
  variables: {},
  expression: {
    kind: "subtract",
    left: { kind: "subtract", left: int(180), right: int(a) },
    right: int(b),
  },
  answer: answer(180 - a - b),
  constraints: GEOMETRY_CONSTRAINTS.triangle_third_angle,
  figure: { kind: "triangle", a, b },
})
const errorsOf = (spec: unknown) =>
  verifyMathProblem(spec as MathProblemSpec).errors.join(";")

describe("geometry verifier", () => {
  it("accepts a rectangle and a triangle whose figure, expression and answer agree", () => {
    expect(verifyMathProblem(rect(8, 5))).toEqual({ valid: true, errors: [] })
    expect(verifyMathProblem(triangle(50, 60))).toEqual({
      valid: true,
      errors: [],
    })
  })

  it("checks four choices: one correct, no duplicates", () => {
    const choices = [40, 26, 13, 45].map((n, i) => ({
      answer: answer(n),
      isCorrect: i === 0,
    }))

    expect(verifyMathProblem({ ...rect(8, 5), choices }).valid).toBe(true)
    expect(
      verifyMathProblem({
        ...rect(8, 5),
        choices: [
          ...choices.slice(0, 3),
          { answer: answer(13), isCorrect: false },
        ],
      }).errors.join(),
    ).toContain("duplicate")
  })

  it("rejects an answer that does not match the figure", () => {
    expect(errorsOf({ ...rect(8, 5), answer: answer(41) })).toContain(
      "answer does not match the figure",
    )
  })

  it("recomputes from the figure, so a consistent but different expression and answer still fail", () => {
    const other = rect(9, 5)

    expect(
      errorsOf({
        ...rect(8, 5),
        expression: other.expression,
        answer: other.answer,
      }),
    ).toContain("expression does not match the figure")
    expect(
      errorsOf({
        ...triangle(50, 60),
        figure: { kind: "triangle", a: 50, b: 61 },
      }),
    ).toContain("expression does not match the figure")
  })

  it("requires the canonical expression shape even when the value agrees", () => {
    const swapped = { kind: "multiply", left: int(5), right: int(8) }
    const flat = int(40)
    const regrouped = {
      kind: "subtract",
      left: int(180),
      right: { kind: "add", left: int(50), right: int(60) },
    }

    expect(errorsOf({ ...rect(8, 5), expression: swapped })).toContain(
      "expression does not match the figure",
    )
    expect(errorsOf({ ...rect(8, 5), expression: flat })).toContain(
      "expression does not match the figure",
    )
    expect(errorsOf({ ...triangle(50, 60), expression: regrouped })).toContain(
      "expression does not match the figure",
    )
  })

  it("requires a figure for the geometry families and refuses one elsewhere", () => {
    const { figure: _figure, ...withoutFigure } = rect(8, 5)

    expect(errorsOf(withoutFigure)).toContain("a figure is required")
    expect(
      errorsOf({
        family: "ratio",
        seed: "s",
        variables: {},
        expression: { kind: "divide", left: int(6), right: int(8) },
        answer: { kind: "rational", numerator: 3, denominator: 4 },
        constraints: { min: 0, max: 10, nonNegative: true },
        figure: { kind: "rect", w: 1, h: 1 },
      }),
    ).toContain("unexpected figure")
  })

  it.each([
    ["zero side", { kind: "rect", w: 0, h: 5 }],
    ["fractional side", { kind: "rect", w: 2.5, h: 4 }],
    ["wrong kind", { kind: "triangle", a: 50, b: 60 }],
    ["right keys, wrong kind", { kind: "triangle", w: 8, h: 5 }],
    ["extra field", { kind: "rect", w: 8, h: 5, unit: "cm" }],
    ["string number", { kind: "rect", w: "8", h: 5 }],
  ])("rejects a rectangle figure with a %s", (_label, figure) => {
    expect(verifyMathProblem({ ...rect(8, 5), figure } as never).valid).toBe(
      false,
    )
  })

  it("rejects angles that add up to 180 or more", () => {
    expect(errorsOf(triangle(90, 90))).toContain("less than 180")
    expect(errorsOf(triangle(100, 80))).toContain("less than 180")
  })
})

describe("geometry helpers", () => {
  it.each([
    ["zero width", "rectangle_area", { kind: "rect", w: 0, h: 5 }],
    ["negative height", "rectangle_area", { kind: "rect", w: 8, h: -5 }],
    ["fractional width", "rectangle_area", { kind: "rect", w: 2.5, h: 4 }],
    ["zero angle", "triangle_third_angle", { kind: "triangle", a: 0, b: 60 }],
    [
      "fractional angle",
      "triangle_third_angle",
      { kind: "triangle", a: 50.5, b: 60 },
    ],
  ] as const)("refuses a figure with a %s", (_label, family, figure) => {
    expect(() => geometryFigure(family, figure)).toThrow(
      "whole numbers above zero",
    )
  })

  it("refuses angles that reach 180 and accepts 179", () => {
    const sum = (a: number, b: number) =>
      geometryFigure("triangle_third_angle", { kind: "triangle", a, b })

    expect(() => sum(90, 90)).toThrow("less than 180")
    expect(() => sum(100, 81)).toThrow("less than 180")
    expect(sum(90, 89)).toEqual({ kind: "triangle", a: 90, b: 89 })
  })

  it("refuses a missing, null or array figure", () => {
    for (const figure of [undefined, null, [], "rect", 3]) {
      expect(() => geometryFigure("rectangle_area", figure)).toThrow(
        "a figure is required",
      )
    }
  })

  it("answers from the figure", () => {
    expect(geometryAnswer("rectangle_area", { kind: "rect", w: 9, h: 4 })).toBe(
      36,
    )
    expect(
      geometryAnswer("triangle_third_angle", {
        kind: "triangle",
        a: 50,
        b: 60,
      }),
    ).toBe(70)
    expect(isGeometryFamily("rectangle_area")).toBe(true)
    expect(isGeometryFamily("ratio")).toBe(false)
  })

  it("checks the question text against the figure", () => {
    const tri = { kind: "triangle", a: 50, b: 60 }

    expect(
      geometryPromptErrors(
        "rectangle_area",
        { kind: "rect", w: 8, h: 5 },
        "What is the area of this rectangle?",
      ),
    ).toEqual([])
    expect(
      geometryPromptErrors(
        "rectangle_area",
        { kind: "rect", w: 8, h: 5 },
        "How big is it?",
      ),
    ).toHaveLength(1)
    expect(
      geometryPromptErrors(
        "triangle_third_angle",
        tri,
        "Two angles of this triangle are 50° and 60°. What is the third angle?",
      ),
    ).toEqual([])
    expect(
      geometryPromptErrors(
        "triangle_third_angle",
        tri,
        "Two angles of this triangle are 50° and 70°. What is the third angle?",
      ),
    ).toEqual(["The angles in the question text do not match the figure."])
    expect(
      geometryPromptErrors(
        "triangle_third_angle",
        tri,
        "Two angles of this triangle are 40° and 60°. What is the third angle?",
      ),
    ).toHaveLength(1)
    expect(
      geometryPromptErrors(
        "triangle_third_angle",
        tri,
        "Two angles of this triangle are 50° and 60°. What is the missing one?",
      ),
    ).toHaveLength(1)
    expect(
      geometryPromptErrors(
        "triangle_third_angle",
        tri,
        "Two angles of this triangle are 150° and 60°. What is the third angle?",
      ),
    ).toHaveLength(1)
    expect(
      geometryPromptErrors(
        "triangle_third_angle",
        tri,
        "What is the third angle?",
      ),
    ).toHaveLength(1)
  })
})

describe("geometry figures and the shared figure model", () => {
  it("keeps GeometryFigure assignable to Figure", () => {
    const rectFigure: GeometryFigure = { kind: "rect", w: 8, h: 5 }
    const triangleFigure: GeometryFigure = { kind: "triangle", a: 50, b: 60 }
    const shared: Figure[] = [rectFigure, triangleFigure]

    expect(shared).toHaveLength(2)
  })

  const figures = [
    ["rectangle_area", { kind: "rect", w: 8, h: 5 }],
    ["triangle_third_angle", { kind: "triangle", a: 50, b: 60 }],
  ] as const

  // FigureView draws through figureHtml, which re-validates with figureSchema
  // and rebuilds the picture from numbers (ruling C3).
  it.each(figures)(
    "makes a %s figure the figure validator accepts",
    (family, figure) => {
      const checked = geometryFigure(family, figure)

      expect(figureSchema.safeParse(checked).success).toBe(true)
      expect(figureHtml(checked)).toContain("<svg")
    },
  )

  it("escapes markup characters in figure text", () => {
    expect(escapeText("<script>")).toBe("&lt;script&gt;")
    expect(escapeText(`<b a="1">&`)).toBe("&lt;b a=&quot;1&quot;&gt;&amp;")

    const html = figureHtml({ kind: "rect", w: 8, h: 5 }) ?? ""
    const label = /aria-label="([^"]*)"/u.exec(html)?.[1] ?? ""

    expect(label).not.toMatch(/[<>&](?!(?:amp|lt|gt|quot|#39);)/u)
    expect(
      figureHtml({ kind: "rect", w: 8, h: 5, label: "<script>" }),
    ).toBeNull()
  })

  it.each([NaN, Infinity, -Infinity, 1e21])("rejects the size %s", (n) => {
    expect(() =>
      geometryFigure("rectangle_area", { kind: "rect", w: n, h: 5 }),
    ).toThrow("whole numbers above zero")
    expect(figureHtml({ kind: "rect", w: n, h: 5 })).toBeNull()
  })

  it("stops at the largest size the figure validator draws", () => {
    const big = { kind: "rect", w: 100_001, h: 1 }

    expect(() => geometryFigure("rectangle_area", big)).toThrow(
      "whole numbers above zero",
    )
    expect(
      verifyMathProblem({
        ...rect(100_001, 1),
        constraints: { min: 0, max: 1_000_000, nonNegative: true },
      }).valid,
    ).toBe(false)
    expect(figureHtml(big)).toBeNull()
    expect(
      figureHtml(geometryFigure("rectangle_area", { ...big, w: 100_000 })),
    ).not.toBeNull()
  })
})
