import { useEffect, useRef, type RefObject } from "react"

/**
 * After a keyboard move the pressed button is disabled while the write runs, and may stay
 * disabled when the item reached an end. Put focus back on the same move button, or on the
 * item's other one when that button is now disabled. `remember` is called when a move starts.
 */
export function useMoveFocus(
  container: RefObject<HTMLElement | null>,
  settled: unknown,
  busy: boolean,
): (kind: string, id: string, direction: -1 | 1) => void {
  const moved = useRef<{ key: string; direction: -1 | 1 } | null>(null)

  useEffect(() => {
    if (busy || moved.current === null) {
      return
    }

    const { key, direction } = moved.current
    const find = (wanted: -1 | 1): HTMLButtonElement | null =>
      container.current?.querySelector<HTMLButtonElement>(
        `[data-move="${key}:${String(wanted)}"]`,
      ) ?? null
    const same = find(direction)
    const target =
      same && !same.disabled ? same : find(direction === -1 ? 1 : -1)

    moved.current = null
    target?.focus()
  }, [busy, settled, container])

  return (kind, id, direction) => {
    moved.current = { key: `${kind}:${id}`, direction }
  }
}
