import { useCallback, useEffect, useRef, useState } from "react"
import { ApiError } from "./api-client.js"

export type ResourceState = "loading" | "ready" | "missing" | "error"

/**
 * Loads `load()` whenever `key` changes. An answer for an older key or an older
 * request is dropped, so a slow response can never overwrite a newer one.
 * 404 is `missing` (a stale link), anything else `error`.
 */
export function useResource<T>(load: () => Promise<T>, key: unknown) {
  const [state, setState] = useState<ResourceState>("loading")
  const [data, setData] = useState<T | null>(null)
  const [round, setRound] = useState(0)
  const latest = useRef(0)
  const loader = useRef(load)
  const lastKey = useRef(key)

  useEffect(() => {
    loader.current = load
  })

  useEffect(() => {
    latest.current += 1

    const mine = latest.current
    const keyChanged = lastKey.current !== key

    lastKey.current = key
    // A reload keeps showing what is there; a different key never shows the old one.
    setState((current) =>
      current === "ready" && !keyChanged ? current : "loading",
    )
    loader.current().then(
      (value) => {
        if (mine === latest.current) {
          setData(value)
          setState("ready")
        }
      },
      (error: unknown) => {
        if (mine === latest.current) {
          setState(
            error instanceof ApiError && error.status === 404
              ? "missing"
              : "error",
          )
        }
      },
    )
  }, [key, round])

  const reload = useCallback(() => {
    setRound((n) => n + 1)
  }, [])

  return { state, data, reload, replace: setData }
}
