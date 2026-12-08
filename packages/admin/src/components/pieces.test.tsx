import { Link } from "@tanstack/react-router"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { AssignPicker } from "./AssignPicker.js"
import { AssignmentRow } from "./AssignmentRow.js"
import { LearnerStatusChip } from "./LearnerStatusChip.js"

afterEach(cleanup)

describe("LearnerStatusChip", () => {
  it("says Active or Paused", () => {
    const view = render(<LearnerStatusChip disabled={false} />)

    expect(screen.getByText("Active")).toHaveClass("good")
    view.rerender(<LearnerStatusChip disabled />)
    expect(screen.getByText("Paused")).toHaveClass("warn")
  })
})

describe("AssignmentRow", () => {
  const name = (
    <Link to="/learners/$learnerId" params={{ learnerId: "l1" }}>
      Practice Test 3
    </Link>
  )
  const base = {
    name,
    state: "not_started" as const,
    today: "2026-12-01",
    dueDate: "2026-12-03",
    dueInputId: "due-q1",
    removeLabel: "Unassign Practice Test 3",
    onDueChange: vi.fn(),
    onRemove: vi.fn(),
  }

  it("shows the state, the date, and reports a new date, a cleared date as null, and a removal", async () => {
    const onDueChange = vi.fn()
    const onRemove = vi.fn()

    renderWithRouter(
      <AssignmentRow {...base} onDueChange={onDueChange} onRemove={onRemove} />,
    )
    expect(screen.getByText("Not started")).toBeInTheDocument()
    expect(
      screen.getByRole("link", { name: "Practice Test 3" }),
    ).toHaveAttribute("href", "/learners/l1")

    const date = screen.getByLabelText("Due")

    expect(date).toHaveValue("2026-12-03")
    await userEvent.clear(date)
    expect(onDueChange).toHaveBeenLastCalledWith(null)
    // A controlled date input is changed in one step, as the browser's date picker does.
    fireEvent.change(date, { target: { value: "2026-12-09" } })
    expect(onDueChange).toHaveBeenLastCalledWith("2026-12-09")
    await userEvent.click(
      screen.getByRole("button", { name: "Unassign Practice Test 3" }),
    )
    expect(onRemove).toHaveBeenCalledOnce()
  })

  it("marks overdue and paused learners, and disables everything while busy", () => {
    renderWithRouter(
      <AssignmentRow
        {...base}
        state="not_started"
        today="2026-12-04"
        chips={<span className="chip warn">Paused</span>}
        disabled
      />,
    )
    expect(screen.getByText("Overdue")).toHaveClass("bad")
    expect(screen.getByText("Paused")).toBeInTheDocument()
    expect(screen.getByLabelText("Due")).toBeDisabled()
    expect(
      screen.getByRole("button", { name: "Unassign Practice Test 3" }),
    ).toBeDisabled()
  })
})

describe("AssignPicker", () => {
  const rows = [
    { id: "a", title: "Mia Tran", sub: "Step 1" },
    { id: "b", title: "Leo Tran", sub: "Step 2 · paused" },
  ]

  it("toggles rows, passes the due date, and says what to do when nothing is chosen", async () => {
    const onToggle = vi.fn()
    const onDue = vi.fn()
    const onSubmit = vi.fn()

    render(
      <AssignPicker
        legend="Choose"
        rows={rows}
        picked={new Set(["a"])}
        due=""
        min="2026-12-02"
        error="Choose at least one."
        busy={false}
        submitLabel="Assign"
        onToggle={onToggle}
        onDue={onDue}
        onSubmit={onSubmit}
        onCancel={vi.fn()}
      />,
    )
    expect(screen.getByRole("alert")).toHaveTextContent("Choose at least one.")
    expect(screen.getByRole("checkbox", { name: /Mia Tran/ })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: /Leo Tran/ })).not.toBeChecked()
    await userEvent.click(screen.getByRole("checkbox", { name: /Leo Tran/ }))
    expect(onToggle).toHaveBeenCalledWith("b")
    fireEvent.change(screen.getByLabelText("Due date (optional)"), {
      target: { value: "2026-12-09" },
    })
    expect(onDue).toHaveBeenLastCalledWith("2026-12-09")
    await userEvent.click(screen.getByRole("button", { name: "Assign" }))
    expect(onSubmit).toHaveBeenCalledOnce()
  })
})
