import katex from "katex"

const unsafeCommand =
  /\\(?:href|url|includegraphics|htmlClass|htmlId|htmlStyle|htmlData|def|gdef|edef|xdef|let|futurelet|newcommand|renewcommand|providecommand|global)(?![a-z])/u

/**
 * The one definition of "this formula can be shown": same KaTeX options as math
 * import and the learner app's `MathContent`. `null` means it cannot.
 */
export function renderFormula(tex: string, display: boolean): string | null {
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
