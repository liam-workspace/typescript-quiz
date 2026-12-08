import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { FigureView } from "./FigureView.js"

afterEach(cleanup)

describe("FigureView", () => {
  it("draws the figure with its text alternative and the caption", () => {
    render(<FigureView figure={{ kind: "rect", w: 8, h: 5 }} />)

    expect(
      screen.getByRole("img", {
        name: "Rectangle, 8 cm long and 5 cm wide. Not drawn to scale.",
      }),
    ).toBeInTheDocument()
    expect(screen.getByText("Not drawn to scale")).toBeInTheDocument()
    expect(
      screen.getByTestId("question-figure").querySelector("script"),
    ).toBeNull()
  })

  it.each([
    { kind: "rect", w: 0, h: 5 },
    { kind: "triangle", a: 100, b: 100 },
    "rect",
    null,
    undefined,
  ])("draws nothing for %j", (figure) => {
    const { container } = render(<FigureView figure={figure} />)

    expect(container).toBeEmptyDOMElement()
  })
})
