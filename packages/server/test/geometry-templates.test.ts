import {
  GEOMETRY_ANSWER_SUFFIX,
  geometryAnswer,
  isGeometryFamily,
  verifyMathProblem,
} from "@pp/common"
import { describe, expect, it } from "vitest"
import {
  geometryCandidate,
  geometryWording,
  GEOMETRY_TEMPLATE_FAMILY,
  isGeometryTemplate,
  makeGeometryProblem,
  type GeometryTemplateCode,
} from "../src/math/geometry-templates.js"

const codes: GeometryTemplateCode[] = [
  "rectangle-area-v1",
  "triangle-third-angle-v1",
]
const seeds = ["a", "seed-2", "3f2504e0-4f89-41d3-9a0c-0305e82c3301"]

describe("geometry templates", () => {
  it.each(codes)("%s is deterministic for a seed and index", (code) => {
    expect(makeGeometryProblem(code, "same", 4)).toEqual(
      makeGeometryProblem(code, "same", 4),
    )
    expect(makeGeometryProblem(code, "same", 4).spec.seed).toBe("same:4")
    const figures = ["a", "b", "c", "d", "e", "f"].map((s) =>
      JSON.stringify(makeGeometryProblem(code, s, 0).spec.figure),
    )

    expect(new Set(figures).size).toBeGreaterThan(1)
  })

  it.each(codes)(
    "%s yields verified problems with one correct, correctly written choice",
    (code) => {
      for (const seed of seeds) {
        for (let index = 0; index < 20; index += 1) {
          const { spec, choices } = makeGeometryProblem(code, seed, index)

          expect(verifyMathProblem(spec), `${seed}:${index}`).toEqual({
            valid: true,
            errors: [],
          })
          expect(isGeometryFamily(spec.family)).toBe(true)

          if (!isGeometryFamily(spec.family)) {
            continue
          }

          const right = geometryAnswer(spec.family, spec.figure)
          const suffix = GEOMETRY_ANSWER_SUFFIX[spec.family]

          expect(choices).toHaveLength(4)
          expect(
            choices.filter((c) => c.isCorrect).map((c) => c.label),
          ).toEqual([`${right}${suffix}`])
          expect(new Set(choices.map((c) => c.label)).size).toBe(4)
          expect(choices.map((c) => c.isCorrect)).toEqual(
            (spec.choices ?? []).map((c) => c.isCorrect),
          )
          expect(choices.every((c) => c.labelBlocks[0]?.kind === "text")).toBe(
            true,
          )
        }
      }
    },
  )

  it.each(codes)("%s gives 20 distinct problems in one request", (code) => {
    for (const seed of seeds) {
      const keys = Array.from({ length: 20 }, (_, i) =>
        JSON.stringify(makeGeometryProblem(code, seed, i).spec.expression),
      )

      expect(new Set(keys).size).toBe(20)
    }
  })

  it("keeps the numbers in a learner-friendly range", () => {
    for (let i = 0; i < 80; i += 1) {
      const rect = makeGeometryProblem("rectangle-area-v1", "r", i).spec.figure
      const tri = makeGeometryProblem("triangle-third-angle-v1", "t", i).spec
        .figure

      expect(
        rect?.kind === "rect" && rect.w > rect.h && rect.w * rect.h <= 180,
      ).toBe(true)
      expect(tri?.kind === "triangle" && tri.a + tri.b <= 145).toBe(true)
    }
  })

  it("writes wording that names the figure's numbers", () => {
    const { spec } = makeGeometryProblem("triangle-third-angle-v1", "w", 0)
    const { figure } = spec

    expect(geometryWording(spec).prompt).toContain(
      figure?.kind === "triangle" ? `${figure.a}° and ${figure.b}°` : "never",
    )
    expect(
      geometryWording(makeGeometryProblem("rectangle-area-v1", "w", 0).spec)
        .prompt,
    ).toContain("area")
    expect(
      geometryWording(spec).prompt + geometryWording(spec).explanation,
    ).not.toMatch(/[<>\\]/u)
  })

  it("builds a presentation with a worked solution when the wording fits", () => {
    const problem = makeGeometryProblem("rectangle-area-v1", "p", 1)
    const candidate = geometryCandidate(
      problem,
      geometryWording(problem.spec),
      { ok: 1 },
    )

    expect(candidate).toMatchObject({
      canonicalSpec: problem.spec,
      presentation: {
        promptBlocks: [{ kind: "text" }],
        solutionBlocks: [{ kind: "text" }, { kind: "math" }],
      },
    })
  })

  it("turns wording that loses the numbers into a rejected candidate", () => {
    const problem = makeGeometryProblem("triangle-third-angle-v1", "p", 1)
    const bad = geometryCandidate(
      problem,
      { prompt: "What is the third angle?", explanation: "Subtract." },
      "raw",
    )

    expect(bad).toMatchObject({
      validationErrors: [
        "The angles in the question text do not match the figure.",
      ],
      rawResponse: "raw",
    })
    expect(bad).not.toHaveProperty("presentation")
    expect(
      geometryCandidate(
        makeGeometryProblem("rectangle-area-v1", "p", 1),
        { prompt: "How big?", explanation: "x" },
        null,
      ),
    ).toHaveProperty("validationErrors")
  })

  it("recognises only its own template codes", () => {
    expect(codes.every((code) => isGeometryTemplate(code))).toBe(true)
    expect(isGeometryTemplate("fraction-addition-v1")).toBe(false)
    expect(isGeometryTemplate("toString")).toBe(false)
    expect(GEOMETRY_TEMPLATE_FAMILY).toEqual({
      "rectangle-area-v1": "rectangle_area",
      "triangle-third-angle-v1": "triangle_third_angle",
    })
  })
})
