import { useRef, type RefObject } from "react"

export interface ReturnFocus {
  readonly onOpenAutoFocus: () => void
  readonly onCloseAutoFocus: (event: Event) => void
}

// Radix returns focus to its own `Trigger` and to nothing else. These sheets
// and dialogs are opened by state, with no `Trigger`, so remember what had
// focus when the content opened and hand focus back when it closes.
//
// `returnTo` names where focus goes instead, when the opener is going away: a
// confirmation asked from a menu that closes first returns to the menu's button.
export function useReturnFocus(
  returnTo?: RefObject<HTMLElement | null>,
): ReturnFocus {
  const opener = useRef<HTMLElement | null>(null)

  return {
    onOpenAutoFocus: () => {
      const active = document.activeElement

      opener.current = active instanceof HTMLElement ? active : null
    },
    onCloseAutoFocus: (event) => {
      event.preventDefault()

      const target = returnTo?.current ?? opener.current

      if (target?.isConnected) {
        target.focus()
      }
    },
  }
}
