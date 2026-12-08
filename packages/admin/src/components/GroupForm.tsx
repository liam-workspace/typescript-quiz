import type { GroupFormValue } from "../lib/group-form.js"
import type { FormProblem } from "../lib/question-form.js"
import { Icon } from "./Icon.js"

const KINDS: ReadonlyArray<readonly [GroupFormValue["kind"], string]> = [
  ["none", "None"],
  ["audio", "Recording"],
  ["passage", "Reading passage"],
  ["image", "Picture"],
  ["mixed", "Passage and picture"],
]

export interface GroupFormProps {
  readonly value: GroupFormValue
  readonly onChange: (next: GroupFormValue) => void
  readonly onSave: () => void
  readonly onRemove: () => void
  readonly onPickMedia: () => void
  readonly busy: boolean
  readonly problems: readonly FormProblem[]
  readonly sectionMaxPlays: number | null
  readonly questionCount: number
}

export function GroupForm({
  value,
  onChange,
  onSave,
  onRemove,
  onPickMedia,
  busy,
  problems,
  sectionMaxPlays,
  questionCount,
}: GroupFormProps) {
  const set = <K extends keyof GroupFormValue>(
    key: K,
    next: GroupFormValue[K],
  ) => onChange({ ...value, [key]: next })
  const wantsMedia =
    value.kind === "audio" || value.kind === "image" || value.kind === "mixed"
  const mediaLabel = value.kind === "audio" ? "Recording" : "Picture"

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
        <label htmlFor="gf-kind">Material shown with these questions</label>
        <select
          className="input"
          id="gf-kind"
          value={value.kind}
          onChange={(e) =>
            onChange({
              ...value,
              kind: e.target.value as GroupFormValue["kind"],
              mediaFilename: "",
            })
          }
        >
          {KINDS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      {value.kind !== "none" ? (
        <div className="field">
          <label htmlFor="gf-title">Title (optional)</label>
          <input
            className="input"
            id="gf-title"
            value={value.title}
            onChange={(e) => set("title", e.target.value)}
          />
        </div>
      ) : null}
      {value.kind === "passage" || value.kind === "mixed" ? (
        <div className="field">
          <label htmlFor="gf-text">Passage</label>
          <textarea
            className="input"
            id="gf-text"
            rows={6}
            value={value.bodyText}
            onChange={(e) => set("bodyText", e.target.value)}
          />
        </div>
      ) : null}
      {wantsMedia ? (
        <div className="field">
          <span className="label">{mediaLabel}</span>
          <div className="card row wrapf">
            <span className="ticon">
              <Icon name={value.kind === "audio" ? "headphones" : "image"} />
            </span>
            <span className="break grow">
              {value.mediaFilename || "Nothing chosen"}
            </span>
            <button className="btn sec" type="button" onClick={onPickMedia}>
              {value.mediaFilename ? "Change" : "Choose"}
            </button>
          </div>
        </div>
      ) : null}
      {value.kind === "audio" ? (
        <div className="field">
          <label htmlFor="gf-plays">Plays for this recording</label>
          <input
            className="input"
            id="gf-plays"
            type="number"
            min={1}
            placeholder={`Same as section (${sectionMaxPlays ?? "unlimited"})`}
            value={value.maxPlays}
            onChange={(e) => set("maxPlays", e.target.value)}
          />
          <p className="hint">
            A recording may only be stricter than its section.
          </p>
        </div>
      ) : null}
      <p className="meta">
        {questionCount} {questionCount === 1 ? "question" : "questions"} in this
        group.
      </p>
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
            Remove group
          </button>
          <button className="btn" type="submit" disabled={busy}>
            Save
          </button>
        </div>
      </div>
    </form>
  )
}
