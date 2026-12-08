import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { POLL_GIVE_UP_MS, usePoll } from "./use-poll.js"

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

describe("usePoll", () => {
  it("waits 3 s, then 4.5 s, 6.75 s, ... between calls", async () => {
    const refresh = vi.fn(() => Promise.resolve())

    renderHook(() => usePoll(true, refresh))
    await advance(2999)
    expect(refresh).not.toHaveBeenCalled()
    await advance(1)
    expect(refresh).toHaveBeenCalledTimes(1)
    await advance(4499)
    expect(refresh).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(refresh).toHaveBeenCalledTimes(2)
    await advance(6750)
    expect(refresh).toHaveBeenCalledTimes(3)
  })

  it("never waits longer than 30 s", async () => {
    const refresh = vi.fn(() => Promise.resolve())

    renderHook(() => usePoll(true, refresh))
    await advance(120_000)
    const before = refresh.mock.calls.length

    await advance(30_000)
    expect(refresh.mock.calls.length).toBe(before + 1)
  })

  it("does not start another call while the last one is still loading", async () => {
    let finish: (() => void) | undefined
    const refresh = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )

    renderHook(() => usePoll(true, refresh))
    await advance(3000)
    expect(refresh).toHaveBeenCalledTimes(1)
    await advance(60_000)
    expect(refresh).toHaveBeenCalledTimes(1)
    await act(async () => {
      finish?.()
      await Promise.resolve()
    })
    await advance(4500)
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it("keeps going after a failed call", async () => {
    const refresh = vi.fn(() => Promise.reject(new Error("offline")))

    renderHook(() => usePoll(true, refresh))
    await advance(3000 + 4500)
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it("stops after ten minutes and starts again on restart", async () => {
    const refresh = vi.fn(() => Promise.resolve())
    const view = renderHook(() => usePoll(true, refresh))

    await advance(POLL_GIVE_UP_MS + 60_000)
    expect(view.result.current.gaveUp).toBe(true)
    const settled = refresh.mock.calls.length

    await advance(120_000)
    expect(refresh.mock.calls.length).toBe(settled)
    act(() => {
      view.result.current.restart()
    })
    expect(view.result.current.gaveUp).toBe(false)
    await advance(3000)
    expect(refresh.mock.calls.length).toBe(settled + 1)
  })

  it("does nothing when not active, and stops on unmount or when it turns inactive", async () => {
    const refresh = vi.fn(() => Promise.resolve())
    const idle = renderHook(() => usePoll(false, refresh))

    await advance(60_000)
    expect(refresh).not.toHaveBeenCalled()
    idle.unmount()

    const view = renderHook(({ on }) => usePoll(on, refresh), {
      initialProps: { on: true },
    })

    await advance(3000)
    expect(refresh).toHaveBeenCalledTimes(1)
    view.rerender({ on: false })
    await advance(60_000)
    expect(refresh).toHaveBeenCalledTimes(1)
    view.rerender({ on: true })
    view.unmount()
    await advance(60_000)
    expect(refresh).toHaveBeenCalledTimes(1)
  })
})
