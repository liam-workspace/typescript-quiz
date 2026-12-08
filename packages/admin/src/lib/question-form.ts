import {
  figureProblem,
  figureSchema,
  formatInlineMath,
  inlineToPayload,
  type AddQuestionInput,
  type ContentBlock,
  type DraftQuestionPatch,
  type Figure,
  type VersionQuestion,
} from "@pp/common"

export type FigureForm =
  | { kind: "rect"; w: string; h: string }
  | { kind: "triangle"; a: string; b: string }
  | { kind: "circle"; r: string }
  | { kind: "angle"; deg: string }

export type FigureKind = FigureForm["kind"]

export interface ChoiceForm {
  id?: string
  text: string
  isCorrect: boolean
  imageSvg: string | null
}

export interface QuestionForm {
  prompt: string
  type: "single_choice" | "multi_choice"
  points: string
  tags: string
  choices: readonly ChoiceForm[]
  figure: FigureForm | null
}

export interface FormProblem {
  field: string
  message: string
}

/** The patch limits of `updateQuestionSchema`, the stricter of the two, so an added question can always be edited. The contract test pins them. */
export const LIMITS = {
  prompt: 20_000,
  label: 2_000,
  choices: 20,
  points: 1_000,
  tags: 20,
  tag: 60,
} as const

const FIGURE_SIZE_MESSAGES: Record<FigureKind, string> = {
  rect: "Check the figure sizes. Length and width must be more than 0.",
  triangle:
    "Check the figure sizes. Angles in a triangle must add up to less than 180.",
  circle: "Check the figure sizes. The radius must be more than 0.",
  angle:
    "Check the figure sizes. The angle must be more than 0 and less than 180, or ?.",
}

export const FIGURE_KINDS: ReadonlyArray<readonly [FigureKind | "", string]> = [
  ["", "No figure"],
  ["rect", "Rectangle with two sides"],
  ["triangle", "Triangle with two known angles"],
  ["circle", "Circle with a radius"],
  ["angle", "One angle"],
]

export const FIGURE_FIELDS: Record<
  FigureKind,
  ReadonlyArray<readonly [string, string]>
> = {
  rect: [
    ["w", "Length (cm)"],
    ["h", "Width (cm)"],
  ],
  triangle: [
    ["a", "First angle (°)"],
    ["b", "Second angle (°)"],
  ],
  circle: [["r", "Radius (cm)"]],
  angle: [["deg", "Angle (°), or ? to ask for it"]],
}

export function defaultFigure(kind: FigureKind): FigureForm {
  switch (kind) {
    case "rect":
      return { kind, w: "8", h: "5" }

    case "triangle":
      return { kind, a: "50", b: "60" }

    case "circle":
      return { kind, r: "6" }

    case "angle":
      return { kind, deg: "40" }
  }
}

export function figureToForm(figure: Figure | null): FigureForm | null {
  if (!figure) {
    return null
  }

  switch (figure.kind) {
    case "rect":
      return { kind: "rect", w: String(figure.w), h: String(figure.h) }

    case "triangle":
      return { kind: "triangle", a: String(figure.a), b: String(figure.b) }

    case "circle":
      return { kind: "circle", r: String(figure.r) }

    case "angle":
      return { kind: "angle", deg: String(figure.deg) }
  }
}

const num = (value: string): number =>
  value.trim() === "" ? Number.NaN : Number(value.trim())

function rawFigure(form: FigureForm): unknown {
  switch (form.kind) {
    case "rect":
      return { kind: form.kind, w: num(form.w), h: num(form.h) }

    case "triangle":
      return { kind: form.kind, a: num(form.a), b: num(form.b) }

    case "circle":
      return { kind: form.kind, r: num(form.r) }

    case "angle":
      return {
        kind: form.kind,
        deg: form.deg.trim() === "?" ? "?" : num(form.deg),
      }
  }
}

/** The figure the numbers describe, or null when they do not describe one. */
export function figureFromForm(form: FigureForm | null): Figure | null {
  if (!form) {
    return null
  }

  const parsed = figureSchema.safeParse(rawFigure(form))

  return parsed.success ? parsed.data : null
}

export const emptyQuestionForm = (): QuestionForm => ({
  prompt: "",
  type: "single_choice",
  points: "1",
  tags: "",
  figure: null,
  choices: [
    { text: "", isCorrect: true, imageSvg: null },
    { text: "", isCorrect: false, imageSvg: null },
  ],
})

export function formFromQuestion(q: VersionQuestion): QuestionForm {
  return {
    prompt: formatInlineMath(q.promptBlocks, q.prompt),
    type: q.type,
    points: String(q.points),
    tags: q.tags.join(", "),
    figure: figureToForm(q.figure),
    choices: q.choices.map((c) => ({
      id: c.id,
      text: formatInlineMath(c.labelBlocks, c.label),
      isCorrect: c.isCorrect,
      imageSvg: c.imageSvg,
    })),
  }
}

/** The plain text of a prompt or choice as the server will see it (formulas flattened). */
function plain(text: string): string {
  const out = inlineToPayload(text)

  return out.ok ? out.text : text
}

export function checkQuestionForm(f: QuestionForm): readonly FormProblem[] {
  const problems: FormProblem[] = []
  const add = (field: string, message: string): void =>
    void problems.push({ field, message })

  if (f.prompt.trim() === "") {
    add("prompt", "Enter the question.")
  } else {
    const parsed = inlineToPayload(f.prompt)

    if (!parsed.ok) {
      add("prompt", parsed.message)
    } else if (parsed.text.length > LIMITS.prompt) {
      add("prompt", `The question can be at most ${LIMITS.prompt} characters.`)
    }
  }

  if (f.choices.length < 2) {
    add("choices", "Add at least 2 choices.")
  }

  if (f.choices.length > LIMITS.choices) {
    add("choices", `Use at most ${LIMITS.choices} choices.`)
  }

  if (f.choices.some((c) => c.text.trim() === "")) {
    add("choices", "Every choice needs text.")
  }

  f.choices.forEach((c, i) => {
    const parsed = c.text.trim() === "" ? null : inlineToPayload(c.text)

    if (parsed && !parsed.ok) {
      add(`choices.${i}`, parsed.message)
    } else if (parsed && parsed.text.length > LIMITS.label) {
      add(`choices.${i}`, `A choice can be at most ${LIMITS.label} characters.`)
    }
  })

  const marked = f.choices.filter((c) => c.isCorrect).length

  if (f.type === "single_choice" && marked !== 1) {
    add("choices", "Mark exactly one correct answer.")
  }

  if (f.type === "multi_choice" && marked < 1) {
    add("choices", "Mark at least one correct answer.")
  }

  if (!(Number(f.points) >= 1) || !Number.isInteger(Number(f.points))) {
    add("points", "Points must be 1 or more.")
  } else if (Number(f.points) > LIMITS.points) {
    add("points", `Points can be at most ${LIMITS.points}.`)
  }

  const tags = tagsOf(f.tags)

  if (tags.length > LIMITS.tags) {
    add("tags", `Use at most ${LIMITS.tags} tags.`)
  } else if (tags.some((t) => t.length > LIMITS.tag)) {
    add("tags", `A tag can be at most ${LIMITS.tag} characters.`)
  }

  if (f.figure) {
    const figure = figureFromForm(f.figure)

    if (!figure) {
      add("figure", FIGURE_SIZE_MESSAGES[f.figure.kind])
    } else {
      const problem = figureProblem({
        prompt: plain(f.prompt),
        choices: f.choices.map((c) => ({
          label: plain(c.text),
          isCorrect: c.isCorrect,
        })),
        figure,
      })

      if (problem) {
        add("figure", problem.detail)
      }
    }
  }

  return problems
}

const tagsOf = (text: string): readonly string[] =>
  text
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean)

function textPayload(text: string): {
  text: string
  blocks: ContentBlock[] | null
} {
  const out = inlineToPayload(text)

  return out.ok
    ? { text: out.text, blocks: out.blocks }
    : { text: text.trim(), blocks: null }
}

function checkedFigure(form: FigureForm | null): Figure | null {
  const figure = figureFromForm(form)

  if (form && !figure) {
    throw new Error("The figure sizes were not checked.")
  }

  return figure
}

/** Call only after `checkQuestionForm` found nothing. */
export function toAddBody(
  f: QuestionForm,
  groupId: string,
  revision: number,
): AddQuestionInput & { revision: number; groupId: string } {
  const prompt = textPayload(f.prompt)
  const figure = checkedFigure(f.figure)
  const tags = tagsOf(f.tags)

  return {
    revision,
    groupId,
    prompt: prompt.text,
    ...(prompt.blocks ? { promptBlocks: prompt.blocks } : {}),
    type: f.type,
    points: Number(f.points),
    ...(tags.length > 0 ? { tags: [...tags] } : {}),
    ...(figure ? { figure } : {}),
    choices: f.choices.map((c) => {
      const label = textPayload(c.text)

      return {
        label: label.text,
        ...(label.blocks ? { labelBlocks: label.blocks } : {}),
        isCorrect: c.isCorrect,
        ...(c.imageSvg ? { imageSvg: c.imageSvg } : {}),
      }
    }),
  }
}

/** The whole question as it should now be: the server replaces the choice list and clears empty blocks. */
export function toPatchBody(
  f: QuestionForm,
  revision: number,
): DraftQuestionPatch {
  const prompt = textPayload(f.prompt)

  return {
    revision,
    prompt: prompt.text,
    promptBlocks: prompt.blocks ?? [],
    type: f.type,
    points: Number(f.points),
    tags: [...tagsOf(f.tags)],
    figure: checkedFigure(f.figure),
    choices: f.choices.map((c) => {
      const label = textPayload(c.text)

      return {
        ...(c.id ? { id: c.id } : {}),
        label: label.text,
        labelBlocks: label.blocks ?? [],
        isCorrect: c.isCorrect,
        ...(c.imageSvg ? { imageSvg: c.imageSvg } : {}),
      }
    }),
  }
}
