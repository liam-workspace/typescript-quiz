import type { QuizLevel } from "@pp/common"
import type { JSX } from "react"
import { FormField } from "./FormField.js"

export interface SettingsFormValue {
  title: string
  level: QuizLevel | null
}

export interface SettingsFormProps {
  readonly value: SettingsFormValue
  readonly onChange: (next: SettingsFormValue) => void
  readonly onSave: () => void
  readonly busy: boolean
  readonly error?: string
}

export function SettingsForm({
  value,
  onChange,
  onSave,
  busy,
  error,
}: SettingsFormProps): JSX.Element {
  return (
    <form
      className="stack lg"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        onSave()
      }}
    >
      <FormField label="Title" error={error}>
        {(control) => (
          <input
            {...control}
            className="input"
            value={value.title}
            onChange={(event) =>
              onChange({ ...value, title: event.target.value })
            }
          />
        )}
      </FormField>
      <FormField label="Level">
        {(control) => (
          <select
            {...control}
            className="input"
            value={value.level ?? ""}
            onChange={(event) =>
              onChange({
                ...value,
                level: (event.target.value || null) as QuizLevel | null,
              })
            }
          >
            <option value="primary-step-1">Step 1</option>
            <option value="primary-step-2">Step 2</option>
            <option value="">Not set</option>
          </select>
        )}
      </FormField>
      <div className="actions">
        <button className="btn" type="submit" disabled={busy}>
          Save
        </button>
      </div>
    </form>
  )
}
