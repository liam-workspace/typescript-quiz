import { act, cleanup, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import * as mediaApi from "./media-api.js"
import { safePreviewUrl, useMediaPreview } from "./use-media-preview.js"

vi.mock("./media-api.js", () => ({ previewUrl: vi.fn() }))

const { origin } = globalThis.location
const scheme = "javascript"
const mixed = "JaVaScRiPt"
const track = (id: string) => ({
  id,
  kind: "audio" as const,
  filename: `${id}.mp3`,
  originalName: null,
  mimeType: "audio/mpeg",
  byteSize: 1,
  checksum: "x",
  createdAt: "2026-11-01T10:00:00Z",
  usedBy: 0,
})

describe("safePreviewUrl", () => {
  it.each([
    "//evil.example/x.png",
    "/\\evil.example/x.png",
    "/\t/evil.example/x.png",
    "/\n/evil.example/x.png",
    "/\r/evil.example/x.png",
    "\\\\evil.example/x.png",
    `${scheme}:alert(1)`,
    `${mixed}:alert(1)`,
    "DaTa:text/html,x",
    "BlOb:https://x/y",
    `  ${scheme}:alert(1)`,
    " //evil.example/x.png",
    "http://evil.example/x.png",
    "https://evil.example/x.png",
    "HTTPS://evil.example/x.png",
    "",
    "http://",
  ])("refuses %j", (url) => {
    expect(safePreviewUrl(url)).toBeNull()
  })

  it("refuses what is not a string", () => {
    expect(safePreviewUrl(undefined)).toBeNull()
    expect(safePreviewUrl({ toString: () => "/x" })).toBeNull()
  })

  it("accepts a same-site path and returns the address the browser will use", () => {
    expect(safePreviewUrl("/api/media/p.png?exp=1&sig=2")).toBe(
      `${origin}/api/media/p.png?exp=1&sig=2`,
    )
    expect(safePreviewUrl(`${origin}/api/media/p.png`)).toBe(
      `${origin}/api/media/p.png`,
    )
    // An encoded slash stays one path segment on this site: pinned as accepted.
    expect(safePreviewUrl("/%2F%2Fevil.example/x.png")).toBe(
      `${origin}/%2F%2Fevil.example/x.png`,
    )
  })
})

interface Player {
  src: string
  paused: boolean
  play: ReturnType<typeof vi.fn>
  pause: ReturnType<typeof vi.fn>
  addEventListener: ReturnType<typeof vi.fn>
}

describe("useMediaPreview toggle", () => {
  const players: Player[] = []

  beforeEach(() => {
    players.length = 0
    vi.stubGlobal("Audio", function Audio(this: unknown, src: string) {
      const player = {
        src,
        paused: true,
        play: vi.fn(() => {
          player.paused = false

          return Promise.resolve()
        }),
        pause: vi.fn(() => {
          player.paused = true
        }),
        addEventListener: vi.fn(),
      }

      players.push(player)

      return player
    })
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.resetAllMocks()
  })

  const deferred = () => {
    let resolve!: (value: { url: string; expiresAt: string }) => void
    const promise = new Promise<{ url: string; expiresAt: string }>((r) => {
      resolve = r
    })

    return { promise, resolve }
  }

  it("a fast double toggle leaves exactly one recording playing", async () => {
    const a = deferred()
    const b = deferred()

    vi.mocked(mediaApi.previewUrl)
      .mockReturnValueOnce(a.promise)
      .mockReturnValueOnce(b.promise)

    const { result } = renderHook(() => useMediaPreview([]))
    let first!: Promise<void>
    let second!: Promise<void>

    act(() => {
      first = result.current.toggle(track("a"))
    })
    act(() => {
      second = result.current.toggle(track("b"))
    })
    await act(async () => {
      b.resolve({ url: "/api/media/b.mp3", expiresAt: "x" })
      await second
    })
    await act(async () => {
      a.resolve({ url: "/api/media/a.mp3", expiresAt: "x" })
      await first
    })

    expect(players.filter((p) => !p.paused)).toHaveLength(1)
    expect(players.some((p) => p.src.endsWith("/a.mp3"))).toBe(false)
    expect(result.current.playingId).toBe("b")
  })

  it("toggling the same recording again pauses it", async () => {
    vi.mocked(mediaApi.previewUrl).mockResolvedValue({
      url: "/api/media/a.mp3",
      expiresAt: "x",
    })

    const { result } = renderHook(() => useMediaPreview([]))

    await act(async () => {
      await result.current.toggle(track("a"))
    })
    expect(players[0]?.paused).toBe(false)
    await act(async () => {
      await result.current.toggle(track("a"))
    })
    expect(players[0]?.paused).toBe(true)
    expect(result.current.playingId).toBeNull()
  })

  it("toggling the same recording while it is still loading plays nothing", async () => {
    const a = deferred()

    vi.mocked(mediaApi.previewUrl).mockReturnValueOnce(a.promise)

    const { result } = renderHook(() => useMediaPreview([]))
    let first!: Promise<void>

    act(() => {
      first = result.current.toggle(track("a"))
    })
    await act(async () => {
      await result.current.toggle(track("a"))
    })
    await act(async () => {
      a.resolve({ url: "/api/media/a.mp3", expiresAt: "x" })
      await first
    })

    expect(players).toHaveLength(0)
    expect(result.current.playingId).toBeNull()
  })

  it("nothing starts when the page is left while the address is loading", async () => {
    const a = deferred()

    vi.mocked(mediaApi.previewUrl).mockReturnValueOnce(a.promise)

    const { result, unmount } = renderHook(() => useMediaPreview([]))
    let first!: Promise<void>

    act(() => {
      first = result.current.toggle(track("a"))
    })
    unmount()
    await act(async () => {
      a.resolve({ url: "/api/media/a.mp3", expiresAt: "x" })
      await first
    })

    expect(players).toHaveLength(0)
  })

  it("an address from another site is never played", async () => {
    vi.mocked(mediaApi.previewUrl).mockResolvedValue({
      url: "https://evil.example/a.mp3",
      expiresAt: "x",
    })

    const { result } = renderHook(() => useMediaPreview([]))

    await act(async () => {
      await result.current.toggle(track("a"))
    })
    expect(players).toHaveLength(0)
    expect(result.current.playingId).toBeNull()
  })
})
