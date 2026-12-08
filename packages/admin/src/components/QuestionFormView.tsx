import type { FormProblem, QuestionForm } from "../lib/question-form.js"
import { FigureEditor } from "./FigureEditor.js"
import { FormulaPreview } from "./FormulaPreview.js"
import { Icon } from "./Icon.js"

export interface QuestionFormViewProps {
  readonly value: QuestionForm
  readonly onChange: (next: QuestionForm) => void
  readonly onSave: () => void
  readonly onRemove: () => void
  readonly onPreview: () => void
  readonly busy: boolean
  readonly problems: readonly FormProblem[]
  readonly isNew: boolean
}

type Choice = QuestionForm["choices"][number]

export function QuestionFormView({
  value,
  onChange,
  onSave,
  onRemove,
  onPreview,
  busy,
  problems,
  isNew,
}: QuestionFormViewProps) {
  const set = <K extends keyof QuestionForm>(
    key: K,
    next: QuestionForm[K],
  ): void => onChange({ ...value, [key]: next })
  const setChoice = (index: number, patch: Partial<Choice>): void =>
    set(
      "choices",
      value.choices.map((c, i) => (i === index ? { ...c, ...patch } : c)),
    )
  const mark = (index: number, checked: boolean): void => {
    const isCorrect = (c: Choice, i: number): boolean => {
      if (value.type === "single_choice") {
        return i === index
      }

      return i === index ? checked : c.isCorrect
    }

    set(
      "choices",
      value.choices.map((c, i) => ({ ...c, isCorrect: isCorrect(c, i) })),
    )
  }
  const move = (index: number, by: -1 | 1): void => {
    const next = [...value.choices]

    ;[next[index], next[index + by]] = [next[index + by], next[index]]
    set("choices", next)
  }
  const figureError = problems.find((p) => p.field === "figure")?.message
  // The figure's own message is shown under the figure; the rest are listed together.
  const others = problems.filter((p) => p.field !== "figure")

  return (
    <form
      className="stack lg"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        onSave()
      }}
    >
      <div className="field">
        <label htmlFor="qf-prompt">Question</label>
        <textarea
          className="input"
          id="qf-prompt"
          rows={3}
          value={value.prompt}
          onChange={(e) => set("prompt", e.target.value)}
        />
        <FormulaPreview source={value.prompt} />
        <p className="hint">
          {"Put a formula between $ signs, for example $\\frac{1}{2}$."}
        </p>
      </div>
      <FigureEditor
        figure={value.figure}
        onChange={(figure) => set("figure", figure)}
        {...(figureError ? { error: figureError } : {})}
      />
      <div className="two grid">
        <div className="field">
          <label htmlFor="qf-type">Answer type</label>
          <select
            className="input"
            id="qf-type"
            value={value.type}
            onChange={(e) =>
              set("type", e.target.value as QuestionForm["type"])
            }
          >
            <option value="single_choice">One correct answer</option>
            <option value="multi_choice">Several correct answers</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="qf-points">Points</label>
          <input
            className="input"
            id="qf-points"
            inputMode="numeric"
            value={value.points}
            onChange={(e) => set("points", e.target.value)}
          />
        </div>
      </div>
      <div className="field">
        <label htmlFor="qf-tags">Tags</label>
        <input
          className="input"
          id="qf-tags"
          value={value.tags}
          onChange={(e) => set("tags", e.target.value)}
        />
        <p className="hint">Separate with commas.</p>
      </div>
      <fieldset className="stack">
        <legend className="h2">Choices</legend>
        <p className="hint">
          Mark the correct{" "}
          {value.type === "multi_choice" ? "answers" : "answer"}.
        </p>
        {value.choices.map((choice, index) => (
          <div
            className={`choiceedit ${choice.isCorrect ? "ok" : ""}`}
            key={index}
          >
            <input
              type={value.type === "multi_choice" ? "checkbox" : "radio"}
              name="correct"
              checked={choice.isCorrect}
              aria-label={`Choice ${String(index + 1)} is correct`}
              onChange={(e) => mark(index, e.target.checked)}
            />
            <div className="stack" style={{ gap: 4 }}>
              <label className="sr" htmlFor={`qf-choice-${String(index)}`}>
                Choice {index + 1} text
              </label>
              <input
                className="input"
                id={`qf-choice-${String(index)}`}
                value={choice.text}
                onChange={(e) => setChoice(index, { text: e.target.value })}
              />
              {choice.imageSvg ? (
                <span className="hint">
                  This choice has a picture, which is kept.
                </span>
              ) : null}
              <FormulaPreview source={choice.text} />
            </div>
            <div className="tools">
              <button
                className="iconbtn"
                type="button"
                aria-label={`Move choice ${String(index + 1)} up`}
                disabled={index === 0}
                onClick={() => move(index, -1)}
              >
                <Icon name="up" size="sm" />
              </button>
              <button
                className="iconbtn"
                type="button"
                aria-label={`Move choice ${String(index + 1)} down`}
                disabled={index >= value.choices.length - 1}
                onClick={() => move(index, 1)}
              >
                <Icon name="down" size="sm" />
              </button>
              <button
                className="iconbtn"
                type="button"
                aria-label={`Remove choice ${String(index + 1)}`}
                onClick={() =>
                  set(
                    "choices",
                    value.choices.filter((_, i) => i !== index),
                  )
                }
              >
                <Icon name="trash" size="sm" />
              </button>
            </div>
          </div>
        ))}
        <button
          className="btn ghost"
          type="button"
          onClick={() =>
            set("choices", [
              ...value.choices,
              { text: "", isCorrect: false, imageSvg: null },
            ])
          }
        >
          <Icon name="plus" size="sm" />
          Add choice
        </button>
      </fieldset>
      <div className="stickyactions">
        <div role="alert" aria-label="Problems">
          {others.length > 0 ? (
            <div className="notice bad">
              <Icon name="alert" />
              <span>{others.map((p) => p.message).join(" ")}</span>
            </div>
          ) : null}
        </div>
        <div className="actions">
          {isNew ? null : (
            <button className="btn danger sec" type="button" onClick={onRemove}>
              Remove
            </button>
          )}
          <button
            className="btn sec belowwide"
            type="button"
            onClick={onPreview}
          >
            <Icon name="eye" size="sm" />
            Preview
          </button>
          <button className="btn" type="submit" disabled={busy}>
            Save
          </button>
        </div>
      </div>
    </form>
  )
}
