import type { GeometryFigure } from "@pp/common"
import type {
  MathCandidateStatus,
  MathGenerationRequest,
  MathImportInput,
  MathLevel,
  MathRequestInput,
  MathTemplateCode,
} from "./math-types.js"

export const MATH_PATTERNS = [
  { code: "fraction-addition-v1", label: "Adding fractions", tag: "fractions" },
  {
    code: "percentage-of-quantity-v1",
    label: "Percentage of a quantity",
    tag: "percentages",
  },
  { code: "rectangle-area-v1", label: "Area of a rectangle", tag: "area" },
  {
    code: "triangle-third-angle-v1",
    label: "Angles in a triangle",
    tag: "angles",
  },
] as const satisfies ReadonlyArray<{
  code: MathTemplateCode
  label: string
  tag: string
}>

export const MATH_LEVELS = [
  { value: "primary-step-1", label: "Step 1" },
  { value: "primary-step-2", label: "Step 2" },
] as const satisfies ReadonlyArray<{ value: MathLevel; label: string }>

const TAG = /^[a-z0-9][a-z0-9:-]{0,79}$/u

export const tagFor = (code: string) =>
  MATH_PATTERNS.find((pattern) => pattern.code === code)?.tag ?? ""

export const patternLabel = (code?: string) =>
  MATH_PATTERNS.find((pattern) => pattern.code === code)?.label ??
  "Math questions"

export const levelLabel = (level?: string) =>
  MATH_LEVELS.find((entry) => entry.value === level)?.label ?? ""

export const questionCount = (n: number) =>
  n === 1 ? "1 question" : `${n} questions`

/** Lower-case words joined by single dashes; empty when no letter or digit is left. */
export function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 80)
    .replace(/-+$/u, "")
}

export function parseTags(text: string): string[] {
  return text
    .split(",")
    .map((tag) => tag.trim().toLowerCase().replace(/\s+/gu, "-"))
    .filter((tag) => tag !== "")
}

export interface RequestFormValues {
  readonly templateCode: string
  readonly count: string
  readonly level: string
  readonly tags: string
  readonly solutionPolicy: string
}

export interface RequestFormErrors {
  count?: string
  tags?: string
  form?: string
}

export function validateRequestForm(
  raw: RequestFormValues,
):
  | { ok: true; input: MathRequestInput }
  | { ok: false; errors: RequestFormErrors } {
  const errors: RequestFormErrors = {}
  const pattern = MATH_PATTERNS.find((entry) => entry.code === raw.templateCode)
  const level = MATH_LEVELS.find((entry) => entry.value === raw.level)
  const count = Number(raw.count)
  const tags = parseTags(raw.tags)

  if (!pattern || !level) {
    errors.form = "Choose a pattern and a level."
  }

  if (
    raw.count.trim() === "" ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 20
  ) {
    errors.count = "Choose a number from 1 to 20."
  }

  if (tags.length === 0) {
    errors.tags = "Add at least one learning goal."
  } else if (tags.length > 10) {
    errors.tags = "Use at most 10 learning goals."
  } else if (!tags.every((tag) => TAG.test(tag))) {
    errors.tags =
      "Use letters, numbers, colons and dashes, separated by commas."
  }

  if (!pattern || !level || errors.count || errors.tags) {
    return { ok: false, errors }
  }

  return {
    ok: true,
    input: {
      templateCode: pattern.code,
      count,
      level: level.value,
      objectiveTags: tags,
      solutionPolicy: raw.solutionPolicy === "hidden" ? "hidden" : "after_test",
    },
  }
}

export interface ImportFormValues {
  readonly candidateIds: string[]
  readonly title: string
  readonly minutes: string
  readonly level: string
}

export function validateImportForm(
  raw: ImportFormValues,
): { ok: true; input: MathImportInput } | { ok: false; error: string } {
  const title = raw.title.trim()
  const minutes = Number(raw.minutes)
  const slug = slugify(title)
  const level = MATH_LEVELS.find((entry) => entry.value === raw.level)
  const fail = (error: string) => ({ ok: false as const, error })

  if (raw.candidateIds.length === 0) {
    return fail("Choose at least one question.")
  }

  if (title === "") {
    return fail("Enter a quiz title.")
  }

  if (title.length > 120) {
    return fail("Keep the title under 120 characters.")
  }

  if (slug === "") {
    return fail("Use letters or numbers in the title.")
  }

  if (raw.minutes.trim() === "" || !Number.isInteger(minutes) || minutes < 1) {
    return fail("The time limit must be at least 1 minute.")
  }

  if (minutes > 600) {
    return fail("The time limit can be at most 600 minutes.")
  }

  return {
    ok: true,
    input: {
      candidateIds: raw.candidateIds,
      title,
      slug,
      durationSeconds: minutes * 60,
      level: level?.value ?? "primary-step-1",
    },
  }
}

export function defaultQuizTitle(
  items: ReadonlyArray<{ figure: GeometryFigure | null }>,
): string {
  return items.length > 0 && items.every((item) => item.figure)
    ? "Shape Practice"
    : "Math Practice"
}

export type RequestOutcome = "generating" | "ready" | "failed"

export function requestOutcome(request: MathGenerationRequest): RequestOutcome {
  if (request.status !== "completed") {
    return "generating"
  }

  return request.validCount === 0 ? "failed" : "ready"
}

export const REQUEST_CHIP: Record<RequestOutcome, readonly [string, string]> = {
  generating: ["warn", "Generating"],
  ready: ["good", "Ready"],
  failed: ["bad", "Failed"],
}

export const hasPending = (items: readonly MathGenerationRequest[]) =>
  items.some((request) => requestOutcome(request) === "generating")

const CANDIDATE_CHIP: Record<MathCandidateStatus, readonly [string, string]> = {
  in_review: ["warn", "To review"],
  approved: ["good", "Approved"],
  rejected: ["bad", "Rejected"],
  regeneration_requested: ["", "Asked again"],
  draft: ["", "Draft"],
}

/** The prototype's "In a quiz" is an approved candidate that has a draft. */
export function candidateChip(candidate: {
  status: MathCandidateStatus
  testVersionId: string | null
}): readonly [string, string] {
  return candidate.status === "approved" && candidate.testVersionId
    ? ["teal", "In a quiz"]
    : CANDIDATE_CHIP[candidate.status]
}
