import { parseInlineMath } from "@pp/common"
import katex from "katex"

const unsafeCommand =
  /\\(?:href|url|includegraphics|htmlClass|htmlId|htmlStyle|htmlData|def|gdef|edef|xdef|let|futurelet|newcommand|renewcommand|providecommand|global)(?![a-z])/u
const BAD = "This formula cannot be shown. Check the braces and $ signs."

const escapeHtml = (s: string): string =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")

/** The same KaTeX options the server and the learner app use: what shows here shows there. */
export function renderTex(tex: string, display: boolean): string | null {
  if (tex.length > 4096 || tex.trim() === "" || unsafeCommand.test(tex)) {
    return null
  }

  try {
    return katex.renderToString(tex, {
      displayMode: display,
      trust: false,
      throwOnError: true,
      strict: "error",
      maxExpand: 100,
      maxSize: 10,
      output: "htmlAndMathml",
    })
  } catch {
    return null
  }
}

export function renderInlineHtml(
  source: string,
): { ok: true; html: string } | { ok: false; message: string } {
  const parsed = parseInlineMath(source)

  if (!parsed.ok) {
    return parsed
  }

  let html = ""

  for (const block of parsed.blocks) {
    if (block.kind === "text") {
      html += escapeHtml(block.value)

      continue
    }

    const markup = renderTex(block.tex, false)

    if (markup === null) {
      return { ok: false, message: BAD }
    }

    html += markup
  }

  return { ok: true, html }
}
