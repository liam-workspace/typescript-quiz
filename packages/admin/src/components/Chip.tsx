import type { JSX, ReactNode } from "react"

export type ChipTone = "teal" | "clay" | "good" | "bad" | "warn"

export function Chip({
  tone,
  children,
}: {
  readonly tone?: ChipTone
  readonly children: ReactNode
}): JSX.Element {
  return <span className={tone ? `chip ${tone}` : "chip"}>{children}</span>
}
