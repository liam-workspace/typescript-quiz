import type { AdminMediaItem } from "@pp/common"
import { useEffect, useRef, useState } from "react"
import { previewUrl } from "./media-api.js"

// Signed URLs are same-site paths (/api/media/...). The address is resolved
// the way the browser will resolve it (which drops tabs and newlines and
// treats "\" as "/"), and only a same-origin http(s) result is accepted.
// The resolved href is what callers must use, never the original string.
export function safePreviewUrl(url: unknown): string | null {
  if (typeof url !== "string" || url.trim() === "") {
    return null
  }

  try {
    const resolved = new URL(url, globalThis.location.origin)

    return /^https?:$/.test(resolved.protocol) &&
      resolved.origin === globalThis.location.origin
      ? resolved.href
      : null
  } catch {
    return null
  }
}

/** One recording plays at a time; pictures get a signed URL when first listed. */
export function useMediaPreview(items: readonly AdminMediaItem[]) {
  const [playingId, setPlayingId] = useState<string | null>(null)
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({})
  const asked = useRef(new Set<string>())
  const audio = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    for (const item of items) {
      if (item.kind === "image" && !asked.current.has(item.id)) {
        asked.current.add(item.id)
        previewUrl(item.id).then(
          (out) => {
            const safe = safePreviewUrl(out.url)

            if (safe) {
              setImageUrls((current) => ({ ...current, [item.id]: safe }))
            }
          },
          // A failed preview leaves the placeholder; the grid still works.
          () => undefined,
        )
      }
    }
  }, [items])

  // Only the latest toggle may start playback; unmounting retires them all.
  const latest = useRef(0)
  const wanted = useRef<string | null>(null)

  useEffect(
    () => () => {
      latest.current += 1
      audio.current?.pause()
    },
    [],
  )

  async function toggle(item: AdminMediaItem): Promise<void> {
    latest.current += 1

    const ticket = latest.current

    audio.current?.pause()
    audio.current = null

    if (wanted.current === item.id) {
      wanted.current = null
      setPlayingId(null)

      return
    }

    wanted.current = item.id
    setPlayingId(item.id)

    try {
      const { url } = await previewUrl(item.id)
      const safe = safePreviewUrl(url)

      if (ticket !== latest.current) {
        return
      }

      if (!safe) {
        throw new Error("unsafe preview address")
      }

      const next = new Audio(safe)

      next.addEventListener("ended", () => {
        if (ticket === latest.current) {
          wanted.current = null
          setPlayingId(null)
        }
      })
      audio.current = next
      await next.play()
    } catch {
      if (ticket === latest.current) {
        wanted.current = null
        setPlayingId(null)
      }
    }
  }

  return { playingId, imageUrls, toggle }
}
