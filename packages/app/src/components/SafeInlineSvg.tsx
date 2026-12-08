import { isSafeInlineSvg } from "@pp/common"

/** The most the server accepts for one picture. */
const MAX_SVG = 20_000

/**
 * True only for an inline picture the server's own fail-closed allowlist accepts. Stored rows are
 * not re-validated, so every learner-side sink checks again at render time.
 */
export const isSafeSvg = (svg: string): boolean =>
  svg.length > 0 &&
  svg.length <= MAX_SVG &&
  /^\s*<svg[\s>]/iu.test(svg) &&
  isSafeInlineSvg(svg)

interface SafeInlineSvgProps {
  readonly svg: string
  readonly className: string
}

/**
 * The one place the learner app puts stored SVG into the page. An unsafe value renders an empty
 * placeholder of the same class and never reaches the DOM as markup.
 */
export function SafeInlineSvg({ svg, className }: SafeInlineSvgProps) {
  if (!isSafeSvg(svg)) {
    return (
      <span aria-hidden="true" className={className} data-svg-refused="true" />
    )
  }

  return (
    <span
      aria-hidden="true"
      className={className}
      // eslint-disable-next-line react/no-danger -- gated by isSafeSvg above
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}
