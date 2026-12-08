import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { MediaCard } from "./MediaCard.js"

afterEach(cleanup)
const audio = {
  id: "m1",
  kind: "audio" as const,
  filename: "abc.mp3",
  originalName: "library-book.mp3",
  mimeType: "audio/mpeg",
  byteSize: 212_000,
  checksum: "x",
  createdAt: "2026-11-01T10:00:00Z",
  usedBy: 2,
}

describe("MediaCard", () => {
  it("shows the readable name, the size, how often it is used, and plays", async () => {
    const onPlay = vi.fn()

    render(
      <MediaCard
        item={audio}
        playing={false}
        imageUrl={null}
        onPlay={onPlay}
        onCopy={vi.fn()}
      />,
    )

    expect(screen.getByText("library-book.mp3")).toBeInTheDocument()
    expect(screen.getByText(/207 KB/)).toBeInTheDocument()
    expect(screen.getByText("Used 2×")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Play" }))
    expect(onPlay).toHaveBeenCalledWith(audio)
  })

  it("falls back to the stored name, says Not used, and shows Playing while it plays", () => {
    render(
      <MediaCard
        item={{ ...audio, originalName: null, usedBy: 0 }}
        playing
        imageUrl={null}
        onPlay={vi.fn()}
        onCopy={vi.fn()}
      />,
    )

    expect(screen.getByText("abc.mp3")).toBeInTheDocument()
    expect(screen.getByText("Not used")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Playing" })).toHaveAttribute(
      "aria-pressed",
      "true",
    )
  })

  it("shows a picture with its name as the alternative, and copies the filename a cited file needs", async () => {
    const onCopy = vi.fn()

    render(
      <MediaCard
        item={{
          ...audio,
          kind: "image",
          filename: "p.png",
          originalName: "garden.png",
        }}
        playing={false}
        imageUrl="/api/media/p.png?exp=1&sig=2"
        onPlay={vi.fn()}
        onCopy={onCopy}
      />,
    )

    expect(screen.getByRole("img", { name: "garden.png" })).toHaveAttribute(
      "src",
      "/api/media/p.png?exp=1&sig=2",
    )
    await userEvent.click(
      screen.getByRole("button", { name: "Copy file name garden.png" }),
    )
    expect(onCopy).toHaveBeenCalledWith("p.png")
  })

  it("shows a placeholder, not a broken picture, while the preview is missing", () => {
    render(
      <MediaCard
        item={{ ...audio, kind: "image", filename: "p.png" }}
        playing={false}
        imageUrl={null}
        onPlay={vi.fn()}
        onCopy={vi.fn()}
      />,
    )

    expect(screen.queryByRole("img")).toBeNull()
  })
})
