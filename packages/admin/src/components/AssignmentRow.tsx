import type { AdminAssignmentState } from "@pp/common"
import type { JSX, ReactNode } from "react"
import { stateChip } from "../lib/assignment-state.js"
import { Chip } from "./Chip.js"
import { Icon } from "./Icon.js"

export interface AssignmentRowProps {
  // The row's link (a typed router `Link`), supplied by the page.
  readonly name: ReactNode
  readonly state: AdminAssignmentState
  // Extra chips, e.g. "Paused".
  readonly chips?: ReactNode
  readonly dueDate: string | null
  // The viewer's local day; the browser's unless a test says otherwise.
  readonly today?: string
  readonly dueInputId: string
  // The earliest date the input offers, if any.
  readonly dueMin?: string
  // `null` when the date is cleared: never an empty string.
  readonly onDueChange: (value: string | null) => void
  readonly removeLabel: string
  readonly onRemove: () => void
  readonly disabled?: boolean
}

export function AssignmentRow({
  name,
  state,
  chips,
  dueDate,
  today,
  dueInputId,
  dueMin,
  onDueChange,
  removeLabel,
  onRemove,
  disabled = false,
}: AssignmentRowProps): JSX.Element {
  const chip = stateChip(state, dueDate, today)

  return (
    <div className="item noicon">
      <strong className="name">{name}</strong>
      <button
        type="button"
        className="iconbtn"
        aria-label={removeLabel}
        disabled={disabled}
        onClick={onRemove}
      >
        <Icon name="x" />
      </button>
      <div className="cols">
        <Chip tone={chip.tone === "" ? undefined : chip.tone}>
          {chip.label}
        </Chip>
        {chips}
        <label className="row meta" htmlFor={dueInputId}>
          Due
          <input
            className="input"
            type="date"
            id={dueInputId}
            min={dueMin}
            style={{ width: "auto" }}
            value={dueDate ?? ""}
            disabled={disabled}
            onChange={(event) => {
              onDueChange(event.target.value === "" ? null : event.target.value)
            }}
          />
        </label>
      </div>
    </div>
  )
}
