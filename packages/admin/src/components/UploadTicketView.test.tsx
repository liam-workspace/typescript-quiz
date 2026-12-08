import { cleanup, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { UploadTicketView } from "./UploadTicketView.js"

afterEach(cleanup)
const ticket = (over: object = {}) =>
  ({
    id: "t1",
    kind: "audio",
    mimeType: "audio/mpeg",
    status: "pending",
    expiresAt: "2026-12-02T10:10:00Z",
    usedAt: null,
    media: null,
    ...over,
  }) as never
const props = {
  secondsLeft: 540,
  busy: false,
  error: null,
  done: null,
  onFile: vi.fn(),
}

describe("UploadTicketView", () => {
  it("pending: says who asked, what to send, how long is left, and takes a file", async () => {
    const onFile = vi.fn()

    renderWithRouter(
      <UploadTicketView ticket={ticket()} {...props} onFile={onFile} />,
      "/media",
    )

    expect(
      await screen.findByRole("heading", { name: "Upload for Claude" }),
    ).toBeInTheDocument()
    expect(screen.getByText("Claude, signed in as you")).toBeInTheDocument()
    expect(screen.getByText("Recording (MP3 or WAV)")).toBeInTheDocument()
    expect(screen.getByText(/09:00/)).toBeInTheDocument()
    expect(screen.getByText(/works once/)).toBeInTheDocument()
    await userEvent.upload(
      screen.getByLabelText("Choose a file to upload"),
      new File(["x"], "a.mp3", { type: "audio/mpeg" }),
    )
    expect(onFile).toHaveBeenCalled()
  })

  it("an image ticket asks for a picture", async () => {
    renderWithRouter(
      <UploadTicketView
        ticket={ticket({ kind: "image", mimeType: "image/png" })}
        {...props}
      />,
      "/media",
    )

    expect(
      await screen.findByText("Picture (PNG, JPEG or WebP)"),
    ).toBeInTheDocument()
  })

  it("expired: says so and how to get a new link, with no drop zone", async () => {
    renderWithRouter(
      <UploadTicketView
        ticket={ticket({ status: "expired" })}
        {...props}
        secondsLeft={0}
      />,
      "/media",
    )

    expect(
      await screen.findByText("This upload link has expired"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("Links last 10 minutes. Ask Claude for a new one."),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText("Choose a file to upload")).toBeNull()
  })

  it("running out of time while the page is open also reads as expired", async () => {
    renderWithRouter(
      <UploadTicketView ticket={ticket()} {...props} secondsLeft={0} />,
      "/media",
    )

    expect(
      await screen.findByText("This upload link has expired"),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText("Choose a file to upload")).toBeNull()
  })

  it("running out of time during an upload does not replace the upload", async () => {
    renderWithRouter(
      <UploadTicketView ticket={ticket()} {...props} busy secondsLeft={0} />,
      "/media",
    )

    expect(await screen.findByText("Uploading…")).toBeInTheDocument()
    expect(screen.queryByText("This upload link has expired")).toBeNull()
  })

  it("used: says so, and names the file it produced", async () => {
    renderWithRouter(
      <UploadTicketView
        ticket={ticket({
          status: "used",
          usedAt: "2026-12-02T10:01:00Z",
          media: { id: "m", filename: "abc.mp3", originalName: "farm.mp3" },
        })}
        {...props}
      />,
      "/media",
    )

    expect(
      await screen.findByText("This upload link was already used"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("Each link accepts one file. Ask Claude for a new one."),
    ).toBeInTheDocument()
    expect(screen.getByText("farm.mp3")).toBeInTheDocument()
  })

  it("done: tells the admin to go back to the chat", async () => {
    renderWithRouter(
      <UploadTicketView ticket={ticket()} {...props} done="farm.mp3" />,
      "/media",
    )

    expect(await screen.findByText("Uploaded")).toBeInTheDocument()
    expect(screen.getByText(/Claude can now use/)).toHaveTextContent("farm.mp3")
    expect(
      screen.getByRole("link", { name: "See it in media" }),
    ).toBeInTheDocument()
  })
})
