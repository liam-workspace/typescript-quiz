import { z } from "zod"

/** Bounds keep every drawn number finite and free of exponent notation. */
const MIN = 0.00001
const size = z.number().min(MIN).max(100_000)

/**
 * Four figure kinds, drawn from numbers so the picture can never disagree with
 * the question. Units are always cm. Strict objects: an unknown key (a `unit`)
 * is refused rather than silently dropped.
 */
export const figureSchema = z
  .discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("rect"), w: size, h: size }),
    z.strictObject({ kind: z.literal("triangle"), a: size, b: size }),
    z.strictObject({ kind: z.literal("circle"), r: size }),
    z.strictObject({
      kind: z.literal("angle"),
      deg: z.union([z.literal("?"), z.number().min(MIN).lt(180)]),
    }),
  ])
  .refine((f) => f.kind !== "triangle" || f.a + f.b < 180, {
    message: "the two angles of a triangle must add up to less than 180",
    path: ["b"],
  })

export type Figure = z.infer<typeof figureSchema>

export interface FigureRender {
  readonly svg: string
  readonly alt: string
  readonly caption: "Not drawn to scale"
}

const CAPTION = "Not drawn to scale" as const

/** Six significant digits, never an exponent for the sizes this app allows. */
export function formatSize(n: number): string {
  return String(Number(n.toPrecision(6)))
}

const n1 = (n: number): string => {
  if (!Number.isFinite(n)) {
    throw new RangeError("figure coordinate is not finite")
  }

  return String(Math.round(n * 10) / 10)
}

export const escapeText = (s: string): string =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")

const label = (at: { x: number; y: number; anchor?: "middle" | "start" }, value: string) =>
  `<text x="${n1(at.x)}" y="${n1(at.y)}" text-anchor="${at.anchor ?? "middle"}">${escapeText(value)}</text>`

export function figureAlt(f: Figure): string {
  if (f.kind === "rect") {
    return `Rectangle, ${formatSize(f.w)} cm long and ${formatSize(f.h)} cm wide. ${CAPTION}.`
  }

  if (f.kind === "triangle") {
    return `Triangle with angles of ${formatSize(f.a)}° and ${formatSize(f.b)}° and one angle to find. ${CAPTION}.`
  }

  if (f.kind === "circle") {
    return `Circle with a radius of ${formatSize(f.r)} cm. ${CAPTION}.`
  }

  return f.deg === "?"
    ? `An angle to find. ${CAPTION}.`
    : `An angle of ${formatSize(f.deg)}°. ${CAPTION}.`
}

function shapes(f: Figure): string {
  if (f.kind === "rect") {
    const k = Math.min(128 / f.w, 74 / f.h)
    const w = Math.max(40, f.w * k)
    const h = Math.max(30, f.h * k)
    const x = 120 - w / 2
    const y = 62 - h / 2
    const corners = `M${n1(x)} ${n1(y + 9)}h9v-9M${n1(x + w - 9)} ${n1(y)}v9h9M${n1(x + w)} ${n1(y + h - 9)}h-9v9M${n1(x + 9)} ${n1(y + h)}v-9h-9`

    return [
      `<rect class="sh" x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}"/>`,
      `<path class="mk" d="${corners}"/>`,
      label({ x: 120, y: y + h + 20 }, `${formatSize(f.w)} cm`),
      label({ x: x + w + 10, y: 66, anchor: "start" }, `${formatSize(f.h)} cm`),
    ].join("")
  }

  if (f.kind === "triangle") {
    return [
      `<path class="sh" d="M36 112 204 112 112 22z"/>`,
      label({ x: 74, y: 104 }, `${formatSize(f.a)}°`),
      label({ x: 166, y: 104 }, `${formatSize(f.b)}°`),
      label({ x: 112, y: 62 }, "?"),
    ].join("")
  }

  if (f.kind === "circle") {
    return [
      `<circle class="sh" cx="120" cy="66" r="52"/><path d="M120 66h52"/>`,
      `<circle class="dot" cx="120" cy="66" r="3"/>`,
      label({ x: 146, y: 58 }, `${formatSize(f.r)} cm`),
    ].join("")
  }

  const degrees = f.deg === "?" ? 55 : f.deg
  const rad = (degrees * Math.PI) / 180
  const ox = 48
  const oy = 112
  const ex = ox + 150 * Math.cos(rad)
  const ey = oy - 150 * Math.sin(rad)
  const ax = ox + 34 * Math.cos(rad)
  const ay = oy - 34 * Math.sin(rad)
  const mx = ox + 52 * Math.cos(rad / 2)
  const my = oy - 52 * Math.sin(rad / 2)

  return [
    `<path class="sh" fill="none" d="M${ox + 170} ${oy}H${ox}L${n1(ex)} ${n1(ey)}"/>`,
    `<path d="M${ox + 34} ${oy}A34 34 0 0 0 ${n1(ax)} ${n1(ay)}"/>`,
    label({ x: mx + 12, y: my + 6 }, f.deg === "?" ? "?" : `${formatSize(f.deg)}°`),
  ].join("")
}

/** The picture and its text alternative, or null for anything not a valid figure. */
export function renderFigure(input: unknown): FigureRender | null {
  const parsed = figureSchema.safeParse(input)

  if (!parsed.success) {
    return null
  }

  const alt = figureAlt(parsed.data)

  return {
    svg: `<svg class="figsvg" viewBox="0 0 240 140" role="img" aria-label="${escapeText(alt)}">${shapes(parsed.data)}</svg>`,
    alt,
    caption: CAPTION,
  }
}

/** Markup safe to inject: built only from validated numbers. */
export function figureHtml(input: unknown): string | null {
  const out = renderFigure(input)

  return out === null
    ? null
    : `<figure class="fig">${out.svg}<figcaption>${out.caption}</figcaption></figure>`
}

export interface FigureProblem {
  readonly rule: "invalid_figure" | "figure_mismatch"
  readonly detail: string
}

/** The answer a recognised prompt asks for, or null when the prompt is not one. */
export function expectedAnswer(prompt: string, f: Figure): string | null {
  const p = prompt.toLowerCase()

  if (f.kind === "rect" && /\barea\b/u.test(p) && !/\bperimeter\b/u.test(p)) {
    return `${formatSize(f.w * f.h)} cm²`
  }

  if (f.kind === "rect" && /\bperimeter\b/u.test(p) && !/\barea\b/u.test(p)) {
    return `${formatSize(2 * (f.w + f.h))} cm`
  }

  if (f.kind === "triangle" && p.includes("third angle")) {
    return `${formatSize(180 - f.a - f.b)}°`
  }

  if (f.kind === "circle" && p.includes("diameter")) {
    return `${formatSize(2 * f.r)} cm`
  }

  return null
}

const normalise = (s: string): string =>
  s.trim().replace(/\s+/gu, " ").toLowerCase().replace("cm2", "cm²")

export function figureProblem(question: {
  prompt: string
  choices: ReadonlyArray<{ label: string; isCorrect: boolean }>
  figure: unknown
}): FigureProblem | null {
  if (question.figure === undefined || question.figure === null) {
    return null
  }

  const parsed = figureSchema.safeParse(question.figure)

  if (!parsed.success) {
    return {
      rule: "invalid_figure",
      detail:
        "The figure sizes do not work. Sizes must be above zero, and the two angles of a triangle must add up to less than 180.",
    }
  }

  const f = parsed.data
  const want = expectedAnswer(question.prompt, f)

  if (want !== null) {
    const marked = question.choices
      .filter((c) => c.isCorrect)
      .map((c) => normalise(c.label))

    return marked.includes(normalise(want))
      ? null
      : {
          rule: "figure_mismatch",
          detail: `The marked answer does not match the figure. It should be ${want}.`,
        }
  }

  if (f.kind === "triangle") {
    const known = new Set([f.a, f.b, 180])
    const quoted = [...question.prompt.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*°/gu)]

    if (quoted.some((m) => !known.has(Number(m[1])))) {
      return {
        rule: "figure_mismatch",
        detail: "The angles in the question text do not match the figure.",
      }
    }
  }

  return null
}
