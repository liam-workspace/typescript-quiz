import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { FigureEditor } from "./FigureEditor.js"

afterEach(cleanup)

describe("FigureEditor", () => {
  it("offers the five shapes and starts a kind from its sample numbers", async () => {
    const onChange = vi.fn()

    render(<FigureEditor figure={null} onChange={onChange} />)

    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "No figure",
      "Rectangle with two sides",
      "Triangle with two known angles",
      "Circle with a radius",
      "One angle",
    ])
    await userEvent.selectOptions(screen.getByLabelText("Shape"), "triangle")
    expect(onChange).toHaveBeenCalledWith({
      kind: "triangle",
      a: "50",
      b: "60",
    })
    await userEvent.selectOptions(screen.getByLabelText("Shape"), "")
    expect(onChange).toHaveBeenLastCalledWith(null)
  })

  it("shows the fields of the kind, and reports each edit with the other numbers kept", async () => {
    const onChange = vi.fn()

    render(
      <FigureEditor
        figure={{ kind: "rect", w: "8", h: "5" }}
        onChange={onChange}
      />,
    )

    expect(screen.getByLabelText("Length (cm)")).toHaveValue("8")
    expect(screen.getByLabelText("Width (cm)")).toHaveValue("5")
    await userEvent.type(screen.getByLabelText("Width (cm)"), "0")
    expect(onChange).toHaveBeenLastCalledWith({ kind: "rect", w: "8", h: "50" })
  })

  it("draws the figure and reads out what a learner who cannot see it hears", () => {
    render(
      <FigureEditor
        figure={{ kind: "rect", w: "8", h: "5" }}
        onChange={vi.fn()}
      />,
    )

    expect(
      screen.getByRole("img", { name: /Rectangle, 8 cm long and 5 cm wide/ }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Learners who cannot see it hear/),
    ).toHaveTextContent(
      "Rectangle, 8 cm long and 5 cm wide. Not drawn to scale.",
    )
  })

  it.each([
    { kind: "rect", w: "0", h: "5" },
    { kind: "triangle", a: "100", b: "90" },
    { kind: "angle", deg: "180" },
  ] as const)("shows the hint instead of a drawing for %j", (figure) => {
    render(<FigureEditor figure={figure} onChange={vi.fn()} />)

    expect(
      screen.getByText("Enter sizes above zero to see the figure."),
    ).toBeInTheDocument()
    expect(screen.queryByRole("img")).toBeNull()
  })

  it("an angle may be asked for with a question mark", () => {
    render(
      <FigureEditor figure={{ kind: "angle", deg: "?" }} onChange={vi.fn()} />,
    )

    expect(
      screen.getByRole("img", {
        name: "An angle to find. Not drawn to scale.",
      }),
    ).toBeInTheDocument()
  })

  it("announces an error from the form", () => {
    render(
      <FigureEditor
        figure={{ kind: "rect", w: "8", h: "5" }}
        onChange={vi.fn()}
        error="The marked answer does not match the figure."
      />,
    )

    expect(screen.getByRole("alert")).toHaveTextContent(
      "The marked answer does not match the figure.",
    )
  })

  it.each(["", "abc", "-3", "NaN", "1e999"])(
    "never throws on the half-typed width %j: a hint and no figure",
    (h) => {
      render(
        <FigureEditor
          figure={{ kind: "rect", w: "8", h }}
          onChange={vi.fn()}
        />,
      )

      expect(
        screen.getByText("Enter sizes above zero to see the figure."),
      ).toBeInTheDocument()
      expect(screen.queryByRole("img")).toBeNull()
    },
  )

  it("marks the fields invalid and ties them to the hint and the error only while there is no figure", () => {
    const { rerender } = render(
      <FigureEditor
        figure={{ kind: "rect", w: "0", h: "5" }}
        onChange={vi.fn()}
        error="Fix it."
      />,
    )
    const field = screen.getByLabelText("Length (cm)")
    const ids = (field.getAttribute("aria-describedby") ?? "").split(" ")

    expect(field).toHaveAttribute("aria-invalid", "true")
    expect(ids).toHaveLength(2)
    expect(document.getElementById(ids[0] ?? "")).toHaveTextContent(
      "Enter sizes above zero",
    )
    expect(document.getElementById(ids[1] ?? "")).toHaveTextContent("Fix it.")
    rerender(
      <FigureEditor
        figure={{ kind: "rect", w: "8", h: "5" }}
        onChange={vi.fn()}
        error="Fix it."
      />,
    )
    expect(screen.getByLabelText("Length (cm)")).not.toHaveAttribute(
      "aria-invalid",
    )
    expect(
      (
        screen.getByLabelText("Length (cm)").getAttribute("aria-describedby") ??
        ""
      ).split(" "),
    ).toHaveLength(1)
  })

  it("shows no size fields and keeps an empty alert region when there is no figure", () => {
    render(<FigureEditor figure={null} onChange={vi.fn()} />)

    expect(screen.queryByLabelText("Length (cm)")).toBeNull()
    expect(screen.getByRole("alert")).toBeEmptyDOMElement()
  })
})
