import type { JSX } from "react"

export interface PickRow {
  readonly id: string
  readonly title: string
  readonly sub: string
}

export interface AssignPickerProps {
  readonly legend: string
  readonly rows: readonly PickRow[]
  readonly picked: ReadonlySet<string>
  readonly due: string
  // The earliest date the picker offers (today).
  readonly min: string
  readonly error: string
  readonly busy: boolean
  readonly submitLabel: string
  readonly onToggle: (id: string) => void
  readonly onDue: (value: string) => void
  readonly onSubmit: () => void
  readonly onCancel: () => void
}

// The checkbox list plus the optional date; the state lives in the page.
export function AssignPicker({
  legend,
  rows,
  picked,
  due,
  min,
  error,
  busy,
  submitLabel,
  onToggle,
  onDue,
  onSubmit,
  onCancel,
}: AssignPickerProps): JSX.Element {
  return (
    <form
      className="stack"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
    >
      <fieldset className="stack" style={{ gap: 8 }}>
        <legend className="sr">{legend}</legend>
        {rows.map((row) => (
          <label className="pickrow" key={row.id}>
            <input
              type="checkbox"
              checked={picked.has(row.id)}
              onChange={() => {
                onToggle(row.id)
              }}
            />
            <span>
              <strong>{row.title}</strong>
              <br />
              <span className="meta">{row.sub}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor="due-new">Due date (optional)</label>
        <input
          className="input"
          type="date"
          id="due-new"
          name="due"
          min={min}
          value={due}
          onChange={(event) => {
            onDue(event.target.value)
          }}
        />
      </div>
      <p className="err" role="alert">
        {error}
      </p>
      <div className="actions">
        <button className="btn sec" type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn" type="submit" disabled={busy} aria-busy={busy}>
          {submitLabel}
        </button>
      </div>
    </form>
  )
}
