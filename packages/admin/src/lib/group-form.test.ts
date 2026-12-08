import { describe, expect, it } from "vitest"
import {
  checkGroupForm,
  formFromGroup,
  settledGroup,
  toStimulus,
  type GroupFormValue,
} from "./group-form.js"

const blank: GroupFormValue = {
  kind: "none",
  title: "",
  bodyText: "",
  mediaFilename: "",
  maxPlays: "",
}

describe("group form", () => {
  it("reads a group's stimulus, and none as none", () => {
    expect(
      formFromGroup({ id: "g", ordinal: 1, questions: [], stimulus: null }),
    ).toEqual(blank)
    expect(
      formFromGroup({
        id: "g",
        ordinal: 1,
        questions: [],
        stimulus: {
          id: "s",
          type: "audio",
          title: null,
          bodyText: null,
          mediaFilename: "a.mp3",
          mediaKind: "audio",
          imageSvg: null,
          maxPlays: 1,
          allowPause: null,
          allowSeek: null,
        },
      }),
    ).toMatchObject({ kind: "audio", mediaFilename: "a.mp3", maxPlays: "1" })
  })

  it.each([
    [{ ...blank, kind: "audio" }, "Choose a recording."],
    [{ ...blank, kind: "image" }, "Choose a picture."],
    [{ ...blank, kind: "passage", bodyText: " " }, "Enter the passage."],
    [{ ...blank, kind: "mixed", bodyText: "x" }, "Choose a picture."],
    [
      { ...blank, kind: "audio", mediaFilename: "a.mp3", maxPlays: "3" },
      "This recording can have at most 2 plays, the section limit.",
    ],
  ] as const)("refuses %j", (form, message) => {
    expect(checkGroupForm(form, 2).map((p) => p.message)).toContain(message)
  })

  it("accepts a stricter or equal cap and an uncapped section", () => {
    expect(
      checkGroupForm(
        { ...blank, kind: "audio", mediaFilename: "a.mp3", maxPlays: "1" },
        2,
      ),
    ).toEqual([])
    expect(
      checkGroupForm(
        { ...blank, kind: "audio", mediaFilename: "a.mp3", maxPlays: "2" },
        2,
      ),
    ).toEqual([])
    expect(
      checkGroupForm(
        { ...blank, kind: "audio", mediaFilename: "a.mp3", maxPlays: "9" },
        null,
      ),
    ).toEqual([])
  })

  it("builds the stimulus the API takes, and null for none", () => {
    expect(toStimulus(blank)).toBeNull()
    expect(
      toStimulus({
        kind: "audio",
        title: "",
        bodyText: "",
        mediaFilename: "a.mp3",
        maxPlays: "1",
      }),
    ).toEqual({ type: "audio", mediaFilename: "a.mp3", maxPlays: 1 })
    expect(
      toStimulus({
        kind: "passage",
        title: "The Garden",
        bodyText: "Beans.",
        mediaFilename: "",
        maxPlays: "",
      }),
    ).toEqual({ type: "passage", title: "The Garden", bodyText: "Beans." })
    expect(
      toStimulus({
        kind: "mixed",
        title: "",
        bodyText: "Look.",
        mediaFilename: "p.png",
        maxPlays: "",
      }),
    ).toEqual({ type: "mixed", bodyText: "Look.", mediaFilename: "p.png" })
  })

  it("reads as saved with only what the stimulus keeps", () => {
    expect(
      settledGroup({
        kind: "audio",
        title: " T ",
        bodyText: "left over",
        mediaFilename: "a.mp3",
        maxPlays: " 1",
      }),
    ).toEqual({
      kind: "audio",
      title: "T",
      bodyText: "",
      mediaFilename: "a.mp3",
      maxPlays: "1",
    })
    expect(settledGroup({ ...blank, title: "ignored" })).toEqual(blank)
  })
})
