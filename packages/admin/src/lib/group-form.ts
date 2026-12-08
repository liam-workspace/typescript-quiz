import type { StimulusInput, VersionGroup } from "@pp/common"
import type { FormProblem } from "./question-form.js"

export interface GroupFormValue {
  kind: "none" | "audio" | "passage" | "image" | "mixed"
  title: string
  bodyText: string
  mediaFilename: string
  maxPlays: string
}

export const formFromGroup = (g: VersionGroup): GroupFormValue => ({
  kind: g.stimulus?.type ?? "none",
  title: g.stimulus?.title ?? "",
  bodyText: g.stimulus?.bodyText ?? "",
  mediaFilename: g.stimulus?.mediaFilename ?? "",
  maxPlays:
    g.stimulus?.maxPlays === undefined || g.stimulus.maxPlays === null
      ? ""
      : String(g.stimulus.maxPlays),
})

export function checkGroupForm(
  f: GroupFormValue,
  sectionMaxPlays: number | null,
): FormProblem[] {
  const out: FormProblem[] = []
  const plural = (n: number) => `${n} ${n === 1 ? "play" : "plays"}`

  if (f.kind === "audio" && f.mediaFilename === "") {
    out.push({ field: "media", message: "Choose a recording." })
  }

  if ((f.kind === "image" || f.kind === "mixed") && f.mediaFilename === "") {
    out.push({ field: "media", message: "Choose a picture." })
  }

  if (
    (f.kind === "passage" || f.kind === "mixed") &&
    f.bodyText.trim() === ""
  ) {
    out.push({ field: "bodyText", message: "Enter the passage." })
  }

  if (
    f.kind === "audio" &&
    sectionMaxPlays !== null &&
    f.maxPlays.trim() !== "" &&
    Number(f.maxPlays) > sectionMaxPlays
  ) {
    out.push({
      field: "maxPlays",
      message: `This recording can have at most ${plural(sectionMaxPlays)}, the section limit.`,
    })
  }

  return out
}

export function toStimulus(f: GroupFormValue): StimulusInput | null {
  if (f.kind === "none") {
    return null
  }

  return {
    type: f.kind,
    ...(f.title.trim() ? { title: f.title.trim() } : {}),
    ...(f.kind === "passage" || f.kind === "mixed"
      ? { bodyText: f.bodyText.trim() }
      : {}),
    ...(f.kind !== "passage" && f.mediaFilename
      ? { mediaFilename: f.mediaFilename }
      : {}),
    ...(f.kind === "audio" && f.maxPlays.trim() !== ""
      ? { maxPlays: Number(f.maxPlays) }
      : {}),
  }
}

/** The form as it reads once saved: only what the stimulus actually keeps. */
export function settledGroup(f: GroupFormValue): GroupFormValue {
  const stimulus = toStimulus(f)

  return {
    kind: stimulus?.type ?? "none",
    title: stimulus?.title ?? "",
    bodyText: stimulus?.bodyText ?? "",
    mediaFilename: stimulus?.mediaFilename ?? "",
    maxPlays: stimulus?.maxPlays === undefined ? "" : String(stimulus.maxPlays),
  }
}
