import { useEffect, useState } from "react"

const left = (expiresAt: string | null): number =>
  expiresAt === null
    ? 0
    : Math.max(0, Math.round((Date.parse(expiresAt) - Date.now()) / 1000))
const clock = (s: number): string =>
  `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`

export function useCountdown(expiresAt: string | null): {
  seconds: number
  label: string
} {
  const [seconds, setSeconds] = useState(() => left(expiresAt))

  useEffect(() => {
    setSeconds(left(expiresAt))

    const timer = setInterval(() => setSeconds(left(expiresAt)), 1000)

    return () => clearInterval(timer)
  }, [expiresAt])

  return { seconds, label: clock(seconds) }
}
