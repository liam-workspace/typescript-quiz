import { act, cleanup, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useNavigate, useRouterState } from "@tanstack/react-router"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "../lib/api-client.js"
import * as quizApi from "../lib/quiz-api.js"
import { IDS, questionOf, versionDetail } from "../test/fixtures.js"
import { nodeText, parseNode } from "../lib/node-ref.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { DraftEditorScreen } from "./_shell.quizzes_.$testId.edit.js"

vi.mock("../lib/quiz-api.js", () => ({
  getVersion: vi.fn(),
  updateQuestion: vi.fn(),
  addQuestion: vi.fn(),
  removeQuestion: vi.fn(),
  reorderDraft: vi.fn(),
  validateDraft: vi.fn().mockResolvedValue({ violations: [] }),
}))

afterEach(cleanup)
beforeEach(() => vi.clearAllMocks())
const test = {
  id: IDS.test,
  title: "Shapes",
  draftVersionId: IDS.version,
} as never
const open = (
  node: object | null,
  detail = versionDetail(),
  onNode = vi.fn(),
) =>
  renderWithRouter(
    <DraftEditorScreen
      test={test}
      initial={detail}
      node={node as never}
      onNode={onNode}
    />,
    "/quizzes",
  )
const HOSTILE =
  '<svg viewBox="0 0 10 10"><script>alert(1)</script><foreignObject><p onclick="x()">x</p></foreignObject></svg>'

describe("editing a question", () => {
  it("the learner preview follows what is typed", async () => {
    open({ kind: "q", id: IDS.q1 })

    await userEvent.clear(screen.getByLabelText("Question"))
    await userEvent.type(screen.getByLabelText("Question"), "What is the area?")

    expect(within_preview()).toHaveTextContent("What is the area?")
    expect(
      screen.getAllByRole("img", { name: /Rectangle, 8 cm long and 5 cm wide/ })
        .length,
    ).toBeGreaterThan(0)
  })

  it("saves the whole question at the current revision", async () => {
    vi.mocked(quizApi.updateQuestion).mockResolvedValue({
      revision: 4,
      id: IDS.q1,
    })
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4 }),
    )
    open({ kind: "q", id: IDS.q1 })

    await userEvent.clear(screen.getByLabelText("Points"))
    await userEvent.type(screen.getByLabelText("Points"), "2")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() =>
      expect(quizApi.updateQuestion).toHaveBeenCalledWith(
        IDS.version,
        IDS.q1,
        expect.objectContaining({
          revision: 3,
          points: 2,
          figure: { kind: "rect", w: 8, h: 5 },
        }),
      ),
    )
  })

  it("a figure that disagrees with the marked answer is refused before anything is sent", async () => {
    open({ kind: "q", id: IDS.q1 })

    await userEvent.click(
      screen.getByRole("radio", { name: "Choice 2 is correct" }),
    )
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    expect(
      await screen.findByText(
        /The marked answer does not match the figure\. It should be 40 cm²/,
      ),
    ).toBeInTheDocument()
    expect(quizApi.updateQuestion).not.toHaveBeenCalled()
    expect(quizApi.addQuestion).not.toHaveBeenCalled()
  })

  it("an invalid new question sends no request", async () => {
    open({ kind: "nq", id: IDS.group })

    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    expect(await screen.findByText(/Enter the question\./)).toBeInTheDocument()
    expect(quizApi.addQuestion).not.toHaveBeenCalled()
    expect(quizApi.updateQuestion).not.toHaveBeenCalled()
  })

  it("a refusal from the server is shown in the form", async () => {
    vi.mocked(quizApi.updateQuestion).mockRejectedValue(
      Object.assign(Object.create(ApiError.prototype) as ApiError, {
        problem: {
          type: "validation_failed",
          title: "Refused",
          status: 422,
          violations: [
            {
              rule: "invalid_formula",
              detail: "Question 1 has a formula that cannot be shown",
            },
          ],
        },
      }),
    )
    open({ kind: "q", id: IDS.q1 })

    await userEvent.type(screen.getByLabelText("Points"), "1")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    expect(
      await screen.findByText("Question 1 has a formula that cannot be shown"),
    ).toBeInTheDocument()
  })

  it("removing a question asks first", async () => {
    vi.mocked(quizApi.removeQuestion).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4 }),
    )
    const onNode = vi.fn()

    open({ kind: "q", id: IDS.q1 }, versionDetail(), onNode)
    await userEvent.click(screen.getByRole("button", { name: "Remove" }))
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "The question will be removed from the draft. Published versions are not affected.",
    )
    expect(quizApi.removeQuestion).not.toHaveBeenCalled()
    await userEvent.click(within_dialog("Remove"))

    await waitFor(() =>
      expect(quizApi.removeQuestion).toHaveBeenCalledWith(
        IDS.version,
        IDS.q1,
        3,
      ),
    )
    await waitFor(() => expect(onNode).toHaveBeenCalledWith(null))
  })

  it("a locked math question is read-only, and removing it asks first", async () => {
    vi.mocked(quizApi.removeQuestion).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4 }),
    )
    const detail = versionDetail()
    const onNode = vi.fn()

    detail.sections[0].groups[0].questions[0] = questionOf({
      locked: true,
      figure: null,
      solutionBlocks: [{ kind: "text", value: "Because." }],
    })
    open({ kind: "q", id: IDS.q1 }, detail, onNode)

    expect(screen.getByText(/so its text is locked/)).toBeInTheDocument()
    expect(screen.queryByLabelText("Question")).toBeNull()
    await userEvent.click(
      screen.getByRole("button", { name: "Remove question" }),
    )
    expect(quizApi.removeQuestion).not.toHaveBeenCalled()
    await userEvent.click(within_dialog("Remove"))
    await waitFor(() =>
      expect(quizApi.removeQuestion).toHaveBeenCalledWith(
        IDS.version,
        IDS.q1,
        3,
      ),
    )
    await waitFor(() => expect(onNode).toHaveBeenCalledWith(null))
  })

  it("an unsafe picture on a choice never reaches the page, in the preview or the sheet", async () => {
    const detail = versionDetail()

    detail.sections[0].groups[0].questions[0] = questionOf({
      choices: [
        { ...questionOf().choices[0], imageSvg: HOSTILE },
        questionOf().choices[1],
      ],
    })
    open({ kind: "q", id: IDS.q1 }, detail)

    expect(
      within_preview().querySelector("script, foreignObject, [onclick]"),
    ).toBeNull()
    expect(within_preview()).toHaveTextContent("not a safe SVG")
    await userEvent.click(screen.getByRole("button", { name: "Preview" }))
    expect(
      document.querySelector("script, foreignObject, [onclick]"),
    ).toBeNull()
  })

  it("is clean after saving, and keeps what was typed while the save was running", async () => {
    let finish: (v: { revision: number; id: string }) => void = () => undefined
    const saved = versionDetail({ revision: 4 })

    saved.sections[0].groups[0].questions[0] = questionOf({ points: 2 })
    vi.mocked(quizApi.updateQuestion).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    vi.mocked(quizApi.getVersion).mockResolvedValue(saved)
    open({ kind: "q", id: IDS.q1 })

    await userEvent.clear(screen.getByLabelText("Points"))
    await userEvent.type(screen.getByLabelText("Points"), "2")
    expect(screen.getByRole("status")).toHaveTextContent("unsaved changes")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    await userEvent.type(screen.getByLabelText("Tags"), ", typed-late")
    finish({ revision: 4, id: IDS.q1 })

    await waitFor(() => expect(quizApi.getVersion).toHaveBeenCalled())
    await waitFor(() =>
      expect(screen.getByLabelText("Points")).toHaveValue("2"),
    )
    expect(screen.getByLabelText("Tags")).toHaveValue("area, typed-late")
    expect(screen.getByRole("status")).toHaveTextContent("unsaved changes")
  })

  it("goes back to saved after a plain save", async () => {
    const saved = versionDetail({ revision: 4 })

    saved.sections[0].groups[0].questions[0] = questionOf({ points: 2 })
    vi.mocked(quizApi.updateQuestion).mockResolvedValue({
      revision: 4,
      id: IDS.q1,
    })
    vi.mocked(quizApi.getVersion).mockResolvedValue(saved)
    open({ kind: "q", id: IDS.q1 })

    await userEvent.clear(screen.getByLabelText("Points"))
    await userEvent.type(screen.getByLabelText("Points"), "2")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("saved"),
    )
    expect(screen.getByRole("status")).not.toHaveTextContent("unsaved")
  })
})

describe("a locked question that cannot be changed", () => {
  const locked = () => {
    const detail = versionDetail()

    detail.sections[0].groups[0].questions[0] = questionOf({
      locked: true,
      figure: null,
      solutionBlocks: [{ kind: "text", value: "Because." }],
    })

    return detail
  }
  const refusal = Object.assign(Object.create(ApiError.prototype) as ApiError, {
    problem: {
      type: "validation_failed",
      title: "Refused",
      status: 422,
      violations: [{ rule: "x", detail: "The server said no" }],
    },
  })

  it("shows why a remove failed, once", async () => {
    vi.mocked(quizApi.removeQuestion).mockRejectedValue(refusal)
    open({ kind: "q", id: IDS.q1 }, locked())

    await userEvent.click(
      screen.getByRole("button", { name: "Remove question" }),
    )
    await userEvent.click(within_dialog("Remove"))

    expect(await screen.findByText("The server said no")).toBeInTheDocument()
  })

  it("shows why a move failed while it is selected", async () => {
    vi.mocked(quizApi.reorderDraft).mockRejectedValue(refusal)
    open({ kind: "q", id: IDS.q1 }, locked())

    await userEvent.click(
      screen.getByRole("button", { name: /Move 1\. .* down/ }),
    )

    expect(await screen.findByText("The server said no")).toBeInTheDocument()
  })
})

describe("adding a question", () => {
  it("the outline's add row opens an empty form for that group", async () => {
    const onNode = vi.fn()

    open(null, versionDetail(), onNode)
    await userEvent.click(screen.getByRole("button", { name: "Add question" }))
    expect(onNode).toHaveBeenCalledWith({ kind: "nq", id: IDS.group })
  })

  it("saves a new question into its group and selects it", async () => {
    vi.mocked(quizApi.addQuestion).mockResolvedValue({
      id: "q-new",
      questionKey: "q-abc",
      revision: 4,
    })
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4 }),
    )
    const onNode = vi.fn()

    open({ kind: "nq", id: IDS.group }, versionDetail(), onNode)
    await userEvent.type(
      screen.getByLabelText("Question"),
      "Which is a triangle?",
    )
    await userEvent.type(screen.getByLabelText("Choice 1 text"), "a")
    await userEvent.type(screen.getByLabelText("Choice 2 text"), "b")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() =>
      expect(quizApi.addQuestion).toHaveBeenCalledWith(
        IDS.version,
        expect.objectContaining({
          revision: 3,
          groupId: IDS.group,
          prompt: "Which is a triangle?",
          type: "single_choice",
          points: 1,
        }),
      ),
    )
    await waitFor(() =>
      expect(onNode).toHaveBeenCalledWith({ kind: "q", id: "q-new" }),
    )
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

describe("on the real router", () => {
  it("a saved new question is selected without asking about unsaved changes", async () => {
    vi.mocked(quizApi.addQuestion).mockResolvedValue({
      id: "q-new",
      questionKey: "q-abc",
      revision: 4,
    })
    vi.mocked(quizApi.getVersion).mockResolvedValue(
      versionDetail({ revision: 4 }),
    )
    const { router } = renderWithRouter(
      <Routed />,
      `/quizzes?node=nq:${IDS.group}`,
    )

    await userEvent.type(
      screen.getByLabelText("Question"),
      "Which is a triangle?",
    )
    await userEvent.type(screen.getByLabelText("Choice 1 text"), "a")
    await userEvent.type(screen.getByLabelText("Choice 2 text"), "b")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(quizApi.addQuestion).toHaveBeenCalled())
    await act(() => router.load())

    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect((router.state.location.search as { node?: string }).node).toBe(
      "q:q-new",
    )
  })
})

function within_preview(): HTMLElement {
  return document.querySelector<HTMLElement>(".preview")!
}

function within_dialog(name: string): HTMLElement {
  return screen
    .getAllByRole("button", { name })
    .find((b) => b.closest('[role="alertdialog"]'))!
}
