import type { JSX } from "react"
import { Sheet } from "./Sheet.js"

export interface InviteSheetProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly url: string
  readonly onCopy: () => void
}

/** The prototype's "Invite a learner": accounts and roles stay in the sign-in console. */
export function InviteSheet({
  open,
  onOpenChange,
  url,
  onCopy,
}: InviteSheetProps): JSX.Element {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Invite a learner">
      <p>Accounts and roles are managed in the sign-in console.</p>
      <ol className="stack" style={{ listStyle: "decimal", paddingLeft: 20 }}>
        <li>Create the person there and share the invitation code.</li>
        <li>
          Give them the <strong>student</strong> role on Quiz.
        </li>
        <li>Ask them to sign in once. They then appear in this list.</li>
      </ol>
      <div className="card stack">
        <a className="mono break" href={url} target="_blank" rel="noreferrer">
          Open the sign-in console<span className="sr"> (new tab)</span>
        </a>
        <span className="mono break">{url}</span>
        <button type="button" className="btn sec" onClick={onCopy}>
          Copy address
        </button>
      </div>
    </Sheet>
  )
}
