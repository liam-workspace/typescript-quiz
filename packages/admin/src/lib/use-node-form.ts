import { useEffect, useState } from "react"

/**
 * Form state for one node. What the author has typed survives the draft changing underneath
 * (their own reorder, say); once nothing is unsaved the saved values are taken as they arrive.
 */
export function useNodeForm<T>(
  initial: T,
  onDirty: (dirty: boolean) => void,
): { value: T; set: (next: T) => void; dirty: boolean } {
  const saved = JSON.stringify(initial)
  const [value, setValue] = useState(initial)
  const [base, setBase] = useState(saved)
  const dirty = JSON.stringify(value) !== base

  if (saved !== base) {
    // The saved values moved. Follow them unless something typed would be lost.
    if (!dirty) {
      setValue(initial)
    }

    setBase(saved)
  }

  useEffect(() => {
    onDirty(dirty)
  }, [dirty, onDirty])

  return { value, set: setValue, dirty }
}
