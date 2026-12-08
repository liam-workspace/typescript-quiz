import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "./api-client.js"
import {
  BUSY_DELAY_MS,
  BUSY_RETRIES,
  useDraftEditor,
} from "./use-draft-editor.js"
import { versionDetail } from "../test/fixtures.js"
import * as quizApi from "./quiz-api.js"

vi.mock("./quiz-api.js", () => ({ getVersion: vi.fn() }))

const conflict = (revision: number) =>
  Object.assign(Object.create(ApiError.prototype) as ApiError, {
    problem: {
      type: "draft_changed",
      title: "The draft changed since you read it.",
      status: 409,
      revision,
    },
  })

describe("useDraftEditor", () => {
  beforeEach(() => vi.mocked(quizApi.getVersion).mockReset())

  it("runs a change at the current revision, then shows the refetched draft", async () => {
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4, title: "Saved" }),
    )
    const { result } = renderHook(() => useDraftEditor(versionDetail()))
    const change = vi.fn().mockResolvedValue({ revision: 4 })
    let ok: unknown = false

    await act(async () => {
      ok = await result.current.apply(change)
    })

    expect(ok).toEqual({ revision: 4 })
    expect(change).toHaveBeenCalledWith(3)
    expect(result.current.detail).toMatchObject({ revision: 4, title: "Saved" })
    expect(result.current.conflict).toBeNull()
    expect(result.current.busy).toBe(false)
  })

  it("a draft_changed answer keeps the screen, remembers the newer revision and does not refetch", async () => {
    const { result } = renderHook(() => useDraftEditor(versionDetail()))
    let ok: unknown = true

    await act(async () => {
      ok = await result.current.apply(vi.fn().mockRejectedValue(conflict(5)))
    })

    expect(ok).toBeNull()
    expect(result.current.conflict).toBe(5)
    expect(result.current.detail.revision).toBe(3)
    expect(quizApi.getVersion).not.toHaveBeenCalled()
  })

  it("loading the latest clears the conflict", async () => {
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 5 }),
    )
    const { result } = renderHook(() => useDraftEditor(versionDetail()))

    await act(async () => {
      await result.current.apply(vi.fn().mockRejectedValue(conflict(5)))
    })
    await act(async () => {
      await result.current.reload()
    })

    expect(result.current.conflict).toBeNull()
    expect(result.current.detail.revision).toBe(5)
  })

  it("any other failure becomes a readable message", async () => {
    const { result } = renderHook(() => useDraftEditor(versionDetail()))
    const refused = Object.assign(
      Object.create(ApiError.prototype) as ApiError,
      {
        problem: {
          type: "validation_failed",
          title: "Refused",
          status: 422,
          violations: [
            { rule: "figure_mismatch", detail: "It should be 40 cm²." },
          ],
        },
      },
    )

    await act(async () => {
      await result.current.apply(vi.fn().mockRejectedValue(refused))
    })

    expect(result.current.error).toBe("It should be 40 cm².")
    expect(result.current.conflict).toBeNull()
  })

  it("a later change that succeeds clears both a conflict and an earlier error", async () => {
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 6 }),
    )
    const { result } = renderHook(() => useDraftEditor(versionDetail()))

    await act(async () => {
      await result.current.apply(vi.fn().mockRejectedValue(conflict(5)))
    })
    expect(result.current.conflict).toBe(5)
    await act(async () => {
      await result.current.apply(vi.fn().mockRejectedValue(new Error("x")))
    })
    expect(result.current.error).not.toBeNull()
    await act(async () => {
      await result.current.apply(vi.fn().mockResolvedValue({ revision: 6 }))
    })

    expect(result.current.conflict).toBeNull()
    expect(result.current.error).toBeNull()
  })

  it("ignores a change started while another is still running", async () => {
    let finish: (value: unknown) => void = () => undefined

    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4 }),
    )
    const { result } = renderHook(() => useDraftEditor(versionDetail()))
    const first = vi.fn(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    const second = vi.fn().mockResolvedValue({ revision: 5 })
    let running: Promise<unknown> = Promise.resolve(null)
    let ignored: unknown = true

    act(() => {
      running = result.current.apply(first)
    })
    await act(async () => {
      ignored = await result.current.apply(second)
    })
    expect(ignored).toBeNull()
    expect(second).not.toHaveBeenCalled()
    await act(async () => {
      finish({ revision: 4 })
      await running
    })

    expect(result.current.detail.revision).toBe(4)
    await act(async () => {
      await result.current.apply(second)
    })
    expect(second).toHaveBeenCalledWith(4)
  })

  describe("a busy server", () => {
    const busy = () =>
      Object.assign(Object.create(ApiError.prototype) as ApiError, {
        problem: {
          type: "busy_try_again",
          title: "The server was busy with this resource. Try again.",
          status: 503,
        },
      })

    it("retries the same change at the same revision and then succeeds", async () => {
      vi.useFakeTimers()
      vi.mocked(quizApi.getVersion).mockResolvedValue(
        versionDetail({ revision: 4 }),
      )
      const { result } = renderHook(() => useDraftEditor(versionDetail()))
      const change = vi
        .fn()
        .mockRejectedValueOnce(busy())
        .mockResolvedValue({ revision: 4 })
      let outcome: Promise<unknown> = Promise.resolve(null)

      act(() => {
        outcome = result.current.apply(change)
      })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(BUSY_DELAY_MS)
      })

      expect(await outcome).toEqual({ revision: 4 })
      expect(change).toHaveBeenCalledTimes(2)
      expect(change.mock.calls).toEqual([[3], [3]])
      expect(result.current.error).toBeNull()
      vi.useRealTimers()
    })

    it("gives up after the retries with the server's own words, and does not retry other failures", async () => {
      vi.useFakeTimers()
      const { result } = renderHook(() => useDraftEditor(versionDetail()))
      const change = vi.fn().mockRejectedValue(busy())
      let outcome: Promise<unknown> = Promise.resolve(true)

      act(() => {
        outcome = result.current.apply(change)
      })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(BUSY_DELAY_MS * (BUSY_RETRIES + 1))
      })

      expect(await outcome).toBeNull()
      expect(change).toHaveBeenCalledTimes(BUSY_RETRIES + 1)
      expect(result.current.error).toBe(
        "The server was busy with this resource. Try again.",
      )
      vi.useRealTimers()

      const refused = vi.fn().mockRejectedValue(new Error("x"))

      await act(async () => {
        await result.current.apply(refused)
      })
      expect(refused).toHaveBeenCalledTimes(1)
    })
  })

  it("a failed reload says so and keeps the draft on screen", async () => {
    vi.mocked(quizApi.getVersion).mockRejectedValueOnce(new Error("offline"))
    const { result } = renderHook(() => useDraftEditor(versionDetail()))

    await act(async () => {
      await result.current.reload()
    })

    expect(result.current.error).toBe("Something went wrong. Try again.")
    expect(result.current.detail.revision).toBe(3)
  })
})
