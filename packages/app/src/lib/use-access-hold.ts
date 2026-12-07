import { useSyncExternalStore } from "react"
import { accessHold, type HoldReason } from "./access-hold.js"

export function useAccessHold(): HoldReason | null {
  return useSyncExternalStore(
    (listener) => accessHold.subscribe(listener),
    () => accessHold.get(),
    () => accessHold.get(),
  )
}
