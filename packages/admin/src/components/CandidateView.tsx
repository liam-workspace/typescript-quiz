import type { ContentBlock, GeometryFigure } from "@pp/common"
import type { JSX } from "react"
import type { MathCandidateChoice } from "../lib/math-types.js"
import { FigureView } from "./FigureView.js"
import { MathContent } from "./MathContent.js"

export interface CandidateViewProps {
  readonly prompt: readonly ContentBlock[] | null
  readonly figure: GeometryFigure | null
  readonly choices: readonly MathCandidateChoice[] | null
  readonly solution: readonly ContentBlock[] | null
}

export function CandidateView({
  prompt,
  figure,
  choices,
  solution,
}: CandidateViewProps): JSX.Element {
  return (
    <div className="stack lg">
      <div className="card learner">
        <p className="eyebrow">What learners see</p>
        <p className="lprompt">
          {prompt?.length ? (
            <MathContent blocks={prompt} />
          ) : (
            "No learner presentation is available."
          )}
        </p>
        <FigureView figure={figure} />
        {choices?.map((choice, index) => (
          <div
            key={index}
            className={choice.isCorrect ? "lchoice ok" : "lchoice"}
          >
            <b>{"ABCDEFGH"[index] ?? index + 1}</b>
            <span className="break">
              <MathContent
                blocks={
                  choice.labelBlocks.length > 0
                    ? choice.labelBlocks
                    : [{ kind: "text", value: choice.label }]
                }
              />
            </span>
            {choice.isCorrect ? (
              <span className="chip good" style={{ marginLeft: "auto" }}>
                Correct
              </span>
            ) : null}
          </div>
        ))}
      </div>
      <div className="card">
        <p className="eyebrow">Worked solution</p>
        {solution?.length ? (
          <MathContent blocks={solution} />
        ) : (
          <p className="hint">No worked solution is available.</p>
        )}
      </div>
    </div>
  )
}
