import { figureAlt, type Figure } from "@pp/common"
import { useId } from "react"
import {
  FIGURE_FIELDS,
  FIGURE_KINDS,
  defaultFigure,
  figureFromForm,
  type FigureForm,
  type FigureKind,
} from "../lib/question-form.js"
import { FigureView } from "./FigureView.js"

export interface FigureEditorProps {
  readonly figure: FigureForm | null
  readonly onChange: (next: FigureForm | null) => void
  readonly error?: string
}

const SIZE_HINT = "Enter sizes above zero to see the figure."

/**
 * Drawn from the numbers, so the picture always matches the question. The sizes are
 * strings while the author types; `figureFromForm` decides whether they describe a figure.
 */
export function FigureEditor({ figure, onChange, error }: FigureEditorProps) {
  const id = useId()
  const errorId = `${id}-error`
  const hintId = `${id}-hint`
  const drawn: Figure | null = figureFromForm(figure)
  const message = error ?? ""
  const describedBy = figure && !drawn ? `${hintId} ${errorId}` : errorId

  return (
    <fieldset className="stack">
      <legend className="h2">Figure</legend>
      <p className="hint">
        Drawn from the numbers, so the picture always matches the question. “Not
        drawn to scale” is added under it.
      </p>
      <div className="field">
        <label htmlFor={`${id}-kind`}>Shape</label>
        <select
          className="input"
          id={`${id}-kind`}
          value={figure?.kind ?? ""}
          onChange={(event) => {
            const kind = event.target.value as FigureKind | ""

            onChange(kind === "" ? null : defaultFigure(kind))
          }}
        >
          {FIGURE_KINDS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {figure ? (
        <>
          <div className="two grid">
            {FIGURE_FIELDS[figure.kind].map(([key, label]) => (
              <div className="field" key={key}>
                <label htmlFor={`${id}-${key}`}>{label}</label>
                <input
                  aria-describedby={describedBy}
                  aria-invalid={drawn ? undefined : true}
                  className="input"
                  id={`${id}-${key}`}
                  inputMode="decimal"
                  value={(figure as unknown as Record<string, string>)[key]}
                  onChange={(event) =>
                    onChange({
                      ...figure,
                      [key]: event.target.value,
                    } as FigureForm)
                  }
                />
              </div>
            ))}
          </div>
          <div className="stack">
            {drawn ? (
              <>
                <FigureView figure={drawn} />
                <p className="hint">
                  Learners who cannot see it hear: “{figureAlt(drawn)}”
                </p>
              </>
            ) : (
              <p className="hint" id={hintId}>
                {SIZE_HINT}
              </p>
            )}
          </div>
        </>
      ) : null}
      <p className="err" id={errorId} role="alert">
        {message}
      </p>
    </fieldset>
  )
}
