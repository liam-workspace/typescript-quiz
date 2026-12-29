import type { ApiTokenSummary } from "@pp/common"
import type { JSX } from "react"
import { formatDay } from "../lib/format.js"
import { Chip } from "./Chip.js"

function statusOf(token: ApiTokenSummary): "Active" | "Expired" | "Revoked" {
  if (token.revokedAt !== null) {
    return "Revoked"
  }

  return Date.parse(token.expiresAt) <= Date.now() ? "Expired" : "Active"
}

export function TokenList({
  tokens,
  onRevoke,
}: {
  readonly tokens: readonly ApiTokenSummary[]
  readonly onRevoke: (token: ApiTokenSummary) => void
}): JSX.Element {
  return (
    <ul className="stack">
      {tokens.map((token) => {
        const status = statusOf(token)

        return (
          <li key={token.id} className="card row wrapf">
            <div className="grow">
              <p>
                <strong className="break">{token.name}</strong>{" "}
                <Chip tone={status === "Active" ? "good" : "warn"}>
                  {status}
                </Chip>
              </p>
              <p className="meta">
                Created {formatDay(token.createdAt)} · Expires{" "}
                {formatDay(token.expiresAt)} ·{" "}
                {token.lastUsedAt
                  ? `Last used ${formatDay(token.lastUsedAt)}`
                  : "Never used"}
              </p>
            </div>
            {status === "Active" ? (
              <button
                type="button"
                className="btn sec"
                aria-label={`Revoke ${token.name}`}
                onClick={() => {
                  onRevoke(token)
                }}
              >
                Revoke
              </button>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
