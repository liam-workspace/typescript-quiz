import { cleanup, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import * as mediaApi from "../lib/media-api.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { UploadTicketScreen } from "./_shell.media.js"

vi.mock("../lib/media-api.js", async (original) => ({
  ...(await original<typeof mediaApi>()),
  getUploadTicket: vi.fn(),
  uploadMedia: vi.fn(),
}))

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})
const pending = (over: object = {}) =>
  ({
    id: "t1",
    kind: "audio",
    mimeType: "audio/mpeg",
    status: "pending",
    expiresAt: new Date(Date.now() + 600_000).toISOString(),
    usedAt: null,
    media: null,
    ...over,
  }) as never

describe("the browser upload page", () => {
  it("sends the file with the ticket id and then says it is done", async () => {
    vi.mocked(mediaApi.getUploadTicket).mockResolvedValue(pending())
    vi.mocked(mediaApi.uploadMedia).mockResolvedValue({
      id: "m1",
      kind: "audio",
      filename: "abc.mp3",
      originalName: "farm.mp3",
      duplicate: false,
    } as never)
    renderWithRouter(<UploadTicketScreen ticketId="t1" />, "/media")

    await userEvent.upload(
      await screen.findByLabelText("Choose a file to upload"),
      new File(["x"], "farm.mp3", { type: "audio/mpeg" }),
    )

    await waitFor(() =>
      expect(mediaApi.uploadMedia).toHaveBeenCalledWith({
        file: expect.any(File) as File,
        kind: "audio",
        ticketId: "t1",
      }),
    )
    expect(await screen.findByText("Uploaded")).toBeInTheDocument()
  })

  it("refuses a picture for a recording ticket before sending", async () => {
    vi.mocked(mediaApi.getUploadTicket).mockResolvedValue(pending())
    renderWithRouter(<UploadTicketScreen ticketId="t1" />, "/media")

    await userEvent.upload(
      await screen.findByLabelText("Choose a file to upload"),
      new File(["x"], "p.png", { type: "image/png" }),
    )

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This upload expects a recording (MP3 or WAV).",
    )
    expect(mediaApi.uploadMedia).not.toHaveBeenCalled()
  })

  it("a ticket that expires between opening the page and sending says expired", async () => {
    vi.mocked(mediaApi.getUploadTicket).mockResolvedValue(pending())
    vi.mocked(mediaApi.uploadMedia).mockRejectedValue(
      new mediaApi.UploadFailure(
        410,
        "upload_ticket_expired",
        "This upload ticket has expired.",
      ),
    )
    renderWithRouter(<UploadTicketScreen ticketId="t1" />, "/media")

    await userEvent.upload(
      await screen.findByLabelText("Choose a file to upload"),
      new File(["x"], "farm.mp3", { type: "audio/mpeg" }),
    )

    expect(
      await screen.findByText("This upload link has expired"),
    ).toBeInTheDocument()
  })

  it("a ticket another admin made, and an unknown one, are said plainly", async () => {
    vi.mocked(mediaApi.getUploadTicket).mockResolvedValueOnce(pending())
    vi.mocked(mediaApi.uploadMedia).mockRejectedValueOnce(
      new mediaApi.UploadFailure(
        403,
        "upload_ticket_not_yours",
        "This upload ticket belongs to another admin.",
      ),
    )
    renderWithRouter(<UploadTicketScreen ticketId="t1" />, "/media")
    await userEvent.upload(
      await screen.findByLabelText("Choose a file to upload"),
      new File(["x"], "farm.mp3", { type: "audio/mpeg" }),
    )
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This upload link was made by another admin. Sign in as the admin who asked Claude.",
    )

    cleanup()
    vi.mocked(mediaApi.getUploadTicket).mockRejectedValueOnce(new Error("404"))
    renderWithRouter(<UploadTicketScreen ticketId="gone" />, "/media")
    expect(
      await screen.findByText("That upload link isn't here"),
    ).toBeInTheDocument()
  })

  it("a valid ticket never shows the expired state, not even for one render", async () => {
    vi.mocked(mediaApi.getUploadTicket).mockResolvedValue(pending())
    const seen: string[] = []
    const watch = new MutationObserver(() => {
      seen.push(document.body.textContent)
    })

    watch.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    })
    renderWithRouter(<UploadTicketScreen ticketId="t1" />, "/media")
    await screen.findByLabelText("Choose a file to upload")
    watch.disconnect()

    expect(seen.length).toBeGreaterThan(0)
    expect(seen.filter((text) => text.includes("has expired"))).toEqual([])
  })

  it("an already used ticket shows the used state without a drop zone", async () => {
    vi.mocked(mediaApi.getUploadTicket).mockResolvedValue(
      pending({
        status: "used",
        usedAt: "2026-12-02T10:01:00Z",
        media: { id: "m", filename: "abc.mp3", originalName: "farm.mp3" },
      }),
    )
    renderWithRouter(<UploadTicketScreen ticketId="t1" />, "/media")

    expect(
      await screen.findByText("This upload link was already used"),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText("Choose a file to upload")).toBeNull()
  })
})
