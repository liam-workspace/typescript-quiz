import { useId, type JSX, type ReactNode } from "react"

// What the control inside a field must spread onto itself.
export interface FieldControl {
  readonly id: string
  readonly "aria-describedby": string
  readonly "aria-invalid": true | undefined
}

export interface FormFieldProps {
  readonly label: string
  readonly hint?: string
  // Empty or missing means "valid".
  readonly error?: string | null
  readonly children: (control: FieldControl) => ReactNode
}

// Prototype `.field`: label, control, hint, error. The error region is always
// in the page and starts empty, because a live region that appears together
// with its text is not reliably announced.
export function FormField({
  label,
  hint,
  error,
  children,
}: FormFieldProps): JSX.Element {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const message = error ?? ""

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        "aria-describedby": hint ? `${hintId} ${errorId}` : errorId,
        "aria-invalid": message === "" ? undefined : true,
      })}
      {hint ? (
        <p className="hint" id={hintId}>
          {hint}
        </p>
      ) : null}
      <p className="err" id={errorId} role="alert">
        {message}
      </p>
    </div>
  )
}
