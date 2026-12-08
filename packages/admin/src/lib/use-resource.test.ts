import { act, renderHook, waitFor } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { ApiError } from "./api-client.js"
import { useResource } from "./use-resource.js"

const deferred = <T>() => {
  let resolve: (value: T) => void = () => undefined
  const promise = new Promise<T>((r) => {
    resolve = r
  })

  return { promise, resolve }
}

describe("useResource", () => {
  it("loads, then reloads on demand", async () => {
    let n = 0
    const next = (): Promise<number> => {
      n += 1

      return Promise.resolve(n)
    }
    const { result } = renderHook(() => useResource(next, "k"))

    expect(result.current.state).toBe("loading")
    await waitFor(() => expect(result.current.data).toBe(1))
    result.current.reload()
    await waitFor(() => expect(result.current.data).toBe(2))
  })

  it("reports a 404 as missing and anything else as error", async () => {
    const gone = renderHook(() =>
      useResource(
        () =>
          Promise.reject(
            new ApiError(
              { type: "learner_not_found", title: "x", status: 404 },
              404,
            ),
          ),
        "a",
      ),
    )
    const broken = renderHook(() =>
      useResource(() => Promise.reject(new Error("boom")), "b"),
    )

    await waitFor(() => expect(gone.result.current.state).toBe("missing"))
    await waitFor(() => expect(broken.result.current.state).toBe("error"))
  })

  it("drops an answer that arrives after the key changed", async () => {
    const slow = deferred<string>()
    const { result, rerender } = renderHook(
      ({ key }) =>
        useResource(
          () => (key === "old" ? slow.promise : Promise.resolve("new")),
          key,
        ),
      { initialProps: { key: "old" } },
    )

    rerender({ key: "new" })
    await waitFor(() => expect(result.current.data).toBe("new"))
    await act(async () => {
      slow.resolve("old")
      await slow.promise
    })
    expect(result.current.data).toBe("new")
  })
})
