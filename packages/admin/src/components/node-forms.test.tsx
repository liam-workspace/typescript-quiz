import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { GroupForm } from "./GroupForm.js"
import { MediaPicker } from "./MediaPicker.js"
import { SectionForm } from "./SectionForm.js"
import { UploadDrop } from "./UploadDrop.js"

afterEach(cleanup)

const section = {
  title: "Listening",
  type: "listening" as const,
  minutes: "8",
  forward: true,
  change: false,
  maxPlays: "1",
  instructions: "Each recording plays one time.",
}

describe("SectionForm", () => {
  it("offers the six types including Geometry, and the plays field only for listening", () => {
    const { rerender } = render(
      <SectionForm
        value={section}
        onChange={vi.fn()}
        onSave={vi.fn()}
        onRemove={vi.fn()}
        busy={false}
        problems={[]}
        quizMinutes={8}
      />,
    )

    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Listening",
      "Reading",
      "Vocabulary",
      "Grammar",
      "Math",
      "Geometry",
    ])
    expect(screen.getByLabelText("Plays per recording")).toHaveValue(1)
    expect(
      screen.getByText(
        "The quiz total is the sum of its sections: 8 minutes now.",
      ),
    ).toBeInTheDocument()
    rerender(
      <SectionForm
        value={{ ...section, type: "geometry" }}
        onChange={vi.fn()}
        onSave={vi.fn()}
        onRemove={vi.fn()}
        busy={false}
        problems={[]}
        quizMinutes={8}
      />,
    )
    expect(screen.queryByLabelText("Plays per recording")).toBeNull()
  })

  it("reports edits and shows the problems in an alert", async () => {
    const onChange = vi.fn()

    render(
      <SectionForm
        value={section}
        onChange={onChange}
        onSave={vi.fn()}
        onRemove={vi.fn()}
        busy={false}
        problems={[{ field: "title", message: "Enter a section title." }]}
        quizMinutes={8}
      />,
    )

    await userEvent.type(screen.getByLabelText("Section title"), "!")
    expect(onChange).toHaveBeenLastCalledWith({
      ...section,
      title: "Listening!",
    })
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter a section title.",
    )
  })
})

describe("GroupForm", () => {
  const value = {
    kind: "audio" as const,
    title: "",
    bodyText: "",
    mediaFilename: "farm.mp3",
    maxPlays: "",
  }

  it("names the chosen file, and shows the plays only for a recording, with the section's limit as the placeholder", () => {
    render(
      <GroupForm
        value={value}
        onChange={vi.fn()}
        onSave={vi.fn()}
        onRemove={vi.fn()}
        onPickMedia={vi.fn()}
        busy={false}
        problems={[]}
        sectionMaxPlays={2}
        questionCount={3}
      />,
    )

    expect(screen.getByText("farm.mp3")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Change" })).toBeInTheDocument()
    expect(screen.getByLabelText("Plays for this recording")).toHaveAttribute(
      "placeholder",
      "Same as section (2)",
    )
    expect(screen.getByText("3 questions in this group.")).toBeInTheDocument()
  })

  it("asks to choose a file when none is chosen, and changing the kind clears it", async () => {
    const onChange = vi.fn()
    const onPickMedia = vi.fn()

    render(
      <GroupForm
        value={{ ...value, mediaFilename: "" }}
        onChange={onChange}
        onSave={vi.fn()}
        onRemove={vi.fn()}
        onPickMedia={onPickMedia}
        busy={false}
        problems={[]}
        sectionMaxPlays={null}
        questionCount={0}
      />,
    )

    expect(screen.getByText("Nothing chosen")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Choose" }))
    expect(onPickMedia).toHaveBeenCalled()
    await userEvent.selectOptions(
      screen.getByLabelText("Material shown with these questions"),
      "passage",
    )
    expect(onChange).toHaveBeenLastCalledWith({
      ...value,
      mediaFilename: "",
      kind: "passage",
    })
  })
})

describe("MediaPicker", () => {
  const items = [
    {
      id: "m1",
      kind: "audio" as const,
      filename: "abc.mp3",
      originalName: "farm-trip.mp3",
      mimeType: "audio/mpeg",
      byteSize: 268_000,
      checksum: "x",
      createdAt: "2026-11-01T00:00:00Z",
      usedBy: 1,
    },
  ]

  it("lists files by their readable name and picks by filename", async () => {
    const onPick = vi.fn()

    render(
      <MediaPicker
        items={items}
        kind="audio"
        onPick={onPick}
        onUploadFile={vi.fn()}
        busy={false}
      />,
    )

    await userEvent.click(
      screen.getByRole("button", { name: /farm-trip\.mp3/ }),
    )
    expect(onPick).toHaveBeenCalledWith("abc.mp3")
  })

  it("says so when the library has nothing of that kind", () => {
    render(
      <MediaPicker
        items={[]}
        kind="image"
        onPick={vi.fn()}
        onUploadFile={vi.fn()}
        busy={false}
      />,
    )

    expect(
      screen.getByText("No pictures yet. Upload one below."),
    ).toBeInTheDocument()
  })
})

describe("UploadDrop", () => {
  it("hands over the chosen file, shows an error, and disables while busy", async () => {
    const onFile = vi.fn()
    const { rerender } = render(
      <UploadDrop busy={false} error={null} onFile={onFile} />,
    )
    const file = new File(["x"], "a.mp3", { type: "audio/mpeg" })

    await userEvent.upload(
      screen.getByLabelText("Choose a file to upload"),
      file,
    )
    expect(onFile).toHaveBeenCalledWith(file)
    expect(
      screen.getByText("MP3, WAV, PNG, JPEG or WebP, up to 20 MB"),
    ).toBeInTheDocument()

    rerender(
      <UploadDrop
        busy
        error="a.gif is not a supported type."
        onFile={onFile}
      />,
    )
    expect(screen.getByRole("alert")).toHaveTextContent(
      "a.gif is not a supported type.",
    )
    expect(screen.getByLabelText("Choose a file to upload")).toBeDisabled()
  })
})
