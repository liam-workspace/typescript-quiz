import { z } from "zod"
import { figureProblem, figureSchema } from "../figure.js"

// Both a choice and a stimulus can carry inline <svg> markup rather than a
// filename (migrations 1005/1006) -- the source pictograms use
// `stroke="currentColor"`, which only resolves rendered straight into the
// DOM, and the runner does that with dangerouslySetInnerHTML.
//
// That makes THIS the one XSS-relevant boundary in the import pipeline, and
// it is checked with an ALLOWLIST, not a denylist: enumerating the small,
// deliberately inert vocabulary a decorative line-art icon actually needs
// (a handful of shape tags, a handful of geometry/style attributes) and
// rejecting anything outside it fails CLOSED on whatever was not
// anticipated -- <script>, <foreignObject>, <use>/<image> with a hostile
// href, any `on*` handler under any spelling or quoting. A denylist
// (reject known-bad substrings) fails OPEN the same way and was the
// earlier draft here; it is bypassable by construction, an allowlist is
// not.
const SVG_ALLOWED_TAGS = new Set([
  "svg",
  "g",
  "path",
  "circle",
  "ellipse",
  "rect",
  "line",
  "polyline",
  "polygon",
  "text",
])

const SVG_ALLOWED_ATTRS = new Set([
  "viewbox",
  "xmlns",
  "role",
  "aria-hidden",
  "fill",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "d",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "points",
  "transform",
  "width",
  "height",
  "font-size",
  "text-anchor",
])

// One left-to-right walk over the markup, written to tokenise the way an HTML
// parser does, so there is no second pass that can read the same characters
// differently (a regex over the whole string once took a real tag for the
// "value" of an attribute written in text content). Every position is a tag,
// an attribute name, a quoted or unquoted value, or text; anything that does
// not fit fails closed.
const SPACE = new Set([" ", "\t", "\n", "\f", "\r"])
const NAME_START = /[a-zA-Z]/u
const NAME_CHAR = /[-\w]/u
const ATTR_START = /[a-zA-Z_:]/u
const ATTR_CHAR = /[-\w:.]/u
// A character reference in a value can spell < > or open any numeric form.
const ENTITY_IN_VALUE = /&(?:#|lt|gt|quot|apos|amp)/iu

/** Reads an attribute value at `at`; returns the index after it, or -1. */
function skipValue(svg: string, at: number): number {
  const quote = svg[at]

  if (quote === '"' || quote === "'") {
    const end = svg.indexOf(quote, at + 1)

    if (end < 0) {
      return -1
    }

    const value = svg.slice(at + 1, end)

    if (/[<>\0]/u.test(value) || ENTITY_IN_VALUE.test(value)) {
      return -1
    }

    // Another attribute may follow only after whitespace, `/` or the end of the tag.
    const next = svg.charAt(end + 1)

    return SPACE.has(next) || next === "/" || next === ">" ? end + 1 : -1
  }

  let end = at

  while (
    end < svg.length &&
    !SPACE.has(svg[end]) &&
    !"\"'=<>`\0".includes(svg[end]) &&
    svg[end] !== ">"
  ) {
    end += 1
  }

  const value = svg.slice(at, end)

  return value === "" || ENTITY_IN_VALUE.test(value) ? -1 : end
}

/** Reads a start tag whose `<` is at `at`; returns the index after its `>`, or -1. */
function skipStartTag(svg: string, at: number): number {
  let i = at + 1

  while (i < svg.length && NAME_CHAR.test(svg[i])) {
    i += 1
  }

  if (!SVG_ALLOWED_TAGS.has(svg.slice(at + 1, i).toLowerCase())) {
    return -1
  }

  for (;;) {
    while (i < svg.length && (SPACE.has(svg[i]) || svg[i] === "/")) {
      i += 1
    }

    if (i >= svg.length) {
      return -1
    }

    if (svg[i] === ">") {
      return i + 1
    }

    if (!ATTR_START.test(svg[i])) {
      return -1
    }

    const nameAt = i

    while (i < svg.length && ATTR_CHAR.test(svg[i])) {
      i += 1
    }

    if (!SVG_ALLOWED_ATTRS.has(svg.slice(nameAt, i).toLowerCase())) {
      return -1
    }

    // The name must end at whitespace, `/`, `=` or `>`; anything else is not an attribute name.
    if (i >= svg.length || !(SPACE.has(svg[i]) || "/=>".includes(svg[i]))) {
      return -1
    }

    let after = i

    while (after < svg.length && SPACE.has(svg[after])) {
      after += 1
    }

    if (svg[after] === "=") {
      after += 1

      while (after < svg.length && SPACE.has(svg[after])) {
        after += 1
      }

      i = skipValue(svg, after)

      if (i < 0) {
        return -1
      }
    }
  }
}

/** Reads an end tag whose `</` is at `at`; returns the index after its `>`, or -1. */
function skipEndTag(svg: string, at: number): number {
  let i = at + 2

  while (i < svg.length && NAME_CHAR.test(svg[i])) {
    i += 1
  }

  if (!SVG_ALLOWED_TAGS.has(svg.slice(at + 2, i).toLowerCase())) {
    return -1
  }

  while (i < svg.length && SPACE.has(svg[i])) {
    i += 1
  }

  return svg[i] === ">" ? i + 1 : -1
}

export function isSafeInlineSvg(svg: string): boolean {
  let i = 0

  while (i < svg.length) {
    const char = svg[i]

    if (char === "\0") {
      return false
    }

    if (char !== "<") {
      i += 1
    } else {
      const next = svg.charAt(i + 1)

      if (NAME_START.test(next)) {
        i = skipStartTag(svg, i)
      } else if (next === "/" && NAME_START.test(svg.charAt(i + 2))) {
        i = skipEndTag(svg, i)
      } else {
        // `<` anywhere else: a comment, CDATA, a processing instruction, a doctype, or stray.
        return false
      }

      if (i < 0) {
        return false
      }
    }
  }

  return true
}

const svgImageSchema = z
  .string()
  .min(1)
  .max(20_000)
  .regex(/^\s*<svg[\s>]/iu, "must be an <svg> element")
  .refine(
    isSafeInlineSvg,
    "contains a tag or attribute outside the safe SVG allowlist",
  )

export const playbackSchema = z
  .object({
    maxPlays: z.number().int().positive().nullable(),
    allowPause: z.boolean(),
    allowSeek: z.boolean(),
  })
  .nullable()

export const SECTION_TYPES = [
  "listening",
  "reading",
  "vocabulary",
  "grammar",
  "math",
  "geometry",
] as const

export const sectionTypeSchema = z.enum(SECTION_TYPES)

export const contentBlockSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("text"), value: z.string() }),
  z.strictObject({
    kind: z.literal("math"),
    tex: z.string(),
    display: z.boolean(),
  }),
])

export type ContentBlock = z.infer<typeof contentBlockSchema>

export const testChoiceSchema = z.object({
  label: z.string().min(1),
  labelBlocks: z.array(contentBlockSchema).optional(),
  isCorrect: z.boolean(),
  // Inline <svg> for a picture choice (TOEFL Primary's listen_pick_picture)
  // -- see migration 1005 and svgImageSchema above.
  imageSvg: svgImageSchema.optional(),
})

/** The question fields, with no refinements so other schemas can extend it. */
export const questionBaseSchema = z.object({
  questionKey: z.string().min(1),
  prompt: z.string().min(1),
  promptBlocks: z.array(contentBlockSchema).optional(),
  type: z.enum(["single_choice", "multi_choice"]),
  points: z.number().int().positive(),
  tags: z.array(z.string().min(1)).optional(),
  choices: z
    .array(testChoiceSchema)
    .min(2, "a question needs at least 2 choices"),
  figure: figureSchema.optional(),
})

/** Why a question's correct-answer marks do not fit its type (empty = fine). */
export function choiceIssues(q: {
  type: "single_choice" | "multi_choice"
  choices: ReadonlyArray<{ isCorrect: boolean }>
}): string[] {
  const correct = q.choices.filter((c) => c.isCorrect).length

  if (q.type === "single_choice" && correct !== 1) {
    return [
      `a single_choice question needs exactly one correct choice, found ${correct}`,
    ]
  }

  if (q.type === "multi_choice" && correct < 1) {
    return ["a multi_choice question needs a correct choice"]
  }

  return []
}

const questionSchema = questionBaseSchema.superRefine((q, ctx) => {
  for (const message of choiceIssues(q)) {
    ctx.addIssue({ code: "custom", message })
  }

  const problem = figureProblem({
    prompt: q.prompt,
    choices: q.choices,
    figure: q.figure,
  })

  if (problem) {
    ctx.addIssue({ code: "custom", message: problem.detail, path: ["figure"] })
  }
})

// `.min(1)` on the three text fields, and no `.nullable()` on maxPlays, both
// keep ONE spelling of "absent". Export omits an empty column rather than
// emitting "", and omits an inherited cap rather than emitting null, so
// accepting either on import would make the round trip lossy. Note maxPlays
// here means "inherit the section default when absent" -- a different meaning
// from playbackSchema.maxPlays above, where null means "unlimited".
export const stimulusSchema = z.object({
  type: z.enum(["audio", "passage", "image", "mixed"]),
  title: z.string().min(1).optional(),
  bodyText: z.string().min(1).optional(),
  mediaFilename: z.string().min(1).optional(),
  // An `image` stimulus's alternative to mediaFilename -- inline <svg>,
  // for the same reason as choiceSchema.imageSvg (TOEFL Primary's
  // read_word_picture: a pictogram above the question, text choices below,
  // the mirror image of listen_pick_picture). See migration 1006.
  imageSvg: svgImageSchema.optional(),
  maxPlays: z.number().int().positive().optional(),
  allowPause: z.boolean().optional(),
  allowSeek: z.boolean().optional(),
})

const groupSchema = z.object({
  stimulus: stimulusSchema.optional(),
  questions: z.array(questionSchema).min(1),
})

/** A stimulus override may TIGHTEN the section default, never loosen it. */
export function playbackProblems(
  playback: z.infer<typeof playbackSchema>,
  st:
    | { maxPlays?: number; allowPause?: boolean; allowSeek?: boolean }
    | undefined,
): string[] {
  if (!st || !playback) {
    return []
  }

  const out: string[] = []

  if (
    st.maxPlays !== undefined &&
    playback.maxPlays !== null &&
    st.maxPlays > playback.maxPlays
  ) {
    out.push(
      `a stimulus may only tighten the section cap (${st.maxPlays} > ${playback.maxPlays})`,
    )
  }

  if (st.allowPause === true && !playback.allowPause) {
    out.push("a stimulus may only tighten allowPause")
  }

  if (st.allowSeek === true && !playback.allowSeek) {
    out.push("a stimulus may only tighten allowSeek")
  }

  return out
}

const sectionSchema = z
  .object({
    title: z.string().min(1),
    type: sectionTypeSchema,
    durationSeconds: z.number().int().positive(),
    navigation: z.enum(["free", "forward_only"]),
    allowAnswerChange: z.boolean(),
    playback: playbackSchema,
    instructions: z.array(z.string().min(1)).default([]),
    groups: z.array(groupSchema).min(1),
  })
  .superRefine((s, ctx) => {
    for (const g of s.groups) {
      for (const message of playbackProblems(s.playback, g.stimulus)) {
        ctx.addIssue({ code: "custom", message })
      }
    }
  })

export const testDocumentSchema = z
  .object({
    title: z.string().min(1),
    slug: z.string().min(1),
    level: z.enum(["primary-step-1", "primary-step-2"]).optional(),
    durationSeconds: z.number().int().positive(),
    sections: z.array(sectionSchema).min(1),
  })
  .superRefine((doc, ctx) => {
    const total = doc.sections.reduce((n, s) => n + s.durationSeconds, 0)

    if (total !== doc.durationSeconds) {
      ctx.addIssue({
        code: "custom",
        message: `sections total ${total}s but the test declares ${doc.durationSeconds}s`,
      })
    }
  })

export type TestDocument = z.infer<typeof testDocumentSchema>
