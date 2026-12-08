import { cleanup, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import * as adminApi from "../lib/admin-api.js"
import { IDS, questionOf, versionDetail } from "../test/fixtures.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { PublishedQuestionScreen } from "./_shell.questions.$versionId.$questionId.js"
import { QuestionsScreen } from "./_shell.questions.index.js"

vi.mock("../lib/admin-api.js", () => ({
  listAdminQuestions: vi.fn(),
  getAdminTest: vi.fn(),
}))
vi.mock("../lib/quiz-api.js", () => ({
  getVersion: vi.fn(),
  reviseQuiz: vi.fn(),
  setArchived: vi.fn(),
  deleteDraft: vi.fn(),
  deleteQuiz: vi.fn(),
}))

afterEach(cleanup)

const item = (over: object = {}) => ({
  id: "q1",
  prompt: "What is $\\frac{1}{4}$ ?",
  choices: [],
  testId: "t1",
  testTitle: "Fractions",
  versionId: "v1",
  draft: false,
  sectionTitle: "Math",
  sectionType: "math",
  ...over,
})

describe("the questions list", () => {
  it("shows each question with its quiz and state, and links to the right place", async () => {
    vi.mocked(adminApi.listAdminQuestions).mockResolvedValue({
      items: [
        item(),
        item({
          id: "q2",
          prompt: "Area?",
          draft: true,
          testId: "t2",
          testTitle: "Shapes",
          versionId: "v2",
          sectionType: "geometry",
          sectionTitle: "Geometry",
        }),
      ],
      nextCursor: null,
    } as never)
    renderWithRouter(<QuestionsScreen />, "/questions")

    expect(await screen.findByText("Fractions")).toBeInTheDocument()
    expect(screen.getByText("Published")).toBeInTheDocument()
    expect(screen.getByText("Draft")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Area\?/ })).toHaveAttribute(
      "href",
      expect.stringMatching(/\/quizzes\/t2\/edit\?node=q(:|%3A)q2/),
    )
    expect(screen.getByRole("link", { name: /What is/ })).toHaveAttribute(
      "href",
      expect.stringContaining("/questions/v1/q1"),
    )
  })

  it("searching asks the server, with the word typed", async () => {
    vi.mocked(adminApi.listAdminQuestions).mockResolvedValue({
      items: [],
      nextCursor: null,
    } as never)
    renderWithRouter(<QuestionsScreen />, "/questions")

    await userEvent.type(screen.getByLabelText("Search question text"), "area")

    await waitFor(() =>
      expect(adminApi.listAdminQuestions).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: "area" }),
      ),
    )
    expect(await screen.findByText("No questions match")).toBeInTheDocument()
  })

  it("Load more appends the next page", async () => {
    vi.mocked(adminApi.listAdminQuestions)
      .mockResolvedValueOnce({ items: [item()], nextCursor: "c2" } as never)
      .mockResolvedValueOnce({
        items: [item({ id: "q3", prompt: "Second page" })],
        nextCursor: null,
      } as never)
    renderWithRouter(<QuestionsScreen />, "/questions")

    await userEvent.click(
      await screen.findByRole("button", { name: "Load more" }),
    )

    expect(await screen.findByText("Second page")).toBeInTheDocument()
    expect(adminApi.listAdminQuestions).toHaveBeenLastCalledWith(
      expect.objectContaining({ cursor: "c2" }),
    )
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull()
  })
})

describe("the published question view", () => {
  const published = () => {
    const d = versionDetail({ published: true, version: 1, revision: 1 })

    d.sections[0].groups[0].questions[0] = questionOf({
      solutionBlocks: [{ kind: "text", value: "Area is length times width." }],
    })

    return d
  }

  it("is read-only, marks the right answer, shows the worked solution and offers to revise", () => {
    renderWithRouter(
      <PublishedQuestionScreen
        detail={published()}
        questionId={IDS.q1}
        test={
          {
            id: IDS.test,
            title: "Shapes",
            draftVersionId: null,
            publishedVersion: 1,
          } as never
        }
      />,
      "/questions",
    )

    expect(
      screen.getByText("This is the published version. It cannot be changed."),
    ).toBeInTheDocument()
    expect(screen.getByText("Correct")).toBeInTheDocument()
    expect(screen.getByText("Area is length times width.")).toBeInTheDocument()
    expect(
      screen.getByRole("img", { name: /Rectangle, 8 cm long/ }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Revise quiz to edit" }),
    ).toBeInTheDocument()
  })

  it("with a draft already open it links to the draft instead", () => {
    renderWithRouter(
      <PublishedQuestionScreen
        detail={published()}
        questionId={IDS.q1}
        test={
          {
            id: IDS.test,
            title: "Shapes",
            draftVersionId: "v2",
            publishedVersion: 1,
          } as never
        }
      />,
      "/questions",
    )

    expect(
      screen.getByRole("link", { name: "Edit in draft" }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "Revise quiz to edit" }),
    ).toBeNull()
  })

  it("never draws a choice picture that is not a safe SVG", () => {
    const d = published()

    d.sections[0].groups[0].questions[0].choices[1].imageSvg =
      '<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>'
    renderWithRouter(
      <PublishedQuestionScreen
        detail={d}
        questionId={IDS.q1}
        test={
          {
            id: IDS.test,
            title: "Shapes",
            draftVersionId: null,
            publishedVersion: 1,
          } as never
        }
      />,
      "/questions",
    )

    expect(screen.getByText(/not a safe SVG/)).toBeInTheDocument()
    expect(document.querySelector("script")).toBeNull()
  })

  it("asks before revising", async () => {
    renderWithRouter(
      <PublishedQuestionScreen
        detail={published()}
        questionId={IDS.q1}
        test={
          {
            id: IDS.test,
            title: "Shapes",
            draftVersionId: null,
            publishedVersion: 1,
          } as never
        }
      />,
      "/questions",
    )

    await userEvent.click(
      screen.getByRole("button", { name: "Revise quiz to edit" }),
    )

    expect(await screen.findByText("Revise “Shapes”?")).toBeInTheDocument()
  })

  it("does not call an unpublished version published", () => {
    renderWithRouter(
      <PublishedQuestionScreen
        detail={{ ...published(), published: false }}
        questionId={IDS.q1}
        test={
          {
            id: IDS.test,
            title: "Shapes",
            draftVersionId: null,
            publishedVersion: 1,
          } as never
        }
      />,
      "/questions",
    )

    expect(
      screen.queryByText(
        "This is the published version. It cannot be changed.",
      ),
    ).toBeNull()
    expect(
      screen.getByText("This version is not published."),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "Revise quiz to edit" }),
    ).toBeNull()
  })

  it("offers no Revise for an archived quiz", () => {
    renderWithRouter(
      <PublishedQuestionScreen
        detail={published()}
        questionId={IDS.q1}
        test={
          {
            id: IDS.test,
            title: "Shapes",
            draftVersionId: null,
            publishedVersion: 1,
            status: "archived",
            archived: true,
          } as never
        }
      />,
      "/questions",
    )

    expect(
      screen.queryByRole("button", { name: "Revise quiz to edit" }),
    ).toBeNull()
  })

  it("an unknown question says so", () => {
    renderWithRouter(
      <PublishedQuestionScreen
        detail={published()}
        questionId="nope"
        test={
          {
            id: IDS.test,
            title: "Shapes",
            draftVersionId: null,
            publishedVersion: 1,
          } as never
        }
      />,
      "/questions",
    )

    expect(screen.getByText("That question isn't here")).toBeInTheDocument()
  })
})
