import { act, cleanup, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "../lib/api-client.js"
import * as quizApi from "../lib/quiz-api.js"
import type { NodeRef } from "../lib/node-ref.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { IDS, versionDetail } from "../test/fixtures.js"
import { DraftEditorScreen } from "./_shell.quizzes_.$testId.edit.js"

vi.mock("../lib/quiz-api.js", () => ({ getVersion: vi.fn(), patchDraft: vi.fn(), reorderDraft: vi.fn(), validateDraft: vi.fn().mockResolvedValue({ violations: [] }) }))

afterEach(cleanup)

const test = { id: IDS.test, title: "Shapes and Angles", draftVersionId: IDS.version } as never

describe("the draft editor", () => {
  it("shows the draft's version and revision, and saves the settings at that revision", async () => {
    vi.mocked(quizApi.patchDraft).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 4, title: "Renamed" }))
    renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={{ kind: "settings" }} onNode={vi.fn()} />, "/quizzes")

    expect(screen.getByText("Draft v2 · revision 3 · saved")).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText("Title"))
    await userEvent.type(screen.getByLabelText("Title"), "Renamed")
    expect(screen.getByText("Draft v2 · revision 3 · unsaved changes")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() => expect(quizApi.patchDraft).toHaveBeenCalledWith(IDS.version, { revision: 3, title: "Renamed", level: "primary-step-2" }))
    await waitFor(() => expect(screen.getByText("Draft v2 · revision 4 · saved")).toBeInTheDocument())
  })

  it("a conflict shows the banner with the newer revision, keeps what was typed, and Load latest reloads", async () => {
    const stale = Object.assign(Object.create(ApiError.prototype) as ApiError, { problem: { type: "draft_changed", title: "x", status: 409, revision: 5 } })

    vi.mocked(quizApi.patchDraft).mockRejectedValue(stale)
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 5, title: "From Claude" }))
    renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={{ kind: "settings" }} onNode={vi.fn()} />, "/quizzes")

    await userEvent.clear(screen.getByLabelText("Title"))
    await userEvent.type(screen.getByLabelText("Title"), "Mine")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    expect((await screen.findByText(/changed while you were editing/i)).closest("[role=alert]")).not.toBeNull()
    expect(screen.getByLabelText("Title")).toHaveValue("Mine")
    await userEvent.click(screen.getByRole("button", { name: "Load latest" }))
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("From Claude"))
  })

  it("moving an outline item sends the reorder at the current revision", async () => {
    vi.mocked(quizApi.reorderDraft).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 4 }))
    renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={null} onNode={vi.fn()} />, "/quizzes")

    await userEvent.click(screen.getByRole("button", { name: /Move 1\. What is the area.* down/ }))

    await waitFor(() => expect(quizApi.reorderDraft).toHaveBeenCalledWith(IDS.version, { revision: 3, questions: { [IDS.group]: [IDS.q2, IDS.q1] } }))
  })

  it("asks before leaving with unsaved changes", async () => {
    const { router } = renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={{ kind: "settings" }} onNode={vi.fn()} />, "/quizzes")

    await userEvent.type(screen.getByLabelText("Title"), "!")
    await router.navigate({ to: "/learners" })

    expect(await screen.findByRole("alertdialog")).toHaveTextContent(/unsaved changes/i)
    expect(router.state.location.pathname).toBe("/quizzes")
  })

  it("a reorder refused as draft_changed shows the banner and does not refetch or announce", async () => {
    const stale = Object.assign(Object.create(ApiError.prototype) as ApiError, { problem: { type: "draft_changed", title: "x", status: 409, revision: 9 } })

    vi.mocked(quizApi.getVersion).mockClear()
    vi.mocked(quizApi.reorderDraft).mockRejectedValue(stale)
    renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={null} onNode={vi.fn()} />, "/quizzes")

    await userEvent.click(screen.getByRole("button", { name: /Move 1\. What is the area.* down/ }))

    expect(await screen.findByText(/Claude saved revision 9/)).toBeInTheDocument()
    expect(quizApi.getVersion).not.toHaveBeenCalled()
    expect(document.querySelector("[aria-live=polite]")).toHaveTextContent("")
  })

  it("announces a saved reorder", async () => {
    vi.mocked(quizApi.reorderDraft).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 4 }))
    renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={null} onNode={vi.fn()} />, "/quizzes")

    await userEvent.click(screen.getByRole("button", { name: /Move 1\. What is the area.* down/ }))

    await waitFor(() => expect(document.querySelector("[aria-live=polite]")).toHaveTextContent("Moved down. Order saved."))
  })

  it("a refused change shows the server's reason and keeps the page", async () => {
    const refused = Object.assign(Object.create(ApiError.prototype) as ApiError, { problem: { type: "draft_exists", title: "This quiz already has a draft. Edit or delete it first.", status: 409 } })

    vi.mocked(quizApi.patchDraft).mockRejectedValue(refused)
    renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={{ kind: "settings" }} onNode={vi.fn()} />, "/quizzes")

    await userEvent.type(screen.getByLabelText("Title"), "!")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    expect(await screen.findByText("This quiz already has a draft. Edit or delete it first.")).toBeInTheDocument()
    expect(screen.queryByText(/changed while you were editing/i)).toBeNull()
  })

  it("does not save an empty title", async () => {
    vi.mocked(quizApi.patchDraft).mockClear()
    renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={{ kind: "settings" }} onNode={vi.fn()} />, "/quizzes")

    await userEvent.clear(screen.getByLabelText("Title"))
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    expect(screen.getByText("Enter a title.")).toBeInTheDocument()
    expect(quizApi.patchDraft).not.toHaveBeenCalled()
  })

  it("Stay keeps the page and the typed title; Leave lets the navigation go", async () => {
    const { router } = renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={{ kind: "settings" }} onNode={vi.fn()} />, "/quizzes")

    await userEvent.type(screen.getByLabelText("Title"), "!")
    await router.navigate({ to: "/learners" })
    await userEvent.click(await screen.findByRole("button", { name: "Stay" }))

    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(screen.getByLabelText("Title")).toHaveValue("Shapes and Angles!")
    expect(router.state.location.pathname).toBe("/quizzes")

    await router.navigate({ to: "/learners" })
    await userEvent.click(await screen.findByRole("button", { name: "Leave" }))
    await act(() => router.load())

    expect(router.state.location.pathname).toBe("/learners")
  })

  it("moving up is announced as up", async () => {
    vi.mocked(quizApi.reorderDraft).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 4 }))
    renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={null} onNode={vi.fn()} />, "/quizzes")

    await userEvent.click(screen.getByRole("button", { name: /Move 2\. Which picture.* up/ }))

    await waitFor(() => expect(document.querySelector("[aria-live=polite]")).toHaveTextContent("Moved up. Order saved."))
    expect(quizApi.reorderDraft).toHaveBeenLastCalledWith(IDS.version, { revision: 3, questions: { [IDS.group]: [IDS.q2, IDS.q1] } })
  })

  it("trimmed whitespace is saved and the screen reads saved afterwards", async () => {
    vi.mocked(quizApi.patchDraft).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 4, title: "Renamed" }))
    renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={{ kind: "settings" }} onNode={vi.fn()} />, "/quizzes")

    await userEvent.clear(screen.getByLabelText("Title"))
    await userEvent.type(screen.getByLabelText("Title"), "  Renamed  ")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() => expect(screen.getByText("Draft v2 · revision 4 · saved")).toBeInTheDocument())
    expect(vi.mocked(quizApi.patchDraft).mock.lastCall?.[1]).toMatchObject({ title: "Renamed" })
  })

  it("changing only the level counts as unsaved, and unsaved changes stay unsaved on another node", async () => {
    const Switching = () => {
      const [node, setNode] = useState<NodeRef | null>({ kind: "settings" })

      return <DraftEditorScreen test={test} initial={versionDetail()} node={node} onNode={setNode} />
    }
    const view = renderWithRouter(<Switching />, "/quizzes")

    await userEvent.selectOptions(screen.getByLabelText("Level"), "primary-step-1")
    expect(screen.getByText("Draft v2 · revision 3 · unsaved changes")).toBeInTheDocument()

    await userEvent.click(screen.getByRole("link", { name: /1\. What is the area/ }))
    expect(screen.queryByLabelText("Title")).toBeNull()
    expect(screen.getByText("Draft v2 · revision 3 · unsaved changes")).toBeInTheDocument()
    await view.router.navigate({ to: "/learners" })
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(/unsaved changes/i)
    expect(screen.getByRole("button", { name: "Leave" })).toHaveClass("danger")
  })

  it("says how many problems the draft has, and that nothing is wrong", async () => {
    const two = [{ rule: "a", detail: "A" }, { rule: "b", detail: "B" }]

    vi.mocked(quizApi.validateDraft).mockResolvedValueOnce({ violations: two } as never)
    const first = renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={null} onNode={vi.fn()} />, "/quizzes")

    expect(await screen.findByText("2 problems")).toBeInTheDocument()
    first.unmount()
    vi.mocked(quizApi.validateDraft).mockResolvedValueOnce({ violations: two.slice(0, 1) } as never)
    const second = renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={null} onNode={vi.fn()} />, "/quizzes")

    expect(await screen.findByText("1 problem")).toBeInTheDocument()
    second.unmount()
    renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={null} onNode={vi.fn()} />, "/quizzes")
    expect(await screen.findByText("Ready to publish")).toBeInTheDocument()
  })

  it("a failed check leaves the chip on Checking, and a node that is gone says so", async () => {
    vi.mocked(quizApi.validateDraft).mockRejectedValueOnce(new Error("x"))
    renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={{ kind: "q", id: "gone" }} onNode={vi.fn()} />, "/quizzes")

    expect(await screen.findByText("That item is no longer in this draft.")).toBeInTheDocument()
    expect(screen.getByText("Checking")).toBeInTheDocument()
  })
})
