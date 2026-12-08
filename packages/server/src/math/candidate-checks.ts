import {
  geometryPromptErrors,
  isGeometryFamily,
  verifyMathProblem,
  type ContentBlock,
} from "@pp/common"
import { blocksCanBeShown, type CandidateDetail } from "@pp/db/admin"

export interface CandidateCheck {
  readonly id: "answer" | "choices" | "wording" | "formulas" | "figure"
  readonly label: string
  readonly passed: boolean
}

type Checked = Pick<
  CandidateDetail,
  "canonicalSpec" | "validation" | "promptBlocks" | "choices" | "solutionBlocks"
>

const textOf = (blocks: ContentBlock[] | null) =>
  (blocks ?? []).map((b) => (b.kind === "text" ? b.value : "")).join(" ")

// The stored wording is checked again on every read, not trusted from generation.
function geometryWordingFits(c: Checked): boolean {
  const spec = c.canonicalSpec

  if (!spec || !isGeometryFamily(spec.family)) {
    return true
  }

  try {
    return (
      geometryPromptErrors(spec.family, spec.figure, textOf(c.promptBlocks))
        .length === 0
    )
  } catch {
    return false
  }
}

export function candidateChecks(c: Checked): CandidateCheck[] {
  const spec = c.canonicalSpec
  const answer =
    spec !== null && verifyMathProblem({ ...spec, choices: undefined }).valid
  const choices =
    spec !== null &&
    c.choices?.filter((choice) => choice.isCorrect).length === 1 &&
    verifyMathProblem(spec).valid
  const source = c.validation?.source
  const wording =
    c.validation !== null &&
    source !== "presentation" &&
    source !== "provider" &&
    geometryWordingFits(c)
  const formulas =
    c.promptBlocks !== null &&
    c.choices !== null &&
    c.solutionBlocks !== null &&
    [
      c.promptBlocks,
      ...c.choices.map((x) => x.labelBlocks),
      c.solutionBlocks,
    ].every((blocks) => blocksCanBeShown(blocks))
  const checks: CandidateCheck[] = [
    { id: "answer", label: "Answer recomputed", passed: answer },
    { id: "choices", label: "Exactly one correct choice", passed: choices },
    { id: "wording", label: "Wording matches the pattern", passed: wording },
    { id: "formulas", label: "Formulas can be shown", passed: formulas },
  ]

  if (spec !== null && isGeometryFamily(spec.family)) {
    checks.push({
      id: "figure",
      label: "Figure matches the numbers",
      passed: answer && geometryWordingFits(c),
    })
  }

  return checks
}
