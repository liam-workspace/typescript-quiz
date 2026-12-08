import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { SafeInlineSvg } from "./SafeInlineSvg.js"

const HOSTILE_SVGS = [
  '<svg><text x="</text><svg onload=alert(1)>"</text></svg>',
  '<svg onload="alert(1)"><circle r="4" /></svg>',
  "<svg><script>alert(1)</script></svg>",
  "<img src=x onerror=alert(1)>",
] as const

describe("SafeInlineSvg", () => {
  afterEach(cleanup)

  it("renders a safe picture inline", () => {
    const { container } = render(
      <SafeInlineSvg
        className="choice-image"
        svg='<svg><circle r="4" /></svg>'
      />,
    )
    expect(container.querySelector("svg circle")).not.toBeNull()
  })

  it.each(HOSTILE_SVGS)("never puts %s into the DOM", (svg) => {
    const { container } = render(
      <SafeInlineSvg className="choice-image" svg={svg} />,
    )
    expect(container.querySelector("svg, script, img")).toBeNull()
    expect(container.innerHTML).not.toMatch(/onload|onerror|alert/u)
    expect(container.querySelector("[data-svg-refused]")).not.toBeNull()
  })
})
