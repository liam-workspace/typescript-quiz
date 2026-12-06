import type { JSX } from "react"

export interface QuizOption {
  readonly id: string
  readonly title: string
}

export interface QuizSelectProps {
  readonly options: readonly QuizOption[]
  // The quiz now in force, which may be missing from `options` (more than one
  // page of quizzes, or the list failed to load).
  readonly value: string | undefined
  readonly onChange: (testId: string | undefined) => void
}

export function QuizSelect({
  options,
  value,
  onChange,
}: QuizSelectProps): JSX.Element {
  const known =
    value === undefined || options.some((option) => option.id === value)

  return (
    <>
      <label className="sr" htmlFor="result-quiz">
        Quiz
      </label>
      <select
        className="input"
        id="result-quiz"
        value={value ?? ""}
        onChange={(event) => {
          onChange(event.target.value === "" ? undefined : event.target.value)
        }}
      >
        <option value="">All quizzes</option>
        {known ? null : <option value={value}>Selected quiz</option>}
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.title}
          </option>
        ))}
      </select>
    </>
  )
}
