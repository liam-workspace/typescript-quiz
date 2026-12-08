import { describe, expect, it } from "vitest"
import { versionDetail } from "../test/fixtures.js"
import {
  checkSectionForm,
  formFromSection,
  settledSection,
  toSectionChanges,
} from "./section-form.js"

const section = () => versionDetail().sections[0]

describe("section form", () => {
  it("shows minutes, rules and instructions as the prototype does", () => {
    expect(formFromSection(section())).toEqual({
      title: "Geometry",
      type: "geometry",
      minutes: "10",
      forward: false,
      change: true,
      maxPlays: "",
      instructions: "You can move between questions.",
    })
  })

  it("checks the title, the time and the plays", () => {
    const f = formFromSection(section())

    expect(checkSectionForm({ ...f, title: " " })).toEqual([
      { field: "title", message: "Enter a section title." },
    ])
    expect(checkSectionForm({ ...f, minutes: "0" })).toEqual([
      {
        field: "minutes",
        message: "The time limit must be at least 1 minute.",
      },
    ])
    expect(
      checkSectionForm({ ...f, type: "listening", maxPlays: "0" })[0].message,
    ).toBe("Plays must be 1 or more, or empty for no limit.")
    expect(
      checkSectionForm({ ...f, type: "listening", maxPlays: "2" }),
    ).toEqual([])
  })

  it("sends only what changed, in seconds, with instructions trimmed", () => {
    const f = formFromSection(section())

    expect(toSectionChanges(f, section())).toEqual({})
    expect(
      toSectionChanges(
        {
          ...f,
          title: "Shapes",
          minutes: "12",
          forward: true,
          instructions: "One.\n\n  Two. \n",
        },
        section(),
      ),
    ).toEqual({
      title: "Shapes",
      durationSeconds: 720,
      navigation: "forward_only",
      instructions: ["One.", "Two."],
    })
  })

  it("a listening section's plays become playback, keeping pause and seek as they were", () => {
    const original = {
      ...section(),
      type: "listening" as const,
      playback: { maxPlays: 1, allowPause: false, allowSeek: false },
    }
    const f = formFromSection(original)

    expect(f.maxPlays).toBe("1")
    expect(toSectionChanges({ ...f, maxPlays: "" }, original)).toEqual({
      playback: { maxPlays: null, allowPause: false, allowSeek: false },
    })
    expect(toSectionChanges(f, original)).toEqual({})
  })

  it("reads as saved once trimmed, so a saved form is not left looking unsaved", () => {
    const f = formFromSection(section())

    expect(
      settledSection({
        ...f,
        title: " Shapes ",
        minutes: "12.0",
        maxPlays: " 2 ",
        instructions: "One.\n\n  Two. \n",
      }),
    ).toEqual({
      ...f,
      title: "Shapes",
      minutes: "12",
      maxPlays: "2",
      instructions: "One.\nTwo.",
    })
  })
})
