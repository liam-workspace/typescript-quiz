import { useRef } from "react"

export interface ReturnFocus {
  readonly onOpenAutoFocus: () => void
  readonly onCloseAutoFocus: (event: Event) => void
}

// Radix returns focus to its own `Trigger` and to nothing else. These sheets
// and dialogs are opened by state, with no `Trigger`, so remember what had
// focus when the content opened and hand focus back when it closes.
export function useReturnFocus(): ReturnFocus {
  const opener = useRef<HTMLElement | null>(null)

  return {
    onOpenAutoFocus: () => {
      const active = document.activeElement

      opener.current = active instanceof HTMLElement ? active : null
    },
    onCloseAutoFocus: (event) => {
      event.preventDefault()

      if (opener.current?.isConnected) {
        opener.current.focus()
      }
    },
  }
}
