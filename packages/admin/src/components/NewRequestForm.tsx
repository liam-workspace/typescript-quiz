import type { JSX, SubmitEvent } from "react"
import {
  MATH_LEVELS,
  MATH_PATTERNS,
  tagFor,
  type RequestFormErrors,
  type RequestFormValues,
} from "../lib/math-patterns.js"
import { MathField } from "./MathField.js"

const read = (data: FormData, key: string): string => {
  const value = data.get(key)

  return typeof value === "string" ? value : ""
}

export interface NewRequestFormProps {
  readonly pattern: string
  readonly onPatternChange: (code: string) => void
  readonly errors: RequestFormErrors
  readonly busy: boolean
  readonly onSubmit: (values: RequestFormValues) => void
}

export function NewRequestForm({
  pattern,
  onPatternChange,
  errors,
  busy,
  onSubmit,
}: NewRequestFormProps): JSX.Element {
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)

    onSubmit({
      templateCode: read(data, "templateCode"),
      count: read(data, "count"),
      level: read(data, "level"),
      tags: read(data, "tags"),
      solutionPolicy: read(data, "solutionPolicy"),
    })
  }

  return (
    <form className="card stack lg" noValidate onSubmit={submit}>
      <MathField id="t" label="Pattern">
        {(props) => (
          <select
            className="input"
            name="templateCode"
            value={pattern}
            onChange={(event) => {
              onPatternChange(event.target.value)
            }}
            {...props}
          >
            {MATH_PATTERNS.map((entry) => (
              <option key={entry.code} value={entry.code}>
                {entry.label}
              </option>
            ))}
          </select>
        )}
      </MathField>
      <div className="two grid">
        <MathField id="n" label="How many (1 to 20)" error={errors.count}>
          {(props) => (
            <input
              className="input"
              name="count"
              type="number"
              min={1}
              max={20}
              defaultValue={5}
              inputMode="numeric"
              {...props}
            />
          )}
        </MathField>
        <MathField id="lv" label="Level">
          {(props) => (
            <select
              className="input"
              name="level"
              defaultValue="primary-step-1"
              {...props}
            >
              {MATH_LEVELS.map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}
                </option>
              ))}
            </select>
          )}
        </MathField>
      </div>
      <MathField
        id="tags"
        label="Learning goals"
        hint="Separate with commas. Difficulty is introductory. Language is English."
        error={errors.tags}
      >
        {(props) => (
          <input
            key={pattern}
            className="input"
            name="tags"
            defaultValue={tagFor(pattern)}
            {...props}
          />
        )}
      </MathField>
      <fieldset>
        <legend className="h2">Worked solutions</legend>
        <label className="check">
          <input
            type="radio"
            name="solutionPolicy"
            value="after_test"
            defaultChecked
          />
          Show after the test
        </label>
        <label className="check">
          <input type="radio" name="solutionPolicy" value="hidden" />
          Keep hidden
        </label>
      </fieldset>
      {errors.form ? (
        <p className="err" role="alert">
          {errors.form}
        </p>
      ) : null}
      <div className="actions">
        <button
          className="btn"
          type="submit"
          disabled={busy}
          aria-busy={busy || undefined}
        >
          Generate
        </button>
      </div>
    </form>
  )
}
