import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { QuizActionDialogs } from "./QuizActionDialogs.js"
import { QuizActions } from "./QuizActions.js"

afterEach(cleanup)

const base = {
  id: "t1",
  title: "Shapes",
  archived: false,
  hasDraft: true,
  published: true,
  draftVersion: 2,
  draftRevision: 3,
  publishedVersion: 1,
}

describe("QuizActions", () => {
  it("explains why an action is unavailable", () => {
    render(
      <QuizActions
        quiz={{ ...base, hasDraft: false }}
        onAsk={vi.fn()}
        onExport={vi.fn()}
      />,
    )

    expect(screen.getByRole("button", { name: /Delete draft/ })).toBeDisabled()
    expect(screen.getByText("There is no draft.")).toBeInTheDocument()
    expect(
      screen.getByText("Published quizzes keep results. Archive it instead."),
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Delete quiz/ })).toBeDisabled()
  })

  it("a published quiz with a draft can delete the draft but not the quiz", () => {
    render(<QuizActions quiz={base} onAsk={vi.fn()} onExport={vi.fn()} />)

    expect(screen.getByRole("button", { name: /Delete draft/ })).toBeEnabled()
    expect(screen.getByRole("button", { name: /Delete quiz/ })).toBeDisabled()
  })

  it("a lone draft cannot be deleted on its own, and a never-published quiz can be deleted", () => {
    render(
      <QuizActions
        quiz={{ ...base, published: false, publishedVersion: null }}
        onAsk={vi.fn()}
        onExport={vi.fn()}
      />,
    )

    expect(
      screen.getByText(
        "This draft is the only version. Delete the quiz instead.",
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Delete draft/ })).toBeDisabled()
    expect(screen.getByRole("button", { name: /Delete quiz/ })).toBeEnabled()
    expect(screen.getByRole("button", { name: /Delete quiz/ })).toHaveClass(
      "bad",
    )
    expect(screen.getByRole("button", { name: /Archive/ })).not.toHaveClass(
      "bad",
    )
  })

  it("asks for each action, and exports", async () => {
    const onAsk = vi.fn()
    const onExport = vi.fn()

    render(
      <QuizActions
        quiz={{ ...base, published: false }}
        onAsk={onAsk}
        onExport={onExport}
      />,
    )
    await userEvent.click(screen.getByRole("button", { name: /Archive/ }))
    expect(onAsk).toHaveBeenLastCalledWith("archive")
    await userEvent.click(screen.getByRole("button", { name: /Delete quiz/ }))
    expect(onAsk).toHaveBeenLastCalledWith("deleteQuiz")
    await userEvent.click(
      screen.getByRole("button", { name: /Export as JSON/ }),
    )
    expect(onExport).toHaveBeenCalledTimes(1)
  })

  it("asks to delete the draft when it can be", async () => {
    const onAsk = vi.fn()

    render(<QuizActions quiz={base} onAsk={onAsk} onExport={vi.fn()} />)
    await userEvent.click(screen.getByRole("button", { name: /Delete draft/ }))
    expect(onAsk).toHaveBeenCalledWith("deleteDraft")
  })

  it("asks to unarchive an archived quiz", async () => {
    const onAsk = vi.fn()

    render(
      <QuizActions
        quiz={{ ...base, archived: true }}
        onAsk={onAsk}
        onExport={vi.fn()}
      />,
    )
    expect(screen.queryByRole("button", { name: /^Archive/ })).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: /Unarchive/ }))
    expect(onAsk).toHaveBeenCalledWith("unarchive")
  })
})

describe("QuizActionDialogs", () => {
  const show = (
    pending: Parameters<typeof QuizActionDialogs>[0]["pending"],
    handlers = { onConfirm: vi.fn(), onCancel: vi.fn() },
    busy = false,
  ) =>
    render(
      <QuizActionDialogs
        quiz={base}
        pending={pending}
        busy={busy}
        {...handlers}
      />,
    )

  it.each([
    [
      "revise",
      "Revise “Shapes”?",
      "A new draft is made from the published version, with its worked solutions. Learners keep seeing the published version until you publish.",
      "Revise",
    ],
    [
      "archive",
      "Archive “Shapes”?",
      "Learners no longer see it and cannot start it. Past results stay. Attempts in progress can finish.",
      "Archive",
    ],
    [
      "unarchive",
      "Unarchive “Shapes”?",
      "It goes back in the library.",
      "Unarchive",
    ],
    [
      "deleteDraft",
      "Delete draft v2?",
      "All changes in this draft are lost. Version 1 stays live.",
      "Delete draft",
    ],
    [
      "deleteQuiz",
      "Delete “Shapes”?",
      "It has never been published. This cannot be undone.",
      "Delete quiz",
    ],
  ] as const)(
    "%s says what it does, in the prototype's words",
    // oxlint-disable-next-line max-params -- it.each spreads each table row into arguments
    (action, title, text, ok) => {
      show(action)

      const dialog = screen.getByRole("alertdialog", { name: title })

      expect(dialog).toHaveAccessibleDescription(text)
      expect(screen.getByRole("button", { name: ok })).toBeInTheDocument()
    },
  )

  it("only the destructive actions are red", () => {
    show("archive")
    expect(screen.getByRole("button", { name: "Archive" })).toHaveClass(
      "danger",
    )
    cleanup()
    show("revise")
    expect(screen.getByRole("button", { name: "Revise" })).not.toHaveClass(
      "danger",
    )
  })

  it("confirms and cancels", async () => {
    const handlers = { onConfirm: vi.fn(), onCancel: vi.fn() }

    show("archive", handlers)
    await userEvent.click(screen.getByRole("button", { name: "Archive" }))
    expect(handlers.onConfirm).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }))
    expect(handlers.onCancel).toHaveBeenCalledTimes(1)
  })

  it("Escape cancels, a busy dialog cannot be cancelled", async () => {
    const handlers = { onConfirm: vi.fn(), onCancel: vi.fn() }

    show("archive", handlers)
    await userEvent.keyboard("{Escape}")
    expect(handlers.onCancel).toHaveBeenCalledTimes(1)
    cleanup()
    show("archive", handlers, true)
    expect(screen.getByRole("button", { name: "Archive" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled()
  })

  it("renders nothing while nothing is pending", () => {
    show(null)

    expect(screen.queryByRole("alertdialog")).toBeNull()
  })
})
