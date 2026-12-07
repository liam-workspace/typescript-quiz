import type { AdminMediaItem } from "@pp/common"
import type { JSX } from "react"
import { formatDay } from "../lib/format.js"
import { Icon } from "./Icon.js"

export interface MediaCardProps {
  readonly item: AdminMediaItem
  readonly playing: boolean
  readonly imageUrl: string | null
  readonly onPlay: (item: AdminMediaItem) => void
  readonly onCopy: (filename: string) => void
}

export function MediaCard({
  item,
  playing,
  imageUrl,
  onPlay,
  onCopy,
}: MediaCardProps): JSX.Element {
  const name = item.originalName ?? item.filename

  let thumb: JSX.Element | null = null

  if (item.kind === "audio") {
    thumb = (
      <button
        className="btn sec"
        type="button"
        aria-pressed={playing}
        onClick={() => {
          onPlay(item)
        }}
      >
        <Icon name={playing ? "pause" : "play"} size="sm" />
        {playing ? "Playing" : "Play"}
      </button>
    )
  } else if (imageUrl) {
    thumb = <img className="pic" src={imageUrl} alt={name} />
  } else {
    thumb = (
      <span className="pic">
        <Icon name="image" size="lg" />
      </span>
    )
  }

  return (
    <article className="card stack">
      <div className="thumb">{thumb}</div>
      <div>
        <strong className="break">{name}</strong>
        <p className="meta">
          {Math.max(1, Math.round(item.byteSize / 1024))} KB ·{" "}
          {formatDay(item.createdAt)}
        </p>
      </div>
      <div className="row">
        <span className={`chip ${item.usedBy > 0 ? "teal" : ""}`}>
          {item.usedBy > 0 ? `Used ${item.usedBy}×` : "Not used"}
        </span>
        <span className="grow" />
        <button
          className="iconbtn"
          type="button"
          aria-label={`Copy file name ${name}`}
          onClick={() => {
            onCopy(item.filename)
          }}
        >
          <Icon name="copy" size="sm" />
        </button>
      </div>
    </article>
  )
}
