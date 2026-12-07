import "katex/dist/katex.min.css"
import { renderInlineHtml } from "../lib/formula.js"
import { FigureView } from "./FigureView.js"

export interface PreviewStimulus {
  readonly kind: "audio" | "passage" | "image" | "mixed" | "none"
  readonly title?: string | null
  readonly bodyText?: string | null
}

export interface LearnerPreviewProps {
  readonly prompt: string
  readonly type: "single_choice" | "multi_choice"
  readonly figure: unknown
  readonly choices: ReadonlyArray<{ readonly text: string }>
  readonly stimulus?: PreviewStimulus
}

function Rich({
  source,
  className,
}: {
  readonly source: string
  readonly className?: string
}) {
  const out = renderInlineHtml(source)

  if (!out.ok) {
    return <span className={className}>{source}</span>
  }

  return (
    <span
      className={className}
      // KaTeX output with trust disabled, or escaped text.
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: out.html }}
    />
  )
}

/** What a learner sees for one question: the material, the prompt, the figure, the choices. */
export function LearnerPreview({
  prompt,
  type,
  figure,
  choices,
  stimulus,
}: LearnerPreviewProps) {
  return (
    <div className="learner">
      {stimulus?.kind === "audio" ? (
        <div className="btn block" style={{ pointerEvents: "none" }}>
          Play recording
        </div>
      ) : null}
      {stimulus?.bodyText ? (
        <div className="card">
          {/* eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty title falls back to "Passage" as in the prototype */}
          <strong>{stimulus.title || "Passage"}</strong>
          <p>{stimulus.bodyText}</p>
        </div>
      ) : null}
      <p className="lprompt">
        <Rich source={prompt} />
      </p>
      <FigureView figure={figure} />
      {type === "multi_choice" ? (
        <p className="meta">Select all that apply.</p>
      ) : null}
      {choices.map((choice, index) => (
        <div className="lchoice" key={index}>
          <b>{"ABCDEFGH"[index] ?? index + 1}</b>
          <Rich source={choice.text} className="break" />
        </div>
      ))}
    </div>
  )
}
