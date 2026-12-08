import type { JSX, SubmitEvent } from "react"
import {
  MATH_LEVELS,
  defaultQuizTitle,
  type ImportFormValues,
} from "../lib/math-patterns.js"
import type { MathCandidateSummary } from "../lib/math-types.js"
import { MathContent } from "./MathContent.js"
import { MathField } from "./MathField.js"

const read = (data: FormData, key: string): string => {
  const value = data.get(key)

  return typeof value === "string" ? value : ""
}

export interface MakeQuizFormProps {
  readonly candidates: readonly MathCandidateSummary[]
  readonly error: string
  readonly busy: boolean
  readonly onSubmit: (values: ImportFormValues) => void
}

export function MakeQuizForm({
  candidates,
  error,
  busy,
  onSubmit,
}: MakeQuizFormProps): JSX.Element {
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)

    onSubmit({
      candidateIds: data
        .getAll("pick")
        .filter((value): value is string => typeof value === "string"),
      title: read(data, "title"),
      minutes: read(data, "minutes"),
      level: read(data, "level"),
    })
  }

  return (
    <form className="card stack lg" noValidate onSubmit={submit}>
      <fieldset className="stack" style={{ gap: 8 }}>
        <legend className="h2">Approved questions</legend>
        {candidates.map((candidate) => (
          <label key={candidate.id} className="pickrow">
            <input
              type="checkbox"
              name="pick"
              value={candidate.id}
              defaultChecked
            />
            <strong>
              {candidate.promptBlocks?.length ? (
                <MathContent blocks={candidate.promptBlocks} />
              ) : (
                "No learner presentation"
              )}
            </strong>
          </label>
        ))}
      </fieldset>
      <MathField id="mt" label="Quiz title">
        {(props) => (
          <input
            className="input"
            name="title"
            defaultValue={defaultQuizTitle(candidates)}
            {...props}
          />
        )}
      </MathField>
      <div className="two grid">
        <MathField id="mm" label="Time limit (minutes)">
          {(props) => (
            <input
              className="input"
              name="minutes"
              type="number"
              min={1}
              defaultValue={10}
              inputMode="numeric"
              {...props}
            />
          )}
        </MathField>
        <MathField id="ml" label="Level">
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
      <p className="err" role="alert">
        {error}
      </p>
      <div className="actions">
        <button
          className="btn"
          type="submit"
          disabled={busy}
          aria-busy={busy || undefined}
        >
          Create draft quiz
        </button>
      </div>
    </form>
  )
}
