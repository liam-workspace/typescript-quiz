import type { JSX, ReactNode } from "react"

export interface FieldProps {
  readonly id: string
  readonly "aria-describedby": string
  readonly "aria-invalid"?: true
}

export function MathField({
  id,
  label,
  hint,
  error,
  children,
}: {
  readonly id: string
  readonly label: string
  readonly hint?: string
  readonly error?: string
  readonly children: (props: FieldProps) => ReactNode
}): JSX.Element {
  const describedBy = [hint ? `${id}-hint` : "", `${id}-err`]
    .filter(Boolean)
    .join(" ")

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        "aria-describedby": describedBy,
        ...(error ? { "aria-invalid": true as const } : {}),
      })}
      {hint ? (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
      {/* Always mounted, so a message that appears later is announced. */}
      <p className="err" id={`${id}-err`} role="alert">
        {error ?? ""}
      </p>
    </div>
  )
}
