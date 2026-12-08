import type {
  SectionType,
  UpdateSectionInput,
  VersionSection,
} from "@pp/common"
import type { FormProblem } from "./question-form.js"

export interface SectionFormValue {
  title: string
  type: SectionType
  minutes: string
  forward: boolean
  change: boolean
  maxPlays: string
  instructions: string
}

export const SECTION_TYPES: ReadonlyArray<readonly [SectionType, string]> = [
  ["listening", "Listening"],
  ["reading", "Reading"],
  ["vocabulary", "Vocabulary"],
  ["grammar", "Grammar"],
  ["math", "Math"],
  ["geometry", "Geometry"],
]

export const formFromSection = (s: VersionSection): SectionFormValue => ({
  title: s.title,
  type: s.type,
  minutes: String(Math.round((s.durationSeconds / 60) * 100) / 100),
  forward: s.navigation === "forward_only",
  change: s.allowAnswerChange,
  maxPlays:
    s.playback?.maxPlays === undefined || s.playback.maxPlays === null
      ? ""
      : String(s.playback.maxPlays),
  instructions: s.instructions.join("\n"),
})

export function checkSectionForm(f: SectionFormValue): FormProblem[] {
  const out: FormProblem[] = []

  if (f.title.trim() === "") {
    out.push({ field: "title", message: "Enter a section title." })
  }

  if (!(Number(f.minutes) >= 1)) {
    out.push({
      field: "minutes",
      message: "The time limit must be at least 1 minute.",
    })
  }

  if (
    f.type === "listening" &&
    f.maxPlays.trim() !== "" &&
    !(Number.isInteger(Number(f.maxPlays)) && Number(f.maxPlays) >= 1)
  ) {
    out.push({
      field: "maxPlays",
      message: "Plays must be 1 or more, or empty for no limit.",
    })
  }

  return out
}

const lines = (text: string): string[] =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)

/** Only what differs from the saved section, in the units the API takes. */
export function toSectionChanges(
  f: SectionFormValue,
  original: VersionSection,
): UpdateSectionInput {
  const out: UpdateSectionInput = {}
  const seconds = Math.round(Number(f.minutes) * 60)

  if (f.title.trim() !== original.title) {
    out.title = f.title.trim()
  }

  if (f.type !== original.type) {
    out.type = f.type
  }

  if (seconds !== original.durationSeconds) {
    out.durationSeconds = seconds
  }

  if (f.forward !== (original.navigation === "forward_only")) {
    out.navigation = f.forward ? "forward_only" : "free"
  }

  if (f.change !== original.allowAnswerChange) {
    out.allowAnswerChange = f.change
  }

  const instructions = lines(f.instructions)

  if (JSON.stringify(instructions) !== JSON.stringify(original.instructions)) {
    out.instructions = instructions
  }

  if (f.type === "listening") {
    const maxPlays = f.maxPlays.trim() === "" ? null : Number(f.maxPlays)

    if (
      maxPlays !== (original.playback?.maxPlays ?? null) ||
      original.playback === null
    ) {
      out.playback = {
        maxPlays,
        allowPause: original.playback?.allowPause ?? false,
        allowSeek: original.playback?.allowSeek ?? false,
      }
    }
  }

  return out
}

/** The form as it reads once saved: what the server keeps is trimmed and in canonical units. */
export const settledSection = (f: SectionFormValue): SectionFormValue => ({
  ...f,
  title: f.title.trim(),
  minutes: String(Math.round(Number(f.minutes) * 100) / 100),
  maxPlays: f.maxPlays.trim(),
  instructions: lines(f.instructions).join("\n"),
})
