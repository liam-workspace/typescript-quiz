import type { DraftViolation } from "@pp/common"
import type { JSX } from "react"
import { plural } from "../lib/format.js"
import { Icon } from "./Icon.js"
import { ViolationList } from "./ViolationList.js"

export interface PublishPanelProps {
  readonly test: {
    readonly title: string
    readonly draftVersion: number | null
    readonly draftRevision: number | null
    readonly questionCount?: number
    readonly durationSeconds?: number
  }
  readonly violations: readonly DraftViolation[]
  readonly state: "checking" | "ready" | "blocked" | "conflict"
  readonly onPublish: () => void
  readonly onCancel: () => void
  readonly hrefFor: (violation: DraftViolation) => string | null
  // Conflict only: fetch the newer draft.
  readonly onReload?: () => void
}

export function PublishPanel({
  test,
  violations,
  state,
  onPublish,
  onCancel,
  hrefFor,
  onReload,
}: PublishPanelProps): JSX.Element {
  if (state === "checking") {
    return (
      <p className="meta" role="status">
        Checking the draft…
      </p>
    )
  }

  if (state === "conflict") {
    return (
      <>
        <div className="notice bad" role="alert">
          <Icon name="alert" />
          <span className="grow">
            <strong>This draft changed while you were checking it.</strong>
            <br />
            Reload to see the latest revision, then publish again. Nothing was
            published.
          </span>
        </div>
        <div className="actions">
          <button className="btn sec" type="button" onClick={onCancel}>
            Cancel
          </button>
          {onReload ? (
            <button className="btn" type="button" onClick={onReload}>
              Reload draft
            </button>
          ) : null}
        </div>
      </>
    )
  }

  if (state === "blocked") {
    return (
      <>
        <p className="notice bad">
          <Icon name="alert" />
          <span>
            Fix {plural(violations.length, "problem")} before publishing.
          </span>
        </p>
        <ViolationList violations={violations} hrefFor={hrefFor} />
        <div className="actions">
          <button className="btn" type="button" disabled>
            Publish
          </button>
        </div>
      </>
    )
  }

  return (
    <>
      <p className="notice good">
        <Icon name="check" />
        <span>No problems found in revision {test.draftRevision}.</span>
      </p>
      <dl className="kv">
        <dt>Questions</dt>
        <dd>{test.questionCount ?? 0}</dd>
        <dt>Duration</dt>
        <dd>{Math.round((test.durationSeconds ?? 0) / 60)} minutes</dd>
      </dl>
      <p>
        A published version cannot be changed. Attempts already started keep the
        old version.
      </p>
      <div className="actions">
        <button className="btn sec" type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn" type="button" onClick={onPublish}>
          Publish v{test.draftVersion}
        </button>
      </div>
    </>
  )
}
