import { figureHtml } from "@pp/common"

export function FigureView({ figure }: { readonly figure: unknown }) {
  const html = figureHtml(figure)

  if (html === null) {
    return null
  }

  return (
    <div
      className="fig-wrap"
      data-testid="question-figure"
      // Markup from @pp/common's renderer: validated numbers and fixed tags only.
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
