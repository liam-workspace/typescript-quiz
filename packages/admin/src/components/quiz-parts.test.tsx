import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import type { AdminTestDetail } from "../lib/api-types.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { QuizHeader } from "./QuizHeader.js"
import { QuizRow } from "./QuizRow.js"
import { SectionList } from "./SectionList.js"

const detail: AdminTestDetail = {
  id: "quiz-1",
  title: "Practice Test 3",
  status: "draft",
  currentVersionId: "v1",
  updatedAt: "2026-11-30T12:00:00.000Z",
  versionId: "v2",
  description: "Warm-up before the exam.",
  durationSeconds: 1800,
  sections: [
    { id: "s1", title: "Listening", questionCount: 2 },
    { id: "s2", title: "Reading", questionCount: 1 },
  ],
}

describe("QuizHeader", () => {
  it("shows the title as the page heading, the facts, both chips and the draft note", () => {
    render(
      <QuizHeader quiz={detail} questionCount={3} note="Draft · edit here." />,
    )

    expect(
      screen.getByRole("heading", { level: 1, name: "Practice Test 3" }),
    ).toHaveAttribute("data-title")
    expect(
      screen.getByText(/3 questions · 2 sections · 30 minutes · Updated/u),
    ).toBeInTheDocument()
    expect(screen.getByText("Published")).toBeInTheDocument()
    expect(screen.getByText("Draft changes")).toBeInTheDocument()
    expect(
      screen.getByText(
        "Showing the draft. Learners still see the published version.",
      ),
    ).toBeInTheDocument()
    expect(screen.getByText("Warm-up before the exam.")).toBeInTheDocument()
  })

  it("leaves out a duration of zero and the newer-draft note for a never published draft", () => {
    render(
      <QuizHeader
        quiz={{
          ...detail,
          currentVersionId: null,
          durationSeconds: 0,
          description: null,
        }}
        questionCount={1}
        note="n"
      />,
    )

    expect(
      screen.getByText(/^1 question · 2 sections · Updated/u),
    ).toBeInTheDocument()
    expect(screen.getByText("Never published")).toBeInTheDocument()
    expect(screen.queryByText(/Learners still see/u)).not.toBeInTheDocument()
  })
})

describe("SectionList", () => {
  it("lists each section with its question count, or says there are none", () => {
    const view = render(<SectionList sections={detail.sections} />)

    expect(screen.getByText("Listening")).toBeInTheDocument()
    expect(screen.getByText("2 questions")).toBeInTheDocument()
    expect(screen.getByText("1 question")).toBeInTheDocument()

    view.rerender(<SectionList sections={[]} />)
    expect(screen.getByText("No sections yet")).toBeInTheDocument()
  })
})

describe("QuizRow", () => {
  it("links to the quiz and shows its status chips", () => {
    renderWithRouter(
      <QuizRow
        quiz={{
          id: "q-1",
          title: "Warm-up",
          status: "published",
          currentVersionId: "v1",
          updatedAt: "2026-10-01T00:00:00.000Z",
        }}
      />,
    )

    expect(screen.getByRole("link", { name: /Warm-up/u })).toHaveAttribute(
      "href",
      "/quizzes/q-1",
    )
    expect(screen.getByText("Published")).toBeInTheDocument()
  })

  it("escapes an id that would break out of the address", () => {
    renderWithRouter(
      <QuizRow
        quiz={{
          id: "a/b?c",
          title: "Odd",
          status: "draft",
          currentVersionId: null,
          updatedAt: "2026-10-01T00:00:00.000Z",
        }}
      />,
    )

    expect(
      screen.getByRole("link", { name: /Odd/u }).getAttribute("href"),
    ).toBe("/quizzes/a%2Fb%3Fc")
  })
})
