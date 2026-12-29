import type { JSX } from "react"
import { showToast } from "../lib/toast.js"
import { Icon } from "./Icon.js"

const COMMAND = `claude mcp add --transport http quiz https://quiz.icovn.me/mcp --header "Authorization: Bearer <token>"`

// The only place the token is ever on screen: the server keeps just its hash.
export function NewTokenCard({
  token,
  onDone,
}: {
  readonly token: string
  readonly onDone: () => void
}): JSX.Element {
  return (
    <div className="card hl stack" role="status">
      <p className="h2">Your new token</p>
      <p className="sub">Copy it now. It will not be shown again.</p>
      <pre className="code">{token}</pre>
      <p className="meta">
        To connect Claude Code, put the token in this command:
      </p>
      <pre className="code">{COMMAND}</pre>
      <div className="actions">
        <button
          type="button"
          className="btn"
          onClick={() => {
            void navigator.clipboard
              .writeText(token)
              .then(() => {
                showToast("Token copied.")
              })
              .catch(() => {
                showToast("Could not copy. Select the token instead.", "alert")
              })
          }}
        >
          <Icon name="copy" size="sm" />
          Copy token
        </button>
        <button type="button" className="btn sec" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  )
}
