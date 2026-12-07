import type { AdminMediaItem } from "@pp/common"
import { createFileRoute } from "@tanstack/react-router"
import { type JSX, useEffect, useState } from "react"
import { ErrorState } from "../components/ErrorState.js"
import { Icon } from "../components/Icon.js"
import { MediaCard } from "../components/MediaCard.js"
import { Sheet } from "../components/Sheet.js"
import { UploadDrop } from "../components/UploadDrop.js"
import {
  checkUpload,
  kindOfFile,
  listMedia,
  UploadFailure,
  uploadMedia,
} from "../lib/media-api.js"
import { useOnline } from "../lib/network.js"
import { showToast } from "../lib/toast.js"
import { useMediaPreview } from "../lib/use-media-preview.js"

export const Route = createFileRoute("/_shell/media")({
  validateSearch: (search: Record<string, unknown>): { upload?: string } =>
    typeof search.upload === "string" && search.upload !== ""
      ? { upload: search.upload }
      : {},
  component: MediaRoute,
})

function MediaRoute() {
  return <MediaLibraryScreen />
}

const KIND_FILTERS = [
  ["all", "All"],
  ["audio", "Recordings"],
  ["image", "Pictures"],
] as const

function uploadMessage(caught: unknown): string {
  if (caught instanceof UploadFailure && caught.type === "duplicate_filename") {
    return "This file is already in the library."
  }

  return caught instanceof Error ? caught.message : "The upload failed."
}

export function MediaLibraryScreen() {
  const [kind, setKind] = useState<"all" | "audio" | "image">("all")
  const [typed, setTyped] = useState("")
  const [search, setSearch] = useState("")
  const [items, setItems] = useState<AdminMediaItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const online = useOnline()
  const preview = useMediaPreview(items)

  // Ask the server once typing pauses, so each key does not reload the list.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(typed.trim())
    }, 300)

    return () => {
      clearTimeout(timer)
    }
  }, [typed])

  useEffect(() => {
    let current = true

    listMedia({
      limit: 100,
      ...(kind === "all" ? {} : { kind }),
      ...(search ? { search } : {}),
    }).then(
      (page) => {
        if (current) {
          setItems(page.items)
          setFailed(false)
          setLoaded(true)
        }
      },
      () => {
        if (current) {
          setFailed(true)
          setLoaded(true)
        }
      },
    )

    return () => {
      current = false
    }
  }, [kind, search, refresh])

  async function upload(file: File): Promise<void> {
    const refusal = checkUpload(file)
    const fileKind = kindOfFile(file)

    if (refusal || !fileKind) {
      setError(refusal ?? `${file.name} is not a supported type.`)

      return
    }

    setBusy(true)
    setError(null)

    try {
      const made = await uploadMedia({ file, kind: fileKind })

      setUploading(false)
      setRefresh((n) => n + 1)
      showToast(`${made.originalName ?? made.filename} uploaded.`)
    } catch (caught) {
      setError(uploadMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  let content: JSX.Element | null = null

  if (failed) {
    content = (
      <ErrorState
        noun="media"
        offline={!online}
        onRetry={() => {
          setRefresh((n) => n + 1)
        }}
      />
    )
  } else if (loaded && items.length === 0) {
    content = (
      <div className="card empty">
        <span className="ticon">
          <Icon name="image" size="lg" />
        </span>
        <p className="h2">No files here</p>
        <p className="sub">Upload a recording or a picture.</p>
      </div>
    )
  } else {
    content = (
      <div className="mediagrid">
        {items.map((item) => (
          <MediaCard
            key={item.id}
            item={item}
            playing={preview.playingId === item.id}
            imageUrl={preview.imageUrls[item.id] ?? null}
            onPlay={(picked) => {
              void preview.toggle(picked)
            }}
            onCopy={(name) => {
              void navigator.clipboard
                .writeText(name)
                .then(() => {
                  showToast("Copied")
                })
                .catch(() => {
                  showToast("Could not copy", "alert")
                })
            }}
          />
        ))}
      </div>
    )
  }

  return (
    <div className="wrap stack lg">
      <div className="pagehead">
        <div className="grow">
          <h1 className="title" tabIndex={-1} data-title>
            Media
          </h1>
          <p className="sub">MP3, WAV, PNG, JPEG or WebP, up to 20 MB each.</p>
        </div>
        <div className="actions">
          <button
            className="btn"
            type="button"
            onClick={() => {
              setError(null)
              setUploading(true)
            }}
          >
            <Icon name="upload" size="sm" />
            Upload
          </button>
        </div>
      </div>
      <div className="filters">
        <div className="search">
          <label className="sr" htmlFor="msearch">
            Search file names
          </label>
          <input
            className="input"
            type="search"
            id="msearch"
            placeholder="Search file names"
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value)
            }}
          />
        </div>
        <div className="seg" role="group" aria-label="Filter">
          {KIND_FILTERS.map(([value, label]) => (
            <button
              type="button"
              key={value}
              aria-pressed={kind === value}
              onClick={() => {
                setKind(value)
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {content}
      <Sheet open={uploading} onOpenChange={setUploading} title="Upload media">
        <UploadDrop
          busy={busy}
          error={error}
          onFile={(file) => {
            void upload(file)
          }}
        />
      </Sheet>
    </div>
  )
}
