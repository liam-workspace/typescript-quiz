import { useEffect, useState } from "react"

const left = (expiresAt: string | null, now: number): number =>
  expiresAt === null
    ? 0
    : Math.max(0, Math.round((Date.parse(expiresAt) - now) / 1000))
const clock = (s: number): string =>
  `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`

export function useCountdown(expiresAt: string | null): {
  seconds: number
  label: string
} {
  const [, setTick] = useState(0)

  useEffect(() => {
    const timer = setInterval(() => {
      setTick((n) => n + 1)
    }, 1000)

    return () => {
      clearInterval(timer)
    }
  }, [expiresAt])

  // Worked out while rendering, so the first render after expiresAt arrives is right.
  const seconds = left(expiresAt, Date.now())

  return { seconds, label: clock(seconds) }
}
