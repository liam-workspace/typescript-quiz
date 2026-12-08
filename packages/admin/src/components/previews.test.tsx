import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { renderInlineHtml } from "../lib/formula.js"
import { FigureView } from "./FigureView.js"
import { FormulaPreview } from "./FormulaPreview.js"
import { LearnerPreview } from "./LearnerPreview.js"

afterEach(cleanup)

describe("renderInlineHtml", () => {
  it("renders formulas with KaTeX and escapes the text around them", () => {
    const out = renderInlineHtml("1 < 2 and $\\frac{1}{2}$")

    expect(out.ok && out.html).toContain("1 &lt; 2 and ")
    expect(out.ok && out.html).toContain("katex")
  })

  it.each([
    ["Costs 5$", "A formula is missing its closing $ sign."],
    ["Empty $$", "A formula between $ signs is empty."],
    [
      "Bad $\\frac{1}{$",
      "This formula cannot be shown. Check the braces and $ signs.",
    ],
    [
      "Bad $\\href{x}{y}$",
      "This formula cannot be shown. Check the braces and $ signs.",
    ],
  ])("%s is refused", (source, message) => {
    expect(renderInlineHtml(source)).toEqual({ ok: false, message })
  })

  it("refuses a formula that is too long or only blank", () => {
    const long = `$${"x".repeat(4097)}$`

    expect(renderInlineHtml(long).ok).toBe(false)
    expect(renderInlineHtml("$   $").ok).toBe(false)
  })

  it("escapes ampersands and quotes in text", () => {
    const out = renderInlineHtml('a & "b" > c')

    expect(out).toEqual({ ok: true, html: "a &amp; &quot;b&quot; &gt; c" })
  })
})

describe("FormulaPreview", () => {
  it("says nothing about text without a formula", () => {
    const { container } = render(<FormulaPreview source="Plain text" />)

    expect(container).toBeEmptyDOMElement()
  })

  it("shows the rendering, or says why not", () => {
    const { rerender } = render(<FormulaPreview source="Add $1+1$" />)

    expect(screen.getByText(/Shows as/)).toBeInTheDocument()
    rerender(<FormulaPreview source="Add $1+" />)
    expect(
      screen.getByText("A formula is missing its closing $ sign."),
    ).toBeInTheDocument()
  })
})

describe("FigureView", () => {
  it("draws a valid figure with its description and caption, and nothing for a bad one", () => {
    const { rerender, container } = render(
      <FigureView figure={{ kind: "circle", r: 6 }} />,
    )

    expect(
      screen.getByRole("img", {
        name: "Circle with a radius of 6 cm. Not drawn to scale.",
      }),
    ).toBeInTheDocument()
    expect(screen.getByText("Not drawn to scale")).toBeInTheDocument()
    rerender(<FigureView figure={{ kind: "circle", r: 0 }} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe("LearnerPreview", () => {
  it("shows the prompt with its formula, the figure, and lettered choices", () => {
    render(
      <LearnerPreview
        prompt="What is $2+2$ ?"
        type="single_choice"
        figure={{ kind: "rect", w: 8, h: 5 }}
        choices={[{ text: "4" }, { text: "$\\frac{8}{2}$" }]}
      />,
    )

    expect(document.querySelector(".lprompt .katex")).not.toBeNull()
    expect(
      screen.getByRole("img", { name: /Rectangle, 8 cm long and 5 cm wide/ }),
    ).toBeInTheDocument()
    expect(screen.getByText("A")).toBeInTheDocument()
    expect(screen.getByText("B")).toBeInTheDocument()
    expect(screen.queryByText("Select all that apply.")).toBeNull()
  })

  it("says so for a multi-choice question, and shows the material above", () => {
    render(
      <LearnerPreview
        prompt="Pick"
        type="multi_choice"
        figure={null}
        choices={[{ text: "a" }, { text: "b" }]}
        stimulus={{
          kind: "passage",
          title: "The Garden",
          bodyText: "Beans grow.",
        }}
      />,
    )

    expect(screen.getByText("Select all that apply.")).toBeInTheDocument()
    expect(screen.getByText("The Garden")).toBeInTheDocument()
    expect(screen.getByText("Beans grow.")).toBeInTheDocument()
  })

  it("falls back to Passage for an empty title and offers audio playback", () => {
    render(
      <LearnerPreview
        prompt="Listen"
        type="single_choice"
        figure={null}
        choices={[{ text: "a" }]}
        stimulus={{ kind: "audio", title: "", bodyText: "Transcript" }}
      />,
    )

    expect(screen.getByText("Passage")).toBeInTheDocument()
    expect(screen.getByText("Play recording")).toBeInTheDocument()
  })

  it("shows no material card without a body, and numbers choices past H", () => {
    const choices = Array.from({ length: 9 }, (_, i) => ({ text: `c${i}` }))

    render(
      <LearnerPreview
        prompt="Many"
        type="single_choice"
        figure={null}
        choices={choices}
        stimulus={{ kind: "passage", title: "T", bodyText: null }}
      />,
    )

    expect(screen.queryByText("T")).toBeNull()
    expect(screen.queryByText("Play recording")).toBeNull()
    expect(screen.getByText("H")).toBeInTheDocument()
    expect(screen.getByText("9")).toBeInTheDocument()
  })

  it("an unreadable formula shows as its source, not as a blank", () => {
    render(
      <LearnerPreview
        prompt="Bad $\\frac{1}{$"
        type="single_choice"
        figure={null}
        choices={[{ text: "a" }, { text: "b" }]}
      />,
    )

    expect(screen.getByText(/Bad/)).toBeInTheDocument()
  })
})

describe("LearnerPreview choice pictures", () => {
  const SAFE =
    '<svg viewBox="0 0 10 10" role="img"><circle cx="5" cy="5" r="4" fill="none" stroke="currentColor"/></svg>'
  const hostile = [
    [
      "a script element",
      '<svg viewBox="0 0 10 10"><script>alert(1)</script></svg>',
    ],
    [
      "an event handler",
      '<svg viewBox="0 0 10 10" onload="alert(1)"><circle cx="5" cy="5" r="4"/></svg>',
    ],
    [
      "a javascript: link",
      '<svg viewBox="0 0 10 10"><a href="javascript:alert(1)"><circle cx="5" cy="5" r="4"/></a></svg>',
    ],
    [
      "a tag hidden inside an attribute-looking text",
      '<svg viewBox="0 0 1 1"><text>x="</text><svg onload=alert(1)>"</text></svg>',
    ],
    [
      "a handler hidden after a single-quote in text",
      '<svg viewBox="0 0 9 9"><text>fill=\'</text><rect width="9" height="9" onmouseover=alert(1) />\'</text></svg>',
    ],
    [
      "a foreignObject",
      '<svg viewBox="0 0 10 10"><foreignObject><div onclick="x()">hi</div></foreignObject></svg>',
    ],
  ] as const

  it("draws a safe picture", () => {
    const { container } = render(
      <LearnerPreview
        prompt="Pick"
        type="single_choice"
        figure={null}
        choices={[{ text: "a", imageSvg: SAFE }]}
      />,
    )

    expect(container.querySelector(".lchoice svg circle")).not.toBeNull()
  })

  it.each(hostile)(
    "never puts %s into the page, and says why",
    (_name, svg) => {
      const { container } = render(
        <LearnerPreview
          prompt="Pick"
          type="single_choice"
          figure={null}
          choices={[{ text: "a", imageSvg: svg }, { text: "b" }]}
        />,
      )

      expect(
        container.querySelector(
          "svg, script, foreignObject, a, [onload], [onclick], [onmouseover]",
        ),
      ).toBeNull()
      expect(container.innerHTML).not.toMatch(/javascript:|alert\(1\)/u)
      expect(
        screen.getByText(
          /The picture on this choice cannot be shown because it is not a safe SVG/,
        ),
      ).toBeInTheDocument()
    },
  )
})
