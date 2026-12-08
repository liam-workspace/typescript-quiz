import type { AdminVersionRow } from "@pp/common"
import type { JSX } from "react"
import { plural } from "../lib/format.js"

function stateOf(
  v: AdminVersionRow,
  currentVersionId: string | null,
): readonly [string, string] {
  if (v.publishedAt === null) {
    return ["chip clay", "Draft"]
  }

  return v.versionId === currentVersionId
    ? ["chip good", "Live"]
    : ["chip", "Replaced"]
}

export function VersionsList({
  versions,
  currentVersionId,
}: {
  readonly versions: readonly AdminVersionRow[]
  readonly currentVersionId: string | null
}): JSX.Element {
  return (
    <div className="list">
      {versions.map((v) => {
        const draft = v.publishedAt === null
        const [tone, label] = stateOf(v, currentVersionId)

        return (
          <div className="item noicon" key={v.versionId}>
            <span className="name">
              <strong>Version {v.version}</strong>
              <br />
              <span className="meta">
                {draft
                  ? `Draft · revision ${v.revision}`
                  : `${plural(v.attemptCount, "attempt")} · cannot be changed`}
              </span>
            </span>
            <span className={tone}>{label}</span>
          </div>
        )
      })}
    </div>
  )
}
