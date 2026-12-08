import { Icon } from "./Icon.js"

export interface UploadDropProps {
  readonly busy: boolean
  readonly error: string | null
  readonly onFile: (file: File) => void
}

/** A drop zone and a file button. The drop and the button hand over the same thing: one File. */
export function UploadDrop({ busy, error, onFile }: UploadDropProps) {
  return (
    <div className="stack">
      <div
        className="drop"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault()

          const file = event.dataTransfer.files.item(0)

          if (file && !busy) {
            onFile(file)
          }
        }}
      >
        <Icon name="upload" size="lg" />
        <strong>Drop a file here</strong>
        <label className="btn filebtn">
          Choose file
          <input
            type="file"
            accept=".mp3,.wav,.png,.jpg,.jpeg,.webp"
            aria-label="Choose a file to upload"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0]

              if (file) {
                onFile(file)
              }
            }}
          />
        </label>
        <span className="hint">MP3, WAV, PNG, JPEG or WebP, up to 20 MB</span>
      </div>
      <div role={error ? "alert" : "status"}>
        {busy ? <p className="meta">Uploading…</p> : null}
        {error ? (
          <p className="notice bad">
            <Icon name="alert" />
            <span>{error}</span>
          </p>
        ) : null}
      </div>
    </div>
  )
}
