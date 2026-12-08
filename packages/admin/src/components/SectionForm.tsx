import { SECTION_TYPES, type SectionFormValue } from "../lib/section-form.js"
import type { FormProblem } from "../lib/question-form.js"

export interface SectionFormProps {
  readonly value: SectionFormValue
  readonly onChange: (next: SectionFormValue) => void
  readonly onSave: () => void
  readonly onRemove: () => void
  readonly busy: boolean
  readonly problems: readonly FormProblem[]
  readonly quizMinutes: number
}

export function SectionForm({
  value,
  onChange,
  onSave,
  onRemove,
  busy,
  problems,
  quizMinutes,
}: SectionFormProps) {
  const set = <K extends keyof SectionFormValue>(
    key: K,
    next: SectionFormValue[K],
  ) => onChange({ ...value, [key]: next })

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
        <label htmlFor="sf-title">Section title</label>
        <input
          className="input"
          id="sf-title"
          value={value.title}
          onChange={(e) => set("title", e.target.value)}
        />
      </div>
      <div className="two grid">
        <div className="field">
          <label htmlFor="sf-type">Type</label>
          <select
            className="input"
            id="sf-type"
            value={value.type}
            onChange={(e) =>
              set("type", e.target.value as SectionFormValue["type"])
            }
          >
            {SECTION_TYPES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="sf-minutes">Time limit (minutes)</label>
          <input
            className="input"
            id="sf-minutes"
            inputMode="decimal"
            value={value.minutes}
            onChange={(e) => set("minutes", e.target.value)}
          />
          <p className="hint">
            The quiz total is the sum of its sections: {quizMinutes} minutes
            now.
          </p>
        </div>
      </div>
      <div className="card">
        <h2 className="h2">Rules</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={value.forward}
            onChange={(e) => set("forward", e.target.checked)}
          />
          Forward only (no going back)
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={value.change}
            onChange={(e) => set("change", e.target.checked)}
          />
          Learners may change an answer
        </label>
        {value.type === "listening" ? (
          <div className="field">
            <label htmlFor="sf-plays">Plays per recording</label>
            <input
              className="input"
              id="sf-plays"
              type="number"
              min={1}
              placeholder="Unlimited"
              value={value.maxPlays}
              onChange={(e) => set("maxPlays", e.target.value)}
            />
            <p className="hint">Leave empty for no limit.</p>
          </div>
        ) : null}
      </div>
      <div className="field">
        <label htmlFor="sf-ins">Instructions shown before the section</label>
        <textarea
          className="input"
          id="sf-ins"
          rows={3}
          value={value.instructions}
          onChange={(e) => set("instructions", e.target.value)}
        />
        <p className="hint">One instruction per line.</p>
      </div>
      <div className="stickyactions">
        <div role="alert">
          {problems.length > 0 ? (
            <div className="notice bad">
              <span>{problems.map((p) => p.message).join(" ")}</span>
            </div>
          ) : null}
        </div>
        <div className="actions">
          <button className="btn danger sec" type="button" onClick={onRemove}>
            Remove section
          </button>
          <button className="btn" type="submit" disabled={busy}>
            Save
          </button>
        </div>
      </div>
    </form>
  )
}
