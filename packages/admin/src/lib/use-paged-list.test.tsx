import { act, renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { usePagedList } from "./use-paged-list.js"

const first = { items: ["a"], nextCursor: "c1" }

describe("usePagedList", () => {
  it("appends the next page and stops when the cursor ends", async () => {
    const readPage = vi.fn(() =>
      Promise.resolve({ items: ["b"], nextCursor: null }),
    )
    const { result } = renderHook(() => usePagedList(first, readPage))

    expect(result.current.hasMore).toBe(true)
    await act(() => {
      result.current.loadMore()

      return Promise.resolve()
    })

    expect(result.current.items).toEqual(["a", "b"])
    expect(readPage).toHaveBeenCalledWith("c1")
    expect(result.current.hasMore).toBe(false)
    expect(result.current.loading).toBe(false)
  })

  it("reads once when asked twice in the same frame", async () => {
    const readPage = vi.fn(() =>
      Promise.resolve({ items: ["b"], nextCursor: null }),
    )
    const { result } = renderHook(() => usePagedList(first, readPage))

    await act(() => {
      result.current.loadMore()
      result.current.loadMore()

      return Promise.resolve()
    })

    expect(result.current.items).toEqual(["a", "b"])
    expect(readPage).toHaveBeenCalledTimes(1)
  })

  it("keeps the rows and allows a retry after a failure", async () => {
    const readPage = vi
      .fn<
        (
          cursor: string,
        ) => Promise<{ items: string[]; nextCursor: string | null }>
      >()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ items: ["b"], nextCursor: null })
    const { result } = renderHook(() => usePagedList(first, readPage))

    await act(() => {
      result.current.loadMore()

      return Promise.resolve()
    })

    expect(result.current.failed).toBe(true)
    expect(result.current.loading).toBe(false)
    expect(result.current.items).toEqual(["a"])
    expect(result.current.hasMore).toBe(true)
    await act(() => {
      result.current.loadMore()

      return Promise.resolve()
    })

    expect(result.current.items).toEqual(["a", "b"])
    expect(result.current.failed).toBe(false)
    expect(result.current.loading).toBe(false)
  })

  it("does nothing without a next page", () => {
    const readPage = vi.fn()
    const { result } = renderHook(() =>
      usePagedList({ items: ["a"], nextCursor: null }, readPage),
    )

    act(() => {
      result.current.loadMore()
    })

    expect(readPage).not.toHaveBeenCalled()
  })
})
