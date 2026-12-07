import type { UploadTicketStatus } from "@pp/common"
import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { Icon } from "./Icon.js"
import { UploadDrop } from "./UploadDrop.js"

export interface UploadTicketViewProps {
  readonly ticket: UploadTicketStatus
  readonly secondsLeft: number
  readonly busy: boolean
  readonly error: string | null
  /** The file name once this page has uploaded it. */
  readonly done: string | null
  readonly onFile: (file: File) => void
}

const clock = (s: number): string =>
  `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`

const state = (icon: "clock" | "check", title: string, text: ReactNode) => (
  <div className="card empty">
    <span className="ticon">
      <Icon name={icon} size="lg" />
    </span>
    <p className="h2">{title}</p>
    <p className="sub">{text}</p>
    <Link className="btn" to="/media">
      {icon === "check" ? "See it in media" : "Go to media"}
    </Link>
  </div>
)

export function UploadTicketView({
  ticket,
  secondsLeft,
  busy,
  error,
  done,
  onFile,
}: UploadTicketViewProps) {
  const label =
    ticket.kind === "audio"
      ? "Recording (MP3 or WAV)"
      : "Picture (PNG, JPEG or WebP)"
  const expired =
    ticket.status === "expired" ||
    (ticket.status === "pending" && secondsLeft === 0 && !busy && done === null)
  let body: ReactNode = null

  if (done !== null) {
    body = state(
      "check",
      "Uploaded",
      <>
        Claude can now use <strong className="break">{done}</strong>. Return to
        your chat.
      </>,
    )
  } else if (ticket.status === "used") {
    body = state(
      "clock",
      "This upload link was already used",
      <>
        Each link accepts one file. Ask Claude for a new one.
        {ticket.media ? (
          <>
            <br />
            <strong className="break">
              {ticket.media.originalName ?? ticket.media.filename}
            </strong>
          </>
        ) : null}
      </>,
    )
  } else if (expired) {
    body = state(
      "clock",
      "This upload link has expired",
      "Links last 10 minutes. Ask Claude for a new one.",
    )
  } else {
    body = (
      <>
        <div className="card">
          <dl className="kv">
            <dt>Asked by</dt>
            <dd>Claude, signed in as you</dd>
            <dt>File type</dt>
            <dd>{label}</dd>
            <dt>Expires in</dt>
            <dd>
              <span className="mono">{clock(secondsLeft)}</span> · works once
            </dd>
          </dl>
        </div>
        <UploadDrop busy={busy} error={error} onFile={onFile} />
      </>
    )
  }

  return (
    <div className="wrap narrow stack lg">
      <div className="pagehead">
        <div className="grow">
          <h1 className="title" tabIndex={-1} data-title>
            Upload for Claude
          </h1>
          <p className="sub">Claude asked for a file. Choose it here.</p>
        </div>
      </div>
      {body}
    </div>
  )
}
