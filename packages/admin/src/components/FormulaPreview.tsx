import "katex/dist/katex.min.css"
import { renderInlineHtml } from "../lib/formula.js"

export function FormulaPreview({ source }: { readonly source: string }) {
  if (!source.includes("$")) {
    return null
  }

  const out = renderInlineHtml(source)

  if (!out.ok) {
    return <span className="err">{out.message}</span>
  }

  return (
    <span className="hint">
      Shows as:{" "}
      <span
        // KaTeX output with trust disabled, or escaped text.
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: out.html }}
      />
    </span>
  )
}
