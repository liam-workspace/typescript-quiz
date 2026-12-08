import { act, cleanup, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useNavigate, useRouterState } from "@tanstack/react-router"
import { useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "../lib/api-client.js"
import * as quizApi from "../lib/quiz-api.js"
import { nodeText, parseNode, type NodeRef } from "../lib/node-ref.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { IDS, versionDetail } from "../test/fixtures.js"
import { DraftEditorScreen } from "./_shell.quizzes_.$testId.edit.js"

vi.mock("../lib/quiz-api.js", () => ({
  getVersion: vi.fn(),
  patchDraft: vi.fn(),
  reorderDraft: vi.fn(),
  validateDraft: vi.fn().mockResolvedValue({ violations: [] }),
}))

afterEach(cleanup)

const test = {
  id: IDS.test,
  title: "Shapes and Angles",
  draftVersionId: IDS.version,
} as never

describe("the draft editor", () => {
  it("shows the draft's version and revision, and saves the settings at that revision", async () => {
    vi.mocked(quizApi.patchDraft).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4, title: "Renamed" }),
    )
    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={{ kind: "settings" }}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    expect(
      screen.getByText("Draft v2 · revision 3 · saved"),
    ).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText("Title"))
    await userEvent.type(screen.getByLabelText("Title"), "Renamed")
    expect(
      screen.getByText("Draft v2 · revision 3 · unsaved changes"),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() =>
      expect(quizApi.patchDraft).toHaveBeenCalledWith(IDS.version, {
        revision: 3,
        title: "Renamed",
        level: "primary-step-2",
      }),
    )
    await waitFor(() =>
      expect(
        screen.getByText("Draft v2 · revision 4 · saved"),
      ).toBeInTheDocument(),
    )
  })

  it("a conflict shows the banner with the newer revision, keeps what was typed, and Load latest reloads", async () => {
    const stale = Object.assign(Object.create(ApiError.prototype) as ApiError, {
      problem: { type: "draft_changed", title: "x", status: 409, revision: 5 },
    })

    vi.mocked(quizApi.patchDraft).mockRejectedValue(stale)
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 5, title: "From Claude" }),
    )
    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={{ kind: "settings" }}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    await userEvent.clear(screen.getByLabelText("Title"))
    await userEvent.type(screen.getByLabelText("Title"), "Mine")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    expect(
      (await screen.findByText(/changed while you were editing/i)).closest(
        "[role=alert]",
      ),
    ).not.toBeNull()
    expect(screen.getByLabelText("Title")).toHaveValue("Mine")
    await userEvent.click(screen.getByRole("button", { name: "Load latest" }))
    await waitFor(() =>
      expect(screen.getByLabelText("Title")).toHaveValue("From Claude"),
    )
  })

  it("moving an outline item sends the reorder at the current revision", async () => {
    vi.mocked(quizApi.reorderDraft).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4 }),
    )
    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={null}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    await userEvent.click(
      screen.getByRole("button", { name: /Move 1\. What is the area.* down/ }),
    )

    await waitFor(() =>
      expect(quizApi.reorderDraft).toHaveBeenCalledWith(IDS.version, {
        revision: 3,
        questions: { [IDS.group]: [IDS.q2, IDS.q1] },
      }),
    )
  })

  it("asks before leaving with unsaved changes", async () => {
    const { router } = renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={{ kind: "settings" }}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    await userEvent.type(screen.getByLabelText("Title"), "!")
    await router.navigate({ to: "/learners" })

    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      /unsaved changes/i,
    )
    expect(router.state.location.pathname).toBe("/quizzes")
  })

  it("a reorder refused as draft_changed shows the banner and does not refetch or announce", async () => {
    const stale = Object.assign(Object.create(ApiError.prototype) as ApiError, {
      problem: { type: "draft_changed", title: "x", status: 409, revision: 9 },
    })

    vi.mocked(quizApi.getVersion).mockClear()
    vi.mocked(quizApi.reorderDraft).mockRejectedValue(stale)
    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={null}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    await userEvent.click(
      screen.getByRole("button", { name: /Move 1\. What is the area.* down/ }),
    )

    expect(
      await screen.findByText(/Claude saved revision 9/),
    ).toBeInTheDocument()
    expect(quizApi.getVersion).not.toHaveBeenCalled()
    expect(document.querySelector("[aria-live=polite]")).toHaveTextContent("")
  })

  it("announces a saved reorder", async () => {
    vi.mocked(quizApi.reorderDraft).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4 }),
    )
    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={null}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    await userEvent.click(
      screen.getByRole("button", { name: /Move 1\. What is the area.* down/ }),
    )

    await waitFor(() =>
      expect(document.querySelector("[aria-live=polite]")).toHaveTextContent(
        "Moved down. Order saved.",
      ),
    )
  })

  it("a refused change shows the server's reason and keeps the page", async () => {
    const refused = Object.assign(
      Object.create(ApiError.prototype) as ApiError,
      {
        problem: {
          type: "draft_exists",
          title: "This quiz already has a draft. Edit or delete it first.",
          status: 409,
        },
      },
    )

    vi.mocked(quizApi.patchDraft).mockRejectedValue(refused)
    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={{ kind: "settings" }}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    await userEvent.type(screen.getByLabelText("Title"), "!")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    expect(
      await screen.findByText(
        "This quiz already has a draft. Edit or delete it first.",
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/changed while you were editing/i)).toBeNull()
  })

  it("does not save an empty title", async () => {
    vi.mocked(quizApi.patchDraft).mockClear()
    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={{ kind: "settings" }}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    await userEvent.clear(screen.getByLabelText("Title"))
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    expect(screen.getByText("Enter a title.")).toBeInTheDocument()
    expect(quizApi.patchDraft).not.toHaveBeenCalled()
  })

  it("Stay keeps the page and the typed title; Leave lets the navigation go", async () => {
    const { router } = renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={{ kind: "settings" }}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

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
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4 }),
    )
    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={null}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    await userEvent.click(
      screen.getByRole("button", { name: /Move 2\. Which picture.* up/ }),
    )

    await waitFor(() =>
      expect(document.querySelector("[aria-live=polite]")).toHaveTextContent(
        "Moved up. Order saved.",
      ),
    )
    expect(quizApi.reorderDraft).toHaveBeenLastCalledWith(IDS.version, {
      revision: 3,
      questions: { [IDS.group]: [IDS.q2, IDS.q1] },
    })
  })

  it("trimmed whitespace is saved and the screen reads saved afterwards", async () => {
    vi.mocked(quizApi.patchDraft).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4, title: "Renamed" }),
    )
    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={{ kind: "settings" }}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    await userEvent.clear(screen.getByLabelText("Title"))
    await userEvent.type(screen.getByLabelText("Title"), "  Renamed  ")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() =>
      expect(
        screen.getByText("Draft v2 · revision 4 · saved"),
      ).toBeInTheDocument(),
    )
    expect(vi.mocked(quizApi.patchDraft).mock.lastCall?.[1]).toMatchObject({
      title: "Renamed",
    })
  })

  it("changing only the level counts as unsaved, and the next node's form starts clean", async () => {
    const Switching = () => {
      const [node, setNode] = useState<NodeRef | null>({ kind: "settings" })

      return (
        <DraftEditorScreen
          test={test}
          initial={versionDetail()}
          node={node}
          onNode={setNode}
        />
      )
    }

    renderWithRouter(<Switching />, "/quizzes")

    await userEvent.selectOptions(
      screen.getByLabelText("Level"),
      "primary-step-1",
    )
    expect(
      screen.getByText("Draft v2 · revision 3 · unsaved changes"),
    ).toBeInTheDocument()

    // Leaving a dirty form is held by the router (see "the unsaved prompt on the real router"); this
    // harness has no blocker, so the question's own form takes over and reports its own state.
    await userEvent.click(
      screen.getByRole("link", { name: /1\. What is the area/ }),
    )
    expect(screen.queryByLabelText("Title")).toBeNull()
    expect(
      screen.getByText("Draft v2 · revision 3 · saved"),
    ).toBeInTheDocument()
  })

  it("says how many problems the draft has, and that nothing is wrong", async () => {
    const two = [
      { rule: "a", detail: "A" },
      { rule: "b", detail: "B" },
    ]

    vi.mocked(quizApi.validateDraft).mockResolvedValueOnce({
      violations: two,
    } as never)
    const first = renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={null}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    expect(await screen.findByText("2 problems")).toBeInTheDocument()
    first.unmount()
    vi.mocked(quizApi.validateDraft).mockResolvedValueOnce({
      violations: two.slice(0, 1),
    } as never)
    const second = renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={null}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    expect(await screen.findByText("1 problem")).toBeInTheDocument()
    second.unmount()
    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={null}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )
    expect(await screen.findByText("Ready to publish")).toBeInTheDocument()
  })

  it("a failed check leaves the chip on Checking, and a node that is gone says so", async () => {
    vi.mocked(quizApi.validateDraft).mockRejectedValueOnce(new Error("x"))
    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={{ kind: "q", id: "gone" }}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    expect(
      await screen.findByText("That item is no longer in this draft."),
    ).toBeInTheDocument()
    expect(screen.getByText("Checking")).toBeInTheDocument()
  })

  it("moves are one at a time: the buttons are off while a write runs and only one request goes out", async () => {
    let finish: (value: { revision: number }) => void = () => undefined

    vi.mocked(quizApi.reorderDraft).mockClear()
    vi.mocked(quizApi.reorderDraft).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4 }),
    )
    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={null}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    await userEvent.click(
      screen.getByRole("button", { name: /Move 1\. What is the area.* down/ }),
    )
    expect(
      screen.getByRole("button", { name: /Move 2\. Which picture.* up/ }),
    ).toBeDisabled()
    expect(
      screen.getByRole("button", { name: /Move 1\. What is the area.* down/ }),
    ).toBeDisabled()
    await userEvent.click(
      screen.getByRole("button", { name: /Move 2\. Which picture.* up/ }),
    )

    expect(quizApi.reorderDraft).toHaveBeenCalledTimes(1)
    act(() => {
      finish({ revision: 4 })
    })
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Move 2\. Which picture.* up/ }),
      ).toBeEnabled(),
    )
    vi.mocked(quizApi.reorderDraft).mockReset()
  })

  it("keeps focus on the moved item when it reaches an end, on its other move button", async () => {
    const swapped = versionDetail({ revision: 4 })

    swapped.sections[0].groups[0].questions.reverse()
    vi.mocked(quizApi.reorderDraft).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(swapped)
    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={null}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    await userEvent.click(
      screen.getByRole("button", { name: /Move 1\. What is the area.* down/ }),
    )

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Move 2\. What is the area.* up/ }),
      ).toHaveFocus(),
    )
  })

  it("does not pull focus back to a moved item on a later, unrelated save", async () => {
    const swapped = versionDetail({ revision: 4 })

    swapped.sections[0].groups[0].questions.reverse()
    vi.mocked(quizApi.reorderDraft).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.patchDraft).mockResolvedValue({ revision: 5 })
    vi.mocked(quizApi.getVersion)
      .mockResolvedValueOnce(swapped)
      .mockResolvedValue({
        ...swapped,
        revision: 5,
        title: "Shapes and Angles!",
      })
    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={{ kind: "settings" }}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    await userEvent.click(
      screen.getByRole("button", { name: /Move 1\. What is the area.* down/ }),
    )
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Move 2\. What is the area.* up/ }),
      ).toHaveFocus(),
    )
    await userEvent.type(screen.getByLabelText("Title"), "!")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() =>
      expect(
        screen.getByText("Draft v2 · revision 5 · saved"),
      ).toBeInTheDocument(),
    )
    expect(screen.getByRole("button", { name: "Save" })).toHaveFocus()
  })

  it("a move that was ignored because another is running does not take the focus later", async () => {
    let finish: (value: { revision: number }) => void = () => undefined
    const swapped = versionDetail({ revision: 4 })

    swapped.sections[0].groups[0].questions.reverse()
    vi.mocked(quizApi.reorderDraft).mockReset()
    vi.mocked(quizApi.reorderDraft).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    vi.mocked(quizApi.getVersion).mockResolvedValue(swapped)
    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={versionDetail()}
        node={null}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    const down = screen.getByRole("button", {
      name: /Move 1\. What is the area.* down/,
    })
    const up = screen.getByRole("button", {
      name: /Move 2\. Which picture.* up/,
    })

    await act(() => {
      down.click()
      up.click()

      return Promise.resolve()
    })
    expect(quizApi.reorderDraft).toHaveBeenCalledTimes(1)
    await act(() => {
      finish({ revision: 4 })

      return Promise.resolve()
    })

    expect(
      screen.getByRole("button", { name: /Move 2\. What is the area.* up/ }),
    ).toHaveFocus()
    vi.mocked(quizApi.reorderDraft).mockReset()
  })

  it("keeps focus on the same button while the item can still move that way", async () => {
    const d = versionDetail()
    const [first, second] = d.sections[0].groups[0].questions
    const third = {
      ...first,
      id: "00000000-0000-4000-8000-0000000000d3",
      prompt: "Third?",
    }

    d.sections[0].groups[0].questions.push(third)
    const after = versionDetail({ revision: 4 })

    after.sections[0].groups[0].questions = [first, third, second]
    vi.mocked(quizApi.reorderDraft).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(after)
    renderWithRouter(
      <DraftEditorScreen
        test={test}
        initial={d}
        node={null}
        onNode={vi.fn()}
      />,
      "/quizzes",
    )

    await userEvent.click(
      screen.getByRole("button", { name: /Move 3\. Third\? up/ }),
    )

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Move 2\. Third\? up/ }),
      ).toHaveFocus(),
    )
    expect(
      screen.getByRole("button", { name: /Move 2\. Third\? down/ }),
    ).toBeEnabled()
  })
})

function Routed() {
  const search = useRouterState({
    select: (state) => state.location.search,
  }) as { node?: string }
  const navigate = useNavigate()

  return (
    <DraftEditorScreen
      test={test}
      initial={versionDetail()}
      node={parseNode(search.node)}
      onNode={(ref) =>
        void navigate({
          to: "/quizzes",
          search: (ref ? { node: nodeText(ref) } : {}) as never,
        })
      }
    />
  )
}

describe("the unsaved prompt on the real router", () => {
  const open = () => renderWithRouter(<Routed />, "/quizzes?node=settings")
  const pick = async (
    router: ReturnType<typeof open>["router"],
    name: RegExp,
  ) => {
    await userEvent.click(screen.getByRole("link", { name }))
    await act(() => router.load())
  }

  it("asks before another node replaces a dirty form, and Leave goes there and drops the edit", async () => {
    const { router } = open()

    await userEvent.type(screen.getByLabelText("Title"), "!")
    await pick(router, /1\. What is the area/)

    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      /unsaved changes/i,
    )
    expect((router.state.location.search as { node?: string }).node).toBe(
      "settings",
    )
    expect(screen.getByRole("button", { name: "Leave" })).toHaveClass("danger")
    await userEvent.click(screen.getByRole("button", { name: "Leave" }))
    await act(() => router.load())

    expect((router.state.location.search as { node?: string }).node).toBe(
      `q:${IDS.q1}`,
    )
    expect(screen.queryByLabelText("Title")).toBeNull()
    await pick(router, /Quiz title and level/)
    expect(screen.getByLabelText("Title")).toHaveValue("Shapes and Angles")
  })

  it("does not ask when the form is clean", async () => {
    const { router } = open()

    await pick(router, /1\. What is the area/)

    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect((router.state.location.search as { node?: string }).node).toBe(
      `q:${IDS.q1}`,
    )
  })

  it("does not ask when the same node is chosen again", async () => {
    const { router } = open()

    await userEvent.type(screen.getByLabelText("Title"), "!")
    await pick(router, /Quiz title and level/)

    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(screen.getByLabelText("Title")).toHaveValue("Shapes and Angles!")
  })

  it("does not ask after the change was saved", async () => {
    vi.mocked(quizApi.patchDraft).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4, title: "Shapes and Angles!" }),
    )
    const { router } = open()

    await userEvent.type(screen.getByLabelText("Title"), "!")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() =>
      expect(
        screen.getByText("Draft v2 · revision 4 · saved"),
      ).toBeInTheDocument(),
    )
    await pick(router, /1\. What is the area/)

    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect((router.state.location.search as { node?: string }).node).toBe(
      `q:${IDS.q1}`,
    )
  })
})
