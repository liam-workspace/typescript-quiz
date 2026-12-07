import { AlertDialog } from "radix-ui"
import type { JSX, ReactNode, RefObject } from "react"
import { useReturnFocus } from "../lib/return-focus.js"

export interface ConfirmDialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly title: string
  readonly text: ReactNode
  readonly confirmLabel: string
  readonly cancelLabel?: string
  // A destructive action: the confirm button is red.
  readonly danger?: boolean
  // The confirmed work is running: nothing can be cancelled or repeated.
  readonly busy?: boolean
  // Does not close the dialog. The caller closes it with `onOpenChange(false)`
  // when the work succeeded, and can keep it open to show a failure.
  readonly onConfirm: () => void
  // Where focus goes when it closes, if not back to what opened it.
  readonly returnFocusTo?: RefObject<HTMLElement | null>
}

// Prototype `App.confirm`. Focus starts on Cancel, so Enter never confirms by
// accident. Escape and Cancel close it (Escape not while busy). A tap outside
// does not: Radix AlertDialog ignores it, which is safer for destructive work.
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  text,
  confirmLabel,
  cancelLabel = "Cancel",
  danger,
  busy,
  onConfirm,
  returnFocusTo,
}: ConfirmDialogProps): JSX.Element {
  const focus = useReturnFocus(returnFocusTo)

  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="sheet-overlay" />
        <AlertDialog.Content
          className="panel sheet"
          {...focus}
          onEscapeKeyDown={(event) => {
            if (busy) {
              event.preventDefault()
            }
          }}
        >
          <div className="panel-head">
            <AlertDialog.Title>{title}</AlertDialog.Title>
          </div>
          <div className="panel-body">
            <AlertDialog.Description asChild>
              <div>{text}</div>
            </AlertDialog.Description>
            <div className="actions">
              <AlertDialog.Cancel className="btn sec" disabled={busy}>
                {cancelLabel}
              </AlertDialog.Cancel>
              <button
                type="button"
                className={danger ? "btn danger" : "btn"}
                disabled={busy}
                aria-busy={busy}
                onClick={onConfirm}
              >
                {confirmLabel}
              </button>
            </div>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
