import { useCallback, useEffect, useRef, useState } from "react"

export const POLL_FIRST_MS = 3000

export const POLL_MAX_MS = 30_000

export const POLL_GIVE_UP_MS = 10 * 60_000

const BACKOFF = 1.5

/**
 * While `active`, calls `refresh` on a timer that starts only after the
 * previous call settled (never two at once), waits 1.5 times longer each time up
 * to 30 s, and gives up after 10 minutes. `restart` begins again after that.
 */
export function usePoll(
  active: boolean,
  refresh: () => unknown,
): { readonly gaveUp: boolean; readonly restart: () => void } {
  const [gaveUp, setGaveUp] = useState(false)
  const [round, setRound] = useState(0)
  const latest = useRef(refresh)

  useEffect(() => {
    latest.current = refresh
  })

  useEffect(() => {
    if (!active) {
      return undefined
    }

    const started = Date.now()
    let stopped = false
    let delay = POLL_FIRST_MS
    let timer: ReturnType<typeof setTimeout> | undefined = undefined

    const run = async () => {
      if (Date.now() - started >= POLL_GIVE_UP_MS) {
        setGaveUp(true)

        return
      }

      try {
        await latest.current()
      } catch {
        // A failed load is retried on the next turn.
      }

      if (!stopped) {
        delay = Math.min(delay * BACKOFF, POLL_MAX_MS)
        timer = setTimeout(() => {
          void run()
        }, delay)
      }
    }

    timer = setTimeout(() => {
      void run()
    }, delay)

    return () => {
      stopped = true
      clearTimeout(timer)
      setGaveUp(false)
    }
  }, [active, round])

  const restart = useCallback(() => {
    setRound((n) => n + 1)
  }, [])

  return { gaveUp, restart }
}
