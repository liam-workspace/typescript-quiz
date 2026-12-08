import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"
import { ConfirmDialog, type ConfirmDialogProps } from "./ConfirmDialog.js"
import { ConflictBanner } from "./ConflictBanner.js"
import { FormField } from "./FormField.js"

function Harness(props: Partial<ConfirmDialogProps>) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true)
        }}
      >
        Archive
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Archive “Warm-up”?"
        text="Learners no longer see it."
        confirmLabel="Archive quiz"
        onConfirm={() => {
          setOpen(false)
        }}
        {...props}
      />
    </>
  )
}

describe("ConfirmDialog", () => {
  it("returns focus to the element it was told to, when what opened it is gone", async () => {
    const user = userEvent.setup()
    const target = { current: null as HTMLElement | null }

    render(
      <>
        <button
          type="button"
          ref={(node) => {
            target.current = node
          }}
        >
          Elsewhere
        </button>
        <Harness returnFocusTo={target} />
      </>,
    )
    await user.click(screen.getByRole("button", { name: "Archive" }))
    await user.click(await screen.findByRole("button", { name: "Cancel" }))

    expect(screen.getByRole("button", { name: "Elsewhere" })).toHaveFocus()
  })

  it("is a named alert dialog that starts on Cancel", async () => {
    const user = userEvent.setup()

    render(<Harness />)
    await user.click(screen.getByRole("button", { name: "Archive" }))

    const dialog = await screen.findByRole("alertdialog", {
      name: "Archive “Warm-up”?",
    })

    expect(dialog).toHaveAccessibleDescription("Learners no longer see it.")
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus()
  })

  it("returns focus to its opener on Escape and on Cancel", async () => {
    const user = userEvent.setup()

    render(<Harness />)
    const opener = screen.getByRole("button", { name: "Archive" })

    await user.click(opener)
    await screen.findByRole("alertdialog")
    await user.keyboard("{Escape}")
    await waitFor(() => {
      expect(opener).toHaveFocus()
    })

    await user.click(opener)
    await user.click(await screen.findByRole("button", { name: "Cancel" }))
    await waitFor(() => {
      expect(opener).toHaveFocus()
    })
  })

  it("confirms without closing itself, so the caller can show a failure", async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()

    render(<Harness onConfirm={onConfirm} danger />)
    await user.click(screen.getByRole("button", { name: "Archive" }))

    const confirm = await screen.findByRole("button", { name: "Archive quiz" })

    expect(confirm).toHaveClass("danger")
    await user.click(confirm)

    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("alertdialog")).toBeInTheDocument()
  })

  it("does not close on a tap outside", async () => {
    const user = userEvent.setup()
    // Radix puts `pointer-events: none` on the page while a modal is open.
    const outside = userEvent.setup({ pointerEventsCheck: 0 })

    render(<Harness />)
    await user.click(screen.getByRole("button", { name: "Archive" }))
    await screen.findByRole("alertdialog")
    await outside.pointer({ keys: "[MouseLeft]", target: document.body })

    expect(screen.getByRole("alertdialog")).toBeInTheDocument()
  })

  it("while busy, disables both buttons and ignores Escape", async () => {
    const user = userEvent.setup()

    render(<Harness busy />)
    await user.click(screen.getByRole("button", { name: "Archive" }))
    await screen.findByRole("alertdialog")

    expect(screen.getByRole("button", { name: "Archive quiz" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled()
    await user.keyboard("{Escape}")
    expect(screen.getByRole("alertdialog")).toBeInTheDocument()
  })
})

describe("FormField", () => {
  it("ties the label, hint and error to the control", () => {
    const view = render(
      <FormField label="Title" hint="Shown to learners.">
        {(control) => <input className="input" {...control} />}
      </FormField>,
    )
    const input = screen.getByLabelText("Title")

    expect(input).not.toHaveAttribute("aria-invalid")
    // The empty error region adds a trailing space to the description.
    expect(input).toHaveAccessibleDescription(/^Shown to learners\.\s*$/u)
    expect(screen.getByRole("alert")).toBeEmptyDOMElement()

    view.rerender(
      <FormField label="Title" hint="Shown to learners." error="Enter a title.">
        {(control) => <input className="input" {...control} />}
      </FormField>,
    )

    expect(screen.getByLabelText("Title")).toHaveAttribute(
      "aria-invalid",
      "true",
    )
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a title.")
    expect(screen.getByLabelText("Title")).toHaveAccessibleDescription(
      "Shown to learners. Enter a title.",
    )
  })

  it("keeps the error region mounted when there is no error or hint", () => {
    render(
      <FormField label="Name">{(control) => <input {...control} />}</FormField>,
    )

    expect(screen.getByRole("alert")).toBeEmptyDOMElement()
    expect(screen.getByLabelText("Name")).toHaveAttribute(
      "aria-describedby",
      screen.getByRole("alert").id,
    )
  })

  it("gives two fields on one page different ids", () => {
    render(
      <>
        <FormField label="One">{(control) => <input {...control} />}</FormField>
        <FormField label="Two">{(control) => <input {...control} />}</FormField>
      </>,
    )

    expect(screen.getByLabelText("One").id).not.toBe(
      screen.getByLabelText("Two").id,
    )
  })
})

describe("ConflictBanner", () => {
  it("names the saved revision and loads the latest", async () => {
    const onLoadLatest = vi.fn()
    const view = render(
      <ConflictBanner savedRevision={8} onLoadLatest={onLoadLatest} />,
    )

    expect(screen.getByRole("alert")).toHaveTextContent(
      "This draft changed while you were editing.",
    )
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Claude saved revision 8. Your change was not saved.",
    )
    await userEvent.click(screen.getByRole("button", { name: "Load latest" }))
    expect(onLoadLatest).toHaveBeenCalledTimes(1)

    view.rerender(
      <ConflictBanner savedRevision={null} onLoadLatest={onLoadLatest} />,
    )
    expect(screen.getByRole("alert")).toHaveTextContent(
      "A newer revision was saved. Your change was not saved.",
    )
  })
})
