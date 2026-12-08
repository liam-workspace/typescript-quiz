import type { AdminMediaItem } from "@pp/common"
import type { JSX } from "react"
import { Icon } from "./Icon.js"
import { UploadDrop } from "./UploadDrop.js"

export interface MediaPickerProps {
  readonly items: readonly AdminMediaItem[]
  readonly kind: "audio" | "image"
  readonly onPick: (filename: string) => void
  readonly onUploadFile: (file: File) => void
  readonly busy: boolean
  readonly uploadError?: string | null
}

export function MediaPicker({
  items,
  kind,
  onPick,
  onUploadFile,
  busy,
  uploadError = null,
}: MediaPickerProps): JSX.Element {
  const of = items.filter((item) => item.kind === kind)

  return (
    <div className="stack">
      {of.length === 0 ? (
        <p className="meta">
          {kind === "audio"
            ? "No recordings yet. Upload one below."
            : "No pictures yet. Upload one below."}
        </p>
      ) : null}
      {of.map((item) => (
        <button
          className="pickrow"
          type="button"
          key={item.id}
          onClick={() => onPick(item.filename)}
          style={{ background: "none", textAlign: "left" }}
        >
          <span className="ticon">
            <Icon name={kind === "audio" ? "headphones" : "image"} />
          </span>
          <span className="break grow">
            <strong>{item.originalName ?? item.filename}</strong>
            <br />
            <span className="meta">
              {Math.max(1, Math.round(item.byteSize / 1024))} KB
            </span>
          </span>
        </button>
      ))}
      <UploadDrop busy={busy} error={uploadError} onFile={onUploadFile} />
    </div>
  )
}
