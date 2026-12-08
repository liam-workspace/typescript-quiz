import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import "../i18n.js"
import type { MathCandidateSummary } from "../lib/math-types.js"
import { MakeQuizForm } from "./MakeQuizForm.js"

const text = (value: string) => ({ kind: "text" as const, value })
const candidate = (
  id: string,
  prompt: string,
  figure: MathCandidateSummary["figure"] = null,
): MathCandidateSummary => ({
  id,
  requestId: "r1",
  status: "approved",
  promptBlocks: [text(prompt)],
  choices: [],
  solutionBlocks: [],
  contentHash: "h",
  validation: { valid: true, errors: [], source: "math" },
  reviewReason: null,
  reviewerSubject: null,
  reviewedAt: null,
  testVersionId: null,
  createdAt: "2026-12-02T08:00:00Z",
  family: figure ? "rectangle_area" : "fraction_addition",
  figure,
})
const shapes = [
  candidate("c1", "What is the area of this rectangle?", {
    kind: "rect",
    w: 9,
    h: 4,
  }),
  candidate("c2", "What is the area of this rectangle?", {
    kind: "rect",
    w: 6,
    h: 3,
  }),
]

describe("MakeQuizForm", () => {
  it("lists every approved question ticked, suggests a title from the figures and submits the ticked ones in order", async () => {
    const onSubmit = vi.fn()

    render(
      <MakeQuizForm
        candidates={shapes}
        error=""
        busy={false}
        onSubmit={onSubmit}
      />,
    )

    expect(screen.getAllByRole("checkbox")).toHaveLength(2)
    expect(
      screen
        .getAllByRole("checkbox")
        .every((box) => (box as HTMLInputElement).checked),
    ).toBe(true)
    expect(screen.getByLabelText("Quiz title")).toHaveValue("Shape Practice")
    expect(screen.getByLabelText("Time limit (minutes)")).toHaveValue(10)
    await userEvent.click(screen.getAllByRole("checkbox")[1])
    await userEvent.click(
      screen.getByRole("button", { name: "Create draft quiz" }),
    )

    expect(onSubmit).toHaveBeenCalledWith({
      candidateIds: ["c1"],
      title: "Shape Practice",
      minutes: "10",
      level: "primary-step-1",
    })
  })

  it("suggests a plain title when any question has no figure, and shows an error and busy state", () => {
    const view = render(
      <MakeQuizForm
        candidates={[...shapes, candidate("c3", "What is 1/2 + 1/2?")]}
        error="A quiz with this title already exists."
        busy={false}
        onSubmit={vi.fn()}
      />,
    )

    expect(screen.getByLabelText("Quiz title")).toHaveValue("Math Practice")
    expect(
      screen.getByText("A quiz with this title already exists."),
    ).toBeInTheDocument()
    view.rerender(
      <MakeQuizForm candidates={shapes} error="" busy onSubmit={vi.fn()} />,
    )
    expect(
      screen.getByRole("button", { name: "Create draft quiz" }),
    ).toBeDisabled()
  })
})
