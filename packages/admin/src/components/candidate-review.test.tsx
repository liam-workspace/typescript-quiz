import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import "../i18n.js"
import type { MathCandidateChoice } from "../lib/math-types.js"
import { CandidateChecks } from "./CandidateChecks.js"
import { CandidateView } from "./CandidateView.js"
import { ReviewActions } from "./ReviewActions.js"

const text = (value: string) => ({ kind: "text" as const, value })
const choice = (label: string, isCorrect = false): MathCandidateChoice => ({
  label,
  labelBlocks: [text(label)],
  isCorrect,
})

describe("CandidateView", () => {
  it("shows what learners see: prompt, figure, lettered choices, the right one marked, and the solution", () => {
    render(
      <CandidateView
        prompt={[text("What is the area of this rectangle?")]}
        figure={{ kind: "rect", w: 8, h: 5 }}
        choices={[choice("13 cm²"), choice("40 cm²", true)]}
        solution={[text("Area is length times width.")]}
      />,
    )

    expect(screen.getByText("What learners see")).toBeInTheDocument()
    expect(
      screen.getByText("What is the area of this rectangle?"),
    ).toBeInTheDocument()
    expect(screen.getByRole("img", { name: /8.*5|5.*8/u })).toBeInTheDocument()
    expect(screen.getByText("Not drawn to scale")).toBeInTheDocument()
    expect(screen.getByText("A")).toBeInTheDocument()
    expect(screen.getByText("40 cm²").closest(".lchoice")).toHaveClass("ok")
    expect(screen.getByText("13 cm²").closest(".lchoice")).not.toHaveClass("ok")
    expect(screen.getAllByText("Correct")).toHaveLength(1)
    expect(screen.getByText("Worked solution")).toBeInTheDocument()
    expect(screen.getByText("Area is length times width.")).toBeInTheDocument()
  })

  it("says so when there is no presentation or solution, and draws no figure", () => {
    render(
      <CandidateView
        prompt={null}
        figure={null}
        choices={null}
        solution={null}
      />,
    )

    expect(
      screen.getByText("No learner presentation is available."),
    ).toBeInTheDocument()
    expect(
      screen.getByText("No worked solution is available."),
    ).toBeInTheDocument()
    expect(screen.queryByRole("img")).not.toBeInTheDocument()
  })

  it("draws nothing for a malformed figure instead of unchecked markup", () => {
    render(
      <CandidateView
        prompt={[text("Q")]}
        figure={{ kind: "rect", w: 0, h: 5 }}
        choices={[choice("1", true)]}
        solution={null}
      />,
    )

    expect(screen.queryByRole("img")).not.toBeInTheDocument()
    expect(screen.queryByTestId("question-figure")).not.toBeInTheDocument()
  })

  it("falls back to the plain label when a choice has no blocks", () => {
    render(
      <CandidateView
        prompt={null}
        figure={null}
        choices={[{ label: "plain 7", labelBlocks: [], isCorrect: false }]}
        solution={null}
      />,
    )

    expect(screen.getByText("plain 7")).toBeInTheDocument()
  })
})

describe("CandidateChecks", () => {
  it("lists every check as Passed or Failed and explains why a candidate was held back", () => {
    render(
      <CandidateChecks
        checks={[
          { id: "answer", label: "Answer recomputed", passed: true },
          {
            id: "wording",
            label: "Wording matches the pattern",
            passed: false,
          },
        ]}
        errors={["The angles in the question text do not match the figure."]}
      />,
    )

    expect(
      screen.getByText("Answer recomputed").parentElement,
    ).toHaveTextContent("Passed")
    expect(
      screen.getByText("Wording matches the pattern").parentElement,
    ).toHaveTextContent("Failed")
    expect(
      screen.getByText(
        "The angles in the question text do not match the figure.",
      ),
    ).toBeInTheDocument()
  })

  it("shows no explanation block when nothing failed", () => {
    render(
      <CandidateChecks
        checks={[{ id: "answer", label: "Answer recomputed", passed: true }]}
        errors={[]}
      />,
    )

    expect(screen.queryByText("Why it was held back")).not.toBeInTheDocument()
  })
})

describe("ReviewActions", () => {
  it("passes the decision and the trimmed note", async () => {
    const onDecide = vi.fn()

    render(<ReviewActions busy={false} canApprove onDecide={onDecide} />)
    await userEvent.type(
      screen.getByLabelText("Note (optional)"),
      "  Too easy  ",
    )
    await userEvent.click(screen.getByRole("button", { name: "Ask again" }))
    await userEvent.click(screen.getByRole("button", { name: "Approve" }))
    await userEvent.click(screen.getByRole("button", { name: "Reject" }))

    expect(onDecide.mock.calls).toEqual([
      ["regeneration_requested", "Too easy"],
      ["approved", "Too easy"],
      ["rejected", "Too easy"],
    ])
  })

  it("blocks Approve with the reason while a check failed, but not the other two", async () => {
    const onDecide = vi.fn()

    render(
      <ReviewActions busy={false} canApprove={false} onDecide={onDecide} />,
    )

    const approve = screen.getByRole("button", { name: "Approve" })

    expect(approve).toBeDisabled()
    expect(approve).toHaveAccessibleDescription(
      "A failed check blocks approval.",
    )
    expect(screen.getByRole("button", { name: "Ask again" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Reject" })).toBeEnabled()
    await userEvent.click(approve)
    expect(onDecide).not.toHaveBeenCalled()
  })

  it("disables all three while a decision is being saved", () => {
    render(<ReviewActions busy canApprove onDecide={vi.fn()} />)

    for (const name of ["Approve", "Ask again", "Reject"]) {
      expect(screen.getByRole("button", { name })).toBeDisabled()
    }
  })
})
