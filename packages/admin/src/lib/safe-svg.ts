import { isSafeInlineSvg } from "@pp/common"

/** The most the server accepts for one picture. */
const MAX_SVG = 20_000

/**
 * True only for an inline picture the server's own allowlist accepts. Anything else (a script, an
 * on* handler, a javascript: link, a foreignObject) must never be put into the page.
 */
export const isSafeChoiceSvg = (svg: string): boolean =>
  svg.length > 0 &&
  svg.length <= MAX_SVG &&
  /^\s*<svg[\s>]/iu.test(svg) &&
  isSafeInlineSvg(svg)
