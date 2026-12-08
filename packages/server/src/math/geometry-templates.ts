import { createHash } from "node:crypto"
import {
  GEOMETRY_ANSWER_SUFFIX,
  GEOMETRY_CONSTRAINTS,
  geometryAnswer,
  geometryPromptErrors,
  isGeometryFamily,
  type GeometryFamily,
  type MathAnswer,
  type MathProblemSpec,
} from "@pp/common"
import type {
  CandidatePresentation,
  GenerationCandidateInput,
} from "@pp/db/admin"

export type GeometryTemplateCode =
  | "rectangle-area-v1"
  | "triangle-third-angle-v1"

export const GEOMETRY_TEMPLATE_FAMILY: Record<
  GeometryTemplateCode,
  GeometryFamily
> = {
  "rectangle-area-v1": "rectangle_area",
  "triangle-third-angle-v1": "triangle_third_angle",
}

export function isGeometryTemplate(code: string): code is GeometryTemplateCode {
  return Object.hasOwn(GEOMETRY_TEMPLATE_FAMILY, code)
}

export interface GeometryProblem {
  readonly spec: MathProblemSpec
  readonly choices: CandidatePresentation["choices"]
  readonly solutionTex: string
}

interface Wording {
  readonly prompt: string
  readonly explanation: string
}

const integer = (value: number) => ({ kind: "integer" as const, value })
const answerOf = (n: number): MathAnswer => ({
  kind: "integer",
  numerator: n,
  denominator: 1,
})

// Three distinct wrong answers: plausible slips first, then neighbours.
function distractors(correct: number, slips: number[], max: number): number[] {
  const neighbours = Array.from(
    { length: 40 },
    (_, i) => correct + (i % 2 === 0 ? 1 : -1) * (Math.floor(i / 2) + 1),
  )
  const seen = new Set([correct])
  const picked: number[] = []

  for (const value of [...slips, ...neighbours]) {
    if (value > 0 && value <= max && !seen.has(value)) {
      seen.add(value)
      picked.push(value)

      if (picked.length === 3) {
        return picked
      }
    }
  }

  throw new Error("constraints allow fewer than three distractors")
}

export function makeGeometryProblem(
  code: GeometryTemplateCode,
  seed: string,
  index: number,
): GeometryProblem {
  const offset = createHash("sha256").update(seed).digest().readUInt16BE(0)
  const n = offset + index
  const family = GEOMETRY_TEMPLATE_FAMILY[code]
  const constraints = GEOMETRY_CONSTRAINTS[family]
  let figure: MathProblemSpec["figure"] = undefined
  let expression: MathProblemSpec["expression"] = integer(0)
  let slips: number[] = []
  let solutionTex = ""

  if (family === "rectangle_area") {
    const width = 2 + (n % 9)
    // The length is always the longer side, so the figure is wider than tall.
    const length = width + 1 + (Math.floor(n / 9) % 8)

    figure = { kind: "rect", w: length, h: width }
    expression = {
      kind: "multiply",
      left: integer(length),
      right: integer(width),
    }
    slips = [2 * (length + width), length + width, length * width + length]
    solutionTex = `${length} \\times ${width} = ${length * width}`
  } else {
    const a = 30 + 5 * (n % 9)
    const b = 35 + 5 * (Math.floor(n / 9) % 9)
    const third = 180 - a - b

    figure = { kind: "triangle", a, b }
    expression = {
      kind: "subtract",
      left: { kind: "subtract", left: integer(180), right: integer(a) },
      right: integer(b),
    }
    slips = [180 - a, 180 - b, third + 10, third - 10, a + b]
    solutionTex = `180 - ${a} - ${b} = ${third}`
  }

  const correct = geometryAnswer(family, figure)
  const values = [correct, ...distractors(correct, slips, constraints.max)]
  const correctIndex = n % 4
  // Rotate so the correct answer lands on a different letter per problem.
  const ordered = Array.from(
    { length: 4 },
    (_, position) => values[(position - correctIndex + 4) % 4],
  )
  const suffix = GEOMETRY_ANSWER_SUFFIX[family]
  const spec: MathProblemSpec = {
    family,
    seed: `${seed}:${index}`,
    variables: {},
    expression,
    answer: answerOf(correct),
    constraints,
    figure,
    choices: ordered.map((value) => ({
      answer: answerOf(value),
      isCorrect: value === correct,
    })),
  }

  return {
    spec,
    solutionTex,
    choices: ordered.map((value) => ({
      label: `${value}${suffix}`,
      labelBlocks: [{ kind: "text" as const, value: `${value}${suffix}` }],
      isCorrect: value === correct,
    })),
  }
}

/** The offline wording provider's sentences for a geometry spec. */
export function geometryWording(spec: MathProblemSpec): Wording {
  const { figure } = spec

  if (spec.family === "rectangle_area" && figure?.kind === "rect") {
    return {
      prompt: "What is the area of this rectangle?",
      explanation:
        "Area is length times width. The answer is in square centimetres.",
    }
  }

  if (spec.family === "triangle_third_angle" && figure?.kind === "triangle") {
    return {
      prompt: `Two angles of this triangle are ${figure.a}° and ${figure.b}°. What is the third angle?`,
      explanation:
        "The three angles of a triangle add up to 180°. Subtract the two known angles from 180°.",
    }
  }

  throw new Error("not a geometry problem")
}

/**
 * Turns the provider's sentences into a candidate. The figure, answer and
 * choices come from the spec alone; only the sentences are the provider's,
 * and they must still say what the figure shows.
 */
export function geometryCandidate(
  problem: GeometryProblem,
  wording: Wording,
  rawResponse: unknown,
): GenerationCandidateInput {
  const { spec } = problem
  const errors = isGeometryFamily(spec.family)
    ? geometryPromptErrors(spec.family, spec.figure, wording.prompt)
    : ["not a geometry problem"]

  if (errors.length > 0) {
    return { canonicalSpec: spec, validationErrors: errors, rawResponse }
  }

  return {
    canonicalSpec: spec,
    rawResponse,
    presentation: {
      promptBlocks: [{ kind: "text", value: wording.prompt }],
      solutionBlocks: [
        { kind: "text", value: wording.explanation },
        { kind: "math", tex: problem.solutionTex, display: false },
      ],
      choices: problem.choices,
    },
  }
}
