import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import "../i18n.js"
import type {
  MathCandidateSummary,
  MathGenerationRequest,
} from "../lib/math-types.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { MathField } from "./MathField.js"
import { MathFrame } from "./MathFrame.js"
import { MathRequestList } from "./MathRequestList.js"
import { NewRequestForm } from "./NewRequestForm.js"
import { CandidateList } from "./CandidateList.js"

const request = (
  over: Partial<MathGenerationRequest>,
): MathGenerationRequest => ({
  id: "r1",
  templateId: null,
  parameters: {
    templateCode: "rectangle-area-v1",
    count: 5,
    curriculumBrief: { level: "primary-step-1" },
  },
  provider: "local",
  model: "template-v1",
  promptTemplateVersion: "1",
  seed: "s",
  createdAt: "2026-12-02T08:00:00Z",
  status: "completed",
  candidateCount: 5,
  validCount: 5,
  inReviewCount: 4,
  ...over,
})

describe("MathFrame", () => {
  it("names the page, offers New request and marks the current tab", () => {
    renderWithRouter(
      <MathFrame tab="review">
        <p>Body</p>
      </MathFrame>,
      "/candidates/review",
    )

    expect(
      screen.getByRole("heading", { level: 1, name: "Math questions" }),
    ).toHaveAttribute("data-title")
    expect(
      screen.getByText("Generated, checked, then approved by you."),
    ).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "New request" })).toHaveAttribute(
      "href",
      "/candidates/new",
    )
    expect(screen.getByRole("link", { name: "Review" })).toHaveAttribute(
      "aria-current",
      "page",
    )
    expect(screen.getByRole("link", { name: "Requests" })).not.toHaveAttribute(
      "aria-current",
    )
    expect(screen.getByText("Body")).toBeInTheDocument()
  })
})

describe("MathRequestList", () => {
  it("shows pattern, size, level, day and a status chip; only a ready request links to its queue", () => {
    renderWithRouter(
      <MathRequestList
        dayOf={() => "2 Dec"}
        items={[
          request({ id: "ready" }),
          request({
            id: "gen",
            status: "queued",
            candidateCount: 0,
            validCount: 0,
            inReviewCount: 0,
          }),
          request({ id: "bad", validCount: 0, inReviewCount: 0 }),
          request({
            id: "again",
            parameters: {
              templateCode: "triangle-third-angle-v1",
              count: 1,
              replacesCandidateId: "c9",
            },
            candidateCount: 1,
            validCount: 1,
            inReviewCount: 1,
          }),
        ]}
      />,
    )

    const rows = screen
      .getAllByText("Area of a rectangle")
      .map((node) => node.closest<HTMLElement>(".item")!)

    expect(within(rows[0]).getByText("Ready")).toBeInTheDocument()
    expect(rows[0]).toHaveTextContent(
      "5 questions · Step 1 · 2 Dec · 4 to review",
    )
    expect(rows[0].tagName).toBe("A")
    expect(rows[0]).toHaveAttribute(
      "href",
      expect.stringContaining("/candidates/review?"),
    )
    expect(rows[0]).toHaveAttribute(
      "href",
      expect.stringContaining("requestId=ready"),
    )
    expect(within(rows[1]).getByText("Generating")).toBeInTheDocument()
    expect(rows[1].tagName).toBe("DIV")
    expect(within(rows[2]).getByText("Failed")).toBeInTheDocument()
    expect(rows[2].tagName).toBe("DIV")
    expect(
      screen.getByText("Angles in a triangle (replacement)"),
    ).toBeInTheDocument()
  })
})

describe("MathField", () => {
  it("keeps the error region mounted and ties it to the control", () => {
    const view = render(
      <MathField id="n" label="How many (1 to 20)" error={undefined}>
        {(props) => <input {...props} />}
      </MathField>,
    )

    expect(screen.getByRole("alert")).toBeEmptyDOMElement()
    expect(screen.getByLabelText("How many (1 to 20)")).not.toHaveAttribute(
      "aria-invalid",
    )
    view.rerender(
      <MathField
        id="n"
        label="How many (1 to 20)"
        error="Choose a number from 1 to 20."
      >
        {(props) => <input {...props} />}
      </MathField>,
    )
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Choose a number from 1 to 20.",
    )
    expect(screen.getByLabelText("How many (1 to 20)")).toHaveAttribute(
      "aria-invalid",
      "true",
    )
    expect(
      screen.getByLabelText("How many (1 to 20)"),
    ).toHaveAccessibleDescription("Choose a number from 1 to 20.")
  })
})

describe("NewRequestForm", () => {
  it("offers the four patterns, two levels and both solution choices, then submits what was typed", async () => {
    const onSubmit = vi.fn()

    render(
      <NewRequestForm
        pattern="rectangle-area-v1"
        onPatternChange={vi.fn()}
        errors={{}}
        busy={false}
        onSubmit={onSubmit}
      />,
    )

    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Adding fractions",
      "Percentage of a quantity",
      "Area of a rectangle",
      "Angles in a triangle",
      "Step 1",
      "Step 2",
    ])
    expect(screen.getByLabelText("Learning goals")).toHaveValue("area")
    expect(screen.getByLabelText("Show after the test")).toBeChecked()
    await userEvent.clear(screen.getByLabelText("How many (1 to 20)"))
    await userEvent.type(screen.getByLabelText("How many (1 to 20)"), "7")
    await userEvent.click(screen.getByLabelText("Keep hidden"))
    await userEvent.click(screen.getByRole("button", { name: "Generate" }))

    expect(onSubmit).toHaveBeenCalledWith({
      templateCode: "rectangle-area-v1",
      count: "7",
      level: "primary-step-1",
      tags: "area",
      solutionPolicy: "hidden",
    })
  })

  it("reports a change of pattern, shows errors and disables the button while sending", async () => {
    const onPatternChange = vi.fn()
    const view = render(
      <NewRequestForm
        pattern="rectangle-area-v1"
        onPatternChange={onPatternChange}
        errors={{
          count: "Choose a number from 1 to 20.",
          form: "Something went wrong. Try again.",
        }}
        busy={false}
        onSubmit={vi.fn()}
      />,
    )

    await userEvent.selectOptions(
      screen.getByLabelText("Pattern"),
      "triangle-third-angle-v1",
    )
    expect(onPatternChange).toHaveBeenCalledWith("triangle-third-angle-v1")
    expect(
      screen.getByText("Choose a number from 1 to 20."),
    ).toBeInTheDocument()
    expect(
      screen.getByText("Something went wrong. Try again."),
    ).toBeInTheDocument()
    view.rerender(
      <NewRequestForm
        pattern="triangle-third-angle-v1"
        onPatternChange={onPatternChange}
        errors={{}}
        busy
        onSubmit={vi.fn()}
      />,
    )
    expect(screen.getByRole("button", { name: "Generate" })).toBeDisabled()
    expect(screen.getByLabelText("Learning goals")).toHaveValue("angles")
  })
})

const summary = (
  over: Partial<MathCandidateSummary> = {},
): MathCandidateSummary => ({
  id: "c1",
  requestId: "r1",
  status: "in_review",
  promptBlocks: [
    { kind: "text", value: "What is the area of this rectangle?" },
  ],
  choices: [],
  solutionBlocks: [],
  contentHash: "h",
  validation: { valid: true, errors: [], source: "math" },
  reviewReason: null,
  reviewerSubject: null,
  reviewedAt: null,
  testVersionId: null,
  createdAt: "2026-12-02T08:00:00Z",
  family: "rectangle_area",
  figure: { kind: "rect", w: 8, h: 5 },
  ...over,
})

describe("CandidateList", () => {
  it("links each question to its review with a status chip and a checks chip", () => {
    renderWithRouter(
      <CandidateList
        items={[
          summary(),
          summary({
            id: "c2",
            status: "approved",
            testVersionId: "v1",
            validation: { valid: false, errors: ["x"], source: "presentation" },
          }),
          summary({ id: "c3", promptBlocks: null }),
        ]}
      />,
    )

    const rows = screen.getAllByRole("link")

    expect(rows[0]).toHaveAttribute("href", "/candidates/c1")
    expect(within(rows[0]).getByText("To review")).toBeInTheDocument()
    expect(within(rows[0]).getByText("Checks passed")).toBeInTheDocument()
    expect(within(rows[1]).getByText("In a quiz")).toBeInTheDocument()
    expect(within(rows[1]).getByText("A check failed")).toBeInTheDocument()
    expect(
      within(rows[2]).getByText("No learner presentation"),
    ).toBeInTheDocument()
  })
})
