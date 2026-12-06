import { Dialog } from "radix-ui"
import type { JSX, ReactNode } from "react"
import { useReturnFocus } from "../lib/return-focus.js"
import { Icon } from "./Icon.js"

export interface SheetProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly title: string
  readonly wide?: boolean
  readonly children: ReactNode
}

export function Sheet({
  open,
  onOpenChange,
  title,
  wide,
  children,
}: SheetProps): JSX.Element {
  const focus = useReturnFocus()

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-overlay" />
        <Dialog.Content
          className={wide ? "panel sheet wide" : "panel sheet"}
          aria-describedby={undefined}
          {...focus}
        >
          <div className="panel-head">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="iconbtn" aria-label="Close">
              <Icon name="x" />
            </Dialog.Close>
          </div>
          <div className="panel-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
