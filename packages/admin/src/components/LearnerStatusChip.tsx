import type { JSX } from "react"
import { Chip } from "./Chip.js"

export function LearnerStatusChip({
  disabled,
}: {
  readonly disabled: boolean
}): JSX.Element {
  return (
    <Chip tone={disabled ? "warn" : "good"}>
      {disabled ? "Paused" : "Active"}
    </Chip>
  )
}
