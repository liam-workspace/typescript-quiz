import type { AdminMediaItem } from "@pp/common"
import { useEffect, useRef, useState } from "react"
import { previewUrl } from "./media-api.js"

// Signed URLs are same-site paths (/api/media/...). Anything else (another
// origin, a protocol-relative address, a script URL) never reaches the DOM.
export const isSafePreviewUrl = (url: unknown): url is string =>
  typeof url === "string" && /^\/(?!\/)[^\\]*$/.test(url)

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
            if (isSafePreviewUrl(out.url)) {
              setImageUrls((current) => ({ ...current, [item.id]: out.url }))
            }
          },
          // A failed preview leaves the placeholder; the grid still works.
          () => undefined,
        )
      }
    }
  }, [items])

  useEffect(
    () => () => {
      audio.current?.pause()
    },
    [],
  )

  async function toggle(item: AdminMediaItem): Promise<void> {
    audio.current?.pause()

    if (playingId === item.id) {
      setPlayingId(null)

      return
    }

    try {
      const { url } = await previewUrl(item.id)

      if (!isSafePreviewUrl(url)) {
        setPlayingId(null)

        return
      }

      const next = new Audio(url)

      next.addEventListener("ended", () => {
        setPlayingId(null)
      })
      audio.current = next
      setPlayingId(item.id)
      await next.play()
    } catch {
      setPlayingId(null)
    }
  }

  return { playingId, imageUrls, toggle }
}
