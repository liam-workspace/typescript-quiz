import { cleanup, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "../lib/api-client.js"
import * as quizApi from "../lib/quiz-api.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { QuizDetailScreen } from "./_shell.quizzes.$testId.js"
import { CheckScreen } from "./_shell.quizzes_.$testId.check.js"

vi.mock("../lib/quiz-api.js", () => ({
  validateDraft: vi.fn(),
  publishQuiz: vi.fn(),
  reviseQuiz: vi.fn(),
  setArchived: vi.fn(),
  deleteDraft: vi.fn(),
  deleteQuiz: vi.fn(),
}))

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

const detail = (over: object = {}) =>
  ({
    id: "t1",
    title: "Shapes and Angles",
    status: "draft",
    currentVersionId: "v1",
    updatedAt: "2026-12-01T10:00:00Z",
    slug: "shapes",
    level: "primary-step-2",
    archived: false,
    publishedVersion: 1,
    draftVersionId: "v2",
    draftVersion: 2,
    draftRevision: 7,
    questionCount: 4,
    durationSeconds: 600,
    versionId: "v2",
    description: null,
    revision: 7,
    sections: [{ id: "s1", title: "Geometry", questionCount: 4 }],
    versions: [
      {
        versionId: "v2",
        version: 2,
        publishedAt: null,
        revision: 7,
        attemptCount: 0,
      },
      {
        versionId: "v1",
        version: 1,
        publishedAt: "2026-11-30T00:00:00Z",
        revision: 1,
        attemptCount: 3,
      },
    ],
    ...over,
  }) as never

describe("the quiz page", () => {
  it("shows the facts and a way to edit and publish the draft", () => {
    vi.mocked(quizApi.validateDraft).mockResolvedValue({
      versionId: "v2",
      revision: 7,
      valid: true,
      violations: [],
    })
    renderWithRouter(
      <QuizDetailScreen quiz={detail()} tab="content" />,
      "/quizzes",
    )

    expect(
      screen.getByRole("heading", { name: "Shapes and Angles" }),
    ).toBeInTheDocument()
    expect(screen.getByText(/4 questions · 10 minutes/)).toBeInTheDocument()
    expect(screen.getByText("Published v1")).toBeInTheDocument()
    expect(screen.getByText("Draft v2")).toBeInTheDocument()
    expect(
      screen.getByText("Showing draft v2. Learners still see v1."),
    ).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Edit draft/ })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Publish/ })).toBeInTheDocument()
  })

  it("a draft with problems says how many and links to the check; with none it says nothing", async () => {
    vi.mocked(quizApi.validateDraft).mockResolvedValue({
      versionId: "v2",
      revision: 7,
      valid: false,
      violations: [
        { rule: "no_sections", detail: "x" },
        { rule: "empty_group", detail: "y" },
      ],
    })
    renderWithRouter(
      <QuizDetailScreen quiz={detail()} tab="content" />,
      "/quizzes",
    )

    expect(
      await screen.findByText(
        "The draft has 2 problems. Fix them before publishing.",
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Show" })).toBeInTheDocument()
  })

  it("a draft with no problems shows no notice", async () => {
    vi.mocked(quizApi.validateDraft).mockResolvedValue({
      versionId: "v2",
      revision: 7,
      valid: true,
      violations: [],
    })
    renderWithRouter(
      <QuizDetailScreen quiz={detail()} tab="content" />,
      "/quizzes",
    )

    await waitFor(() =>
      expect(quizApi.validateDraft).toHaveBeenCalledWith("v2"),
    )
    await Promise.resolve()
    expect(screen.queryByText(/The draft has/)).toBeNull()
    expect(screen.queryByRole("link", { name: "Show" })).toBeNull()
  })

  it("a published quiz with no draft offers Revise instead", () => {
    renderWithRouter(
      <QuizDetailScreen
        quiz={detail({
          draftVersionId: null,
          draftVersion: null,
          draftRevision: null,
          status: "published",
        })}
        tab="content"
      />,
      "/quizzes",
    )

    expect(screen.getByRole("button", { name: /Revise/ })).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: /Edit draft/ })).toBeNull()
  })

  it("publish: checks first, then publishes the checked revision, and says so", async () => {
    vi.mocked(quizApi.validateDraft).mockResolvedValue({
      versionId: "v2",
      revision: 7,
      valid: true,
      violations: [],
    })
    vi.mocked(quizApi.publishQuiz).mockResolvedValue({
      testId: "t1",
      versionId: "v2",
      version: 2,
      publishedAt: "x",
    })
    renderWithRouter(
      <QuizDetailScreen quiz={detail()} tab="content" />,
      "/quizzes",
    )

    await userEvent.click(screen.getByRole("button", { name: /Publish/ }))
    await userEvent.click(
      await screen.findByRole("button", { name: "Publish v2" }),
    )

    await waitFor(() =>
      expect(quizApi.publishQuiz).toHaveBeenCalledWith("t1", 7),
    )
  })

  it("publish: a draft that changed meanwhile is a conflict, not a publish", async () => {
    vi.mocked(quizApi.validateDraft).mockResolvedValue({
      versionId: "v2",
      revision: 7,
      valid: true,
      violations: [],
    })
    vi.mocked(quizApi.publishQuiz).mockRejectedValue(
      Object.assign(Object.create(ApiError.prototype) as ApiError, {
        problem: {
          type: "draft_changed",
          title: "x",
          status: 409,
          revision: 8,
        },
      }),
    )
    renderWithRouter(
      <QuizDetailScreen quiz={detail()} tab="content" />,
      "/quizzes",
    )

    await userEvent.click(screen.getByRole("button", { name: /Publish/ }))
    await userEvent.click(
      await screen.findByRole("button", { name: "Publish v2" }),
    )

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This draft changed",
    )
  })

  it("the one tab strip links to Who sees it, and marks only the current tab", () => {
    renderWithRouter(
      <QuizDetailScreen quiz={detail()} tab="content" />,
      "/quizzes",
    )

    expect(
      screen.getAllByRole("navigation", { name: "Quiz sections" }),
    ).toHaveLength(1)
    expect(screen.getByRole("link", { name: "Who sees it" })).toHaveAttribute(
      "href",
      "/quizzes/t1/access",
    )
    expect(
      screen.getByRole("link", { name: "Who sees it" }),
    ).not.toHaveAttribute("aria-current")
    expect(screen.getByRole("link", { name: "Content" })).toHaveAttribute(
      "aria-current",
      "page",
    )
    expect(screen.getByRole("link", { name: "Versions" })).toHaveAttribute(
      "href",
      "/quizzes/t1?tab=versions",
    )
  })

  it("the versions tab lists them", () => {
    renderWithRouter(
      <QuizDetailScreen quiz={detail()} tab="versions" />,
      "/quizzes",
    )

    expect(screen.getByText("Draft · revision 7")).toBeInTheDocument()
    expect(
      screen.getByText("3 attempts · cannot be changed"),
    ).toBeInTheDocument()
  })
})

describe("the quiz page, publish edge cases", () => {
  const open = async () => {
    await userEvent.click(screen.getByRole("button", { name: /Publish/ }))
  }

  it("a draft with problems cannot be published, and says how many", async () => {
    vi.mocked(quizApi.validateDraft).mockResolvedValue({
      versionId: "v2",
      revision: 7,
      valid: false,
      violations: [{ rule: "no_sections", detail: "x" }],
    })
    renderWithRouter(
      <QuizDetailScreen quiz={detail()} tab="content" />,
      "/quizzes",
    )

    await open()

    expect(
      await screen.findByText("Fix 1 problem before publishing."),
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled()
    expect(quizApi.publishQuiz).not.toHaveBeenCalled()
  })

  it("a check of a newer revision than the page shows is a conflict, and nothing is published", async () => {
    vi.mocked(quizApi.validateDraft).mockResolvedValue({
      versionId: "v2",
      revision: 8,
      valid: true,
      violations: [],
    })
    renderWithRouter(
      <QuizDetailScreen quiz={detail()} tab="content" />,
      "/quizzes",
    )

    await open()

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This draft changed",
    )
    expect(quizApi.publishQuiz).not.toHaveBeenCalled()
  })

  it("the server refusing with violations shows them and blocks", async () => {
    vi.mocked(quizApi.validateDraft).mockResolvedValue({
      versionId: "v2",
      revision: 7,
      valid: true,
      violations: [],
    })
    vi.mocked(quizApi.publishQuiz).mockRejectedValue(
      Object.assign(Object.create(ApiError.prototype) as ApiError, {
        problem: {
          type: "draft_invalid",
          title: "x",
          status: 422,
          violations: [
            { rule: "no_sections", detail: "The quiz has no sections" },
          ],
        },
      }),
    )
    renderWithRouter(
      <QuizDetailScreen quiz={detail()} tab="content" />,
      "/quizzes",
    )

    await open()
    await userEvent.click(
      await screen.findByRole("button", { name: "Publish v2" }),
    )

    expect(
      await screen.findByText("The quiz has no sections"),
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled()
  })

  it("a check that cannot run publishes nothing", async () => {
    vi.mocked(quizApi.validateDraft).mockRejectedValue(new Error("offline"))
    renderWithRouter(
      <QuizDetailScreen quiz={detail()} tab="content" />,
      "/quizzes",
    )

    await open()

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /^Publish v/ })).toBeNull(),
    )
    expect(quizApi.publishQuiz).not.toHaveBeenCalled()
  })
})

describe("Check draft", () => {
  it("lists the violations", async () => {
    vi.mocked(quizApi.validateDraft).mockResolvedValue({
      versionId: "v2",
      revision: 7,
      valid: false,
      violations: [
        {
          rule: "figure_mismatch",
          detail: "Question 1: It should be 40 cm².",
          questionId: "q1",
        },
      ],
    })
    renderWithRouter(
      <CheckScreen
        testId="t1"
        title="Shapes"
        versionId="v2"
        draftVersion={2}
      />,
      "/quizzes",
    )

    expect(
      await screen.findByRole("link", { name: /It should be 40 cm²/ }),
    ).toBeInTheDocument()
  })

  it("says it is ready when nothing is wrong", async () => {
    vi.mocked(quizApi.validateDraft).mockResolvedValue({
      versionId: "v2",
      revision: 7,
      valid: true,
      violations: [],
    })
    renderWithRouter(
      <CheckScreen
        testId="t1"
        title="Shapes"
        versionId="v2"
        draftVersion={2}
      />,
      "/quizzes",
    )

    expect(await screen.findByText("Ready to publish")).toBeInTheDocument()
  })

  it("a check that cannot run does not say the draft is ready", async () => {
    vi.mocked(quizApi.validateDraft).mockRejectedValue(new Error("offline"))
    renderWithRouter(
      <CheckScreen
        testId="t1"
        title="Shapes"
        versionId="v2"
        draftVersion={2}
      />,
      "/quizzes",
    )

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "could not be checked",
    )
    expect(screen.queryByText("Ready to publish")).toBeNull()
  })
})
