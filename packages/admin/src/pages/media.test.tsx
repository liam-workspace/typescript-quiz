import { cleanup, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import * as mediaApi from "../lib/media-api.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { MediaLibraryScreen } from "./_shell.media.js"

vi.mock("../lib/media-api.js", async (original) => ({
  ...(await original<typeof mediaApi>()),
  listMedia: vi.fn(),
  previewUrl: vi.fn(),
  uploadMedia: vi.fn(),
}))

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})
const item = (over: object = {}) => ({
  id: "m1",
  kind: "audio",
  filename: "abc.mp3",
  originalName: "farm-trip.mp3",
  mimeType: "audio/mpeg",
  byteSize: 268_000,
  checksum: "x",
  createdAt: "2026-11-01T10:00:00Z",
  usedBy: 1,
  ...over,
})

describe("the media library", () => {
  it("lists files, filters by kind and searches names", async () => {
    vi.mocked(mediaApi.listMedia).mockResolvedValue({
      items: [item()],
      nextCursor: null,
    } as never)
    renderWithRouter(<MediaLibraryScreen />, "/media")

    expect(await screen.findByText("farm-trip.mp3")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Pictures" }))
    await waitFor(() =>
      expect(mediaApi.listMedia).toHaveBeenLastCalledWith(
        expect.objectContaining({ kind: "image" }),
      ),
    )
    await userEvent.type(screen.getByLabelText("Search file names"), "farm")
    await waitFor(() =>
      expect(mediaApi.listMedia).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "farm" }),
      ),
    )
  })

  it("says so when there is nothing, and offers the upload", async () => {
    vi.mocked(mediaApi.listMedia).mockResolvedValue({
      items: [],
      nextCursor: null,
    } as never)
    renderWithRouter(<MediaLibraryScreen />, "/media")

    expect(await screen.findByText("No files here")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Upload" })).toBeInTheDocument()
  })

  it("uploads a file, refreshes the list and says so; a refusal is shown, not sent", async () => {
    vi.mocked(mediaApi.listMedia).mockResolvedValue({
      items: [],
      nextCursor: null,
    } as never)
    vi.mocked(mediaApi.uploadMedia).mockResolvedValue({
      ...item({ id: "m2" }),
      duplicate: false,
    } as never)
    renderWithRouter(<MediaLibraryScreen />, "/media")

    await userEvent.click(await screen.findByRole("button", { name: "Upload" }))
    await userEvent
      .setup({ applyAccept: false })
      .upload(
        screen.getByLabelText("Choose a file to upload"),
        new File(["x"], "bad.gif"),
      )
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "bad.gif is not a supported type.",
    )
    expect(mediaApi.uploadMedia).not.toHaveBeenCalled()

    const before = vi.mocked(mediaApi.listMedia).mock.calls.length

    await userEvent.upload(
      screen.getByLabelText("Choose a file to upload"),
      new File(["x"], "farm.mp3", { type: "audio/mpeg" }),
    )
    await waitFor(() =>
      expect(mediaApi.uploadMedia).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "audio" }),
      ),
    )
    await waitFor(() =>
      expect(vi.mocked(mediaApi.listMedia).mock.calls.length).toBeGreaterThan(
        before,
      ),
    )
  })

  it("an oversize file is refused in words and sends nothing", async () => {
    vi.mocked(mediaApi.listMedia).mockResolvedValue({
      items: [],
      nextCursor: null,
    } as never)
    renderWithRouter(<MediaLibraryScreen />, "/media")

    await userEvent.click(await screen.findByRole("button", { name: "Upload" }))

    const big = new File(["x"], "big.mp3", { type: "audio/mpeg" })

    Object.defineProperty(big, "size", { value: 21 * 1024 * 1024 })
    await userEvent.upload(
      screen.getByLabelText("Choose a file to upload"),
      big,
    )
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "big.mp3 is larger than 20 MB.",
    )
    expect(mediaApi.uploadMedia).not.toHaveBeenCalled()
  })

  it("a duplicate refusal and a network failure are said plainly", async () => {
    vi.mocked(mediaApi.listMedia).mockResolvedValue({
      items: [],
      nextCursor: null,
    } as never)
    vi.mocked(mediaApi.uploadMedia).mockRejectedValueOnce(
      new mediaApi.UploadFailure(
        409,
        "duplicate_filename",
        "A media file with these exact bytes already exists.",
      ),
    )
    renderWithRouter(<MediaLibraryScreen />, "/media")

    await userEvent.click(await screen.findByRole("button", { name: "Upload" }))
    await userEvent.upload(
      screen.getByLabelText("Choose a file to upload"),
      new File(["x"], "farm.mp3", { type: "audio/mpeg" }),
    )
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This file is already in the library.",
    )

    vi.mocked(mediaApi.uploadMedia).mockRejectedValueOnce(
      new mediaApi.UploadFailure(
        0,
        "network",
        "The upload failed. Check your connection and choose the file again.",
      ),
    )
    await userEvent.upload(
      screen.getByLabelText("Choose a file to upload"),
      new File(["y"], "farm2.mp3", { type: "audio/mpeg" }),
    )
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The upload failed. Check your connection and choose the file again.",
    )
  })

  it("a picture gets its preview lazily and shows it", async () => {
    vi.mocked(mediaApi.listMedia).mockResolvedValue({
      items: [
        item({
          id: "i1",
          kind: "image",
          filename: "p.png",
          originalName: "garden.png",
        }),
      ],
      nextCursor: null,
    } as never)
    vi.mocked(mediaApi.previewUrl).mockResolvedValue({
      url: "/api/media/p.png?exp=1&sig=2",
      expiresAt: "x",
    })
    renderWithRouter(<MediaLibraryScreen />, "/media")

    expect(
      await screen.findByRole("img", { name: "garden.png" }),
    ).toHaveAttribute(
      "src",
      `${globalThis.location.origin}/api/media/p.png?exp=1&sig=2`,
    )
    expect(mediaApi.previewUrl).toHaveBeenCalledWith("i1")
  })

  it("a failed preview never breaks the grid", async () => {
    vi.mocked(mediaApi.listMedia).mockResolvedValue({
      items: [
        item({
          id: "i1",
          kind: "image",
          filename: "p.png",
          originalName: "garden.png",
        }),
        item(),
      ],
      nextCursor: null,
    } as never)
    vi.mocked(mediaApi.previewUrl).mockRejectedValue(new Error("down"))
    renderWithRouter(<MediaLibraryScreen />, "/media")

    expect(await screen.findByText("garden.png")).toBeInTheDocument()
    expect(screen.getByText("farm-trip.mp3")).toBeInTheDocument()
    await waitFor(() => expect(mediaApi.previewUrl).toHaveBeenCalled())
    expect(screen.queryByRole("img", { name: "garden.png" })).toBeNull()
  })

  it("never puts a preview address from another site into the page", async () => {
    vi.mocked(mediaApi.listMedia).mockResolvedValue({
      items: [
        item({
          id: "i1",
          kind: "image",
          filename: "p.png",
          originalName: "garden.png",
        }),
      ],
      nextCursor: null,
    } as never)
    vi.mocked(mediaApi.previewUrl).mockResolvedValue({
      url: "https://evil.example/x.png",
      expiresAt: "x",
    })
    renderWithRouter(<MediaLibraryScreen />, "/media")

    expect(await screen.findByText("garden.png")).toBeInTheDocument()
    await waitFor(() => expect(mediaApi.previewUrl).toHaveBeenCalled())
    expect(screen.queryByRole("img", { name: "garden.png" })).toBeNull()
  })

  it("a failed list says so and offers another try, not a false empty library", async () => {
    vi.mocked(mediaApi.listMedia).mockRejectedValueOnce(new Error("down"))
    vi.mocked(mediaApi.listMedia).mockResolvedValue({
      items: [item()],
      nextCursor: null,
    } as never)
    renderWithRouter(<MediaLibraryScreen />, "/media")

    expect(await screen.findByText("Could not load media")).toBeInTheDocument()
    expect(screen.queryByText("No files here")).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByText("farm-trip.mp3")).toBeInTheDocument()
  })
})
