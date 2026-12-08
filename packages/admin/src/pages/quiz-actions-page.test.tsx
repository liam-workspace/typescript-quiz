import { act, cleanup, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "../i18n.js"
import { ApiError } from "../lib/api-client.js"
import type { AdminTestDetail } from "../lib/api-types.js"
import * as quizApi from "../lib/quiz-api.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { QuizDetailScreen } from "./_shell.quizzes.$testId.js"

vi.mock("../lib/quiz-api.js", () => ({
  validateDraft: vi.fn().mockResolvedValue({
    versionId: "v2",
    revision: 3,
    valid: true,
    violations: [],
  }),
  publishQuiz: vi.fn(),
  reviseQuiz: vi.fn(),
  setArchived: vi.fn(),
  deleteDraft: vi.fn(),
  deleteQuiz: vi.fn(),
}))

afterEach(cleanup)
beforeEach(() => {
  vi.mocked(quizApi.reviseQuiz).mockReset()
  vi.mocked(quizApi.setArchived)
    .mockReset()
    .mockResolvedValue({ testId: "t1", archived: true, archivedAt: "x" })
  vi.mocked(quizApi.deleteQuiz)
    .mockReset()
    .mockResolvedValue({ testId: "t1", releasedCandidates: 0 })
})

const published: AdminTestDetail = {
  id: "t1",
  title: "Shapes",
  status: "published",
  currentVersionId: "v1",
  updatedAt: "2026-11-16T08:00:00.000Z",
  versionId: "v1",
  description: null,
  durationSeconds: 600,
  sections: [],
  archived: false,
  publishedVersion: 1,
  draftVersionId: null,
  draftVersion: null,
  draftRevision: null,
}

const show = (quiz: AdminTestDetail) =>
  renderWithRouter(
    <QuizDetailScreen quiz={quiz} tab="content" />,
    "/quizzes/t1",
  )

describe("the quiz page actions", () => {
  it("a published quiz with no draft offers Revise, which asks first and then opens the editor", async () => {
    vi.mocked(quizApi.reviseQuiz).mockResolvedValue({
      testId: "t1",
      versionId: "v2",
      version: 2,
      revision: 1,
    })
    const { router } = show(published)

    expect(screen.queryByRole("link", { name: "Edit draft" })).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Revise" }))
    expect(quizApi.reviseQuiz).not.toHaveBeenCalled()
    expect(
      screen.getByRole("alertdialog", { name: "Revise “Shapes”?" }),
    ).toBeInTheDocument()
    await userEvent.click(
      screen.getByRole("button", {
        name: "Revise",
        description: undefined,
        hidden: false,
      }),
    )

    expect(quizApi.reviseQuiz).toHaveBeenCalledWith("t1")
    expect(router.state.location.pathname).toBe("/quizzes/t1/edit")
  })

  it("a quiz with a draft offers Edit draft, not Revise", () => {
    show({
      ...published,
      status: "draft",
      draftVersionId: "v2",
      draftVersion: 2,
      draftRevision: 3,
    })

    expect(screen.getByRole("link", { name: "Edit draft" })).toHaveAttribute(
      "href",
      "/quizzes/t1/edit",
    )
    expect(screen.queryByRole("button", { name: "Revise" })).toBeNull()
  })

  it("a never-published quiz with no draft offers neither", () => {
    show({ ...published, publishedVersion: null, currentVersionId: null })

    expect(screen.queryByRole("button", { name: "Revise" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Edit draft" })).toBeNull()
  })

  it("Revise when the quiz already has a draft says so and offers that draft", async () => {
    vi.mocked(quizApi.reviseQuiz).mockRejectedValue(
      Object.assign(Object.create(ApiError.prototype) as ApiError, {
        problem: { type: "draft_exists", title: "x", status: 409 },
      }),
    )
    show(published)

    await userEvent.click(screen.getByRole("button", { name: "Revise" }))
    await userEvent.click(
      screen.getByRole("button", { name: "Revise", description: undefined }),
    )

    expect(
      await screen.findByText("This quiz already has a draft."),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("link", { name: "Open the draft" }),
    ).toHaveAttribute("href", "/quizzes/t1/edit")
  })

  it("More lists the actions; Archive from it asks, and Cancel returns focus to More", async () => {
    show(published)

    const more = screen.getByRole("button", { name: "More actions" })

    await userEvent.click(more)
    expect(screen.getByRole("dialog", { name: "Shapes" })).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: /^Archive/ }))
    expect(screen.queryByRole("dialog", { name: "Shapes" })).toBeNull()
    expect(
      screen.getByRole("alertdialog", { name: "Archive “Shapes”?" }),
    ).toBeInTheDocument()
    expect(quizApi.setArchived).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }))

    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(more).toHaveFocus()
  })

  it("a confirmation asked from the Revise button returns focus there, not to More", async () => {
    show(published)

    await userEvent.click(screen.getByRole("button", { name: "More actions" }))
    await userEvent.click(screen.getByRole("button", { name: /^Archive/ }))
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }))

    const revise = screen.getByRole("button", { name: "Revise" })

    await userEvent.click(revise)
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }))
    expect(revise).toHaveFocus()
  })

  it("confirming Archive archives, and an archived quiz offers Unarchive", async () => {
    show(published)

    await userEvent.click(screen.getByRole("button", { name: "More actions" }))
    await userEvent.click(screen.getByRole("button", { name: /^Archive/ }))
    await act(() => {
      screen.getByRole("button", { name: "Archive" }).click()

      return Promise.resolve()
    })

    expect(quizApi.setArchived).toHaveBeenCalledWith("t1", true)
    cleanup()
    show({ ...published, status: "archived", archived: true })
    await userEvent.click(screen.getByRole("button", { name: "More actions" }))
    expect(
      screen.getByRole("button", { name: /Unarchive/ }),
    ).toBeInTheDocument()
  })

  it("an archived published quiz can still be revised", () => {
    show({ ...published, status: "archived", archived: true })

    expect(screen.getByRole("button", { name: "Revise" })).toBeInTheDocument()
  })

  it("a never-published quiz can be deleted: the menu asks, then goes to the list", async () => {
    const { router } = show({
      ...published,
      status: "draft",
      publishedVersion: null,
      currentVersionId: null,
      draftVersionId: "v1",
      draftVersion: 1,
      draftRevision: 2,
    })

    await userEvent.click(screen.getByRole("button", { name: "More actions" }))
    await userEvent.click(screen.getByRole("button", { name: /Delete quiz/ }))
    await act(() => {
      screen.getByRole("button", { name: "Delete quiz" }).click()

      return Promise.resolve()
    })

    expect(quizApi.deleteQuiz).toHaveBeenCalledWith("t1")
    expect(router.state.location.pathname).toBe("/quizzes")
  })

  it("Export as JSON opens the export page", async () => {
    const { router } = show(published)

    await userEvent.click(screen.getByRole("button", { name: "More actions" }))
    await userEvent.click(
      screen.getByRole("button", { name: /Export as JSON/ }),
    )

    expect(router.state.location.pathname).toBe("/quizzes/t1/export")
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})
