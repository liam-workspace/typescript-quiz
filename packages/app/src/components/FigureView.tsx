import { figureHtml } from "@pp/common"

export interface FigureViewProps {
  readonly figure: unknown
}

/**
 * A geometry figure with its text alternative (the svg's accessible name) and the
 * caption "Not drawn to scale". The markup is built by `figureHtml` from validated
 * numbers only, never from stored text, so injecting it is safe.
 */
export function FigureView({ figure }: FigureViewProps) {
  const html = figureHtml(figure)

  if (html === null) {
    return null
  }

  return (
    <div
      className="fig-wrap"
      data-testid="question-figure"
      // eslint-disable-next-line react/no-danger -- markup from @pp/common's renderer
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
