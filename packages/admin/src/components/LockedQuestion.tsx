import "katex/dist/katex.min.css"
import { formatInlineMath, type VersionQuestion } from "@pp/common"
import { renderInlineHtml } from "../lib/formula.js"
import { formFromQuestion } from "../lib/question-form.js"
import { Icon } from "./Icon.js"
import { LearnerPreview } from "./LearnerPreview.js"

export interface LockedQuestionProps {
  readonly question: VersionQuestion
  readonly onRemove: () => void
}

/** A generated math question with a checked answer: shown, never edited. It can be moved or removed. */
export function LockedQuestion({ question, onRemove }: LockedQuestionProps) {
  const form = formFromQuestion(question)
  const solution = question.solutionBlocks
    ? renderInlineHtml(formatInlineMath(question.solutionBlocks, ""))
    : null

  return (
    <div className="stack lg">
      <p className="notice info">
        <Icon name="lock" />
        <span>
          This generated question has a checked answer and worked solution, so
          its text is locked. You can move it, or remove it and add a new one.
        </span>
      </p>
      <div className="card">
        <LearnerPreview
          prompt={form.prompt}
          type={form.type}
          figure={question.figure}
          choices={form.choices}
        />
      </div>
      {solution?.ok ? (
        <div className="solution card">
          <p className="eyebrow">Worked solution</p>
          <p
            // KaTeX output with trust disabled, or escaped text.
            // eslint-disable-next-line react/no-danger
            dangerouslySetInnerHTML={{ __html: solution.html }}
          />
        </div>
      ) : null}
      <div className="actions">
        <button className="btn danger sec" type="button" onClick={onRemove}>
          <Icon name="trash" size="sm" />
          Remove question
        </button>
      </div>
    </div>
  )
}
