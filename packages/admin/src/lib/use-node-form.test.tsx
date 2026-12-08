import { act, renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { useNodeForm } from "./use-node-form.js"

describe("useNodeForm", () => {
  it("is clean at first and dirty after an edit, and tells its owner", () => {
    const onDirty = vi.fn()
    const { result } = renderHook(() => useNodeForm({ title: "A" }, onDirty))

    expect(result.current.dirty).toBe(false)
    act(() => result.current.set({ title: "B" }))
    expect(result.current.dirty).toBe(true)
    expect(onDirty).toHaveBeenLastCalledWith(true)
  })

  it("takes the saved values when nothing is unsaved, and keeps typing when something is", () => {
    const { result, rerender } = renderHook(
      ({ initial }) => useNodeForm(initial, vi.fn()),
      { initialProps: { initial: { title: "A" } } },
    )

    rerender({ initial: { title: "Saved elsewhere" } })
    expect(result.current.value.title).toBe("Saved elsewhere")

    act(() => result.current.set({ title: "Mine" }))
    rerender({ initial: { title: "Changed again" } })
    expect(result.current.value.title).toBe("Mine")
    expect(result.current.dirty).toBe(true)
  })

  it("is clean again once the saved values catch up with what was typed", () => {
    const { result, rerender } = renderHook(
      ({ initial }) => useNodeForm(initial, vi.fn()),
      { initialProps: { initial: { title: "A" } } },
    )

    act(() => result.current.set({ title: "B" }))
    rerender({ initial: { title: "B" } })
    expect(result.current.dirty).toBe(false)
  })
})
