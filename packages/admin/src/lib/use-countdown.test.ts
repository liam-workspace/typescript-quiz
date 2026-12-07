import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useCountdown } from "./use-countdown.js"

describe("useCountdown", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-02T10:00:00Z"))
  })
  afterEach(() => vi.useRealTimers())

  it("counts down in mm:ss and stops at zero", () => {
    const { result } = renderHook(() => useCountdown("2026-12-02T10:10:00Z"))

    expect(result.current).toEqual({ seconds: 600, label: "10:00" })
    act(() => vi.advanceTimersByTime(61_000))
    expect(result.current).toEqual({ seconds: 539, label: "08:59" })
    act(() => vi.advanceTimersByTime(700_000))
    expect(result.current).toEqual({ seconds: 0, label: "00:00" })
  })

  it("is zero without an expiry", () => {
    expect(renderHook(() => useCountdown(null)).result.current.seconds).toBe(0)
  })
})
