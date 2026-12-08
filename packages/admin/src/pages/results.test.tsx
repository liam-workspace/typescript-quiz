import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { answer, page, problem, visit } from "../test/visit.js"
import {
  AttemptScreen,
  verdictOf,
} from "./_shell.results.attempts.$attemptId.js"

vi.mock("../lib/admin-access.js", () => ({
  requireAdminAccess: vi.fn(() => Promise.resolve()),
  resetAdminAccess: vi.fn(),
}))

const MIA = "11111111-aaaa-4000-8000-000000000001"
const QUIZ = "22222222-bbbb-4000-8000-000000000002"
const ATTEMPT = "33333333-cccc-4000-8000-000000000003"
const result = (over: Record<string, unknown> = {}) => ({
  attemptId: ATTEMPT,
  testId: QUIZ,
  testTitle: "Fractions",
  learnerId: MIA,
  score: 3,
  maxScore: 4,
  completedAt: "2026-11-25T10:00:00.000Z",
  ...over,
})
const learners = page([
  {
    id: MIA,
    displayName: "Mia Tran",
    email: "mia@example.test",
    level: null,
    disabled: false,
    attemptCount: 1,
    lastAttemptAt: null,
  },
])
const quizzes = page([
  {
    id: QUIZ,
    title: "Fractions",
    status: "published",
    currentVersionId: "v1",
    updatedAt: "2026-11-01T00:00:00.000Z",
  },
])
const base = {
  "/api/admin/learners?limit=100": learners,
  "/api/admin/tests?limit=100": quizzes,
}

describe("results list", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("lists finished attempts with the learner's name and the score as a percentage", async () => {
    answer({ ...base, "/api/admin/results?limit=20": page([result()]) })
    visit("/results")

    const row = await screen.findByRole("link", { name: /Mia Tran/u })

    expect(row).toHaveAttribute("href", `/results/attempts/${ATTEMPT}`)
    expect(within(row).getByText("75%")).toBeInTheDocument()
    expect(within(row).getByText(/Fractions/u)).toBeInTheDocument()
  })

  it("filters by quiz through the address and offers to clear it", async () => {
    const user = userEvent.setup()
    const fetch = answer({
      ...base,
      "/api/admin/results?limit=20": page([result()]),
      [`/api/admin/results?limit=20&testId=${QUIZ}`]: page([]),
    })
    const { router } = visit("/results")

    await screen.findByRole("link", { name: /Mia Tran/u })
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Quiz" }),
      QUIZ,
    )
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ testId: QUIZ })
    })

    expect(await screen.findByText("No results match")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Clear filters" }))
    expect(
      await screen.findByRole("link", { name: /Mia Tran/u }),
    ).toBeInTheDocument()
    expect(
      fetch.mock.calls.filter(([url]) => url.startsWith("/api/admin/results?"))
        .length,
    ).toBe(3)
  })

  it("shows the learner filter from the address as a named chip", async () => {
    answer({
      ...base,
      [`/api/admin/results?limit=20&learnerId=${MIA}`]: page([result()]),
    })
    visit(`/results?learnerId=${MIA}`)

    expect(await screen.findByText("Learner: Mia Tran")).toBeInTheDocument()
  })

  it("ignores an id that is not an id, instead of sending it to the server", async () => {
    answer({ ...base, "/api/admin/results?limit=20": page([]) })
    visit("/results?testId=not-an-id&learnerId=%27%3B")

    expect(await screen.findByText("No results yet")).toBeInTheDocument()
  })

  it("still lists attempts when the learner names cannot be read", async () => {
    answer({
      "/api/admin/learners?limit=100": problem(500),
      "/api/admin/tests?limit=100": quizzes,
      "/api/admin/results?limit=20": page([result()]),
    })
    visit("/results")

    expect(
      await screen.findByRole("link", { name: /Learner 11111111/u }),
    ).toBeInTheDocument()
  })

  it("still lists attempts when the quiz choices cannot be read, keeping a chosen quiz selectable", async () => {
    answer({
      ...base,
      "/api/admin/tests?limit=100": problem(500),
      [`/api/admin/results?limit=20&testId=${QUIZ}`]: page([result()]),
    })
    visit(`/results?testId=${QUIZ}`)

    await screen.findByRole("link", { name: /Mia Tran/u })

    expect(screen.getByRole("combobox", { name: "Quiz" })).toHaveValue(QUIZ)
    expect(
      screen.getByRole("option", { name: "Selected quiz" }),
    ).toBeInTheDocument()
  })

  it("loads more results", async () => {
    const user = userEvent.setup()

    answer({
      ...base,
      "/api/admin/results?limit=20": page([result()], "c1"),
      "/api/admin/results?limit=20&cursor=c1": page([
        result({
          attemptId: "44444444-dddd-4000-8000-000000000004",
          testTitle: "Shapes",
        }),
      ]),
    })
    visit("/results")
    await screen.findByRole("link", { name: /Fractions/u })
    await user.click(screen.getByRole("button", { name: "Load more results" }))

    expect(
      await screen.findByRole("link", { name: /Shapes/u }),
    ).toBeInTheDocument()
  })
})

describe("results summaries", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const rollup = (label: string, score: number, maxScore: number) => ({
    id: label,
    label,
    attemptCount: 2,
    score,
    maxScore,
    answeredCount: 8,
    correctCount: 6,
  })
  const rollups = {
    tests: [rollup("Fractions", 3, 4)],
    versions: [],
    sections: [rollup("Math", 1, 4)],
    questions: [],
  }

  it("shows the quiz rollups first and switches the grouping", async () => {
    const user = userEvent.setup()

    answer({ ...base, "/api/admin/results/rollups?limit=20": rollups })
    visit("/results/summary")

    const bar = await screen.findByRole("img", {
      name: "75 percent of points earned",
    })

    expect(bar).toBeInTheDocument()
    expect(screen.getByText("6 of 8 answers correct")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Section" }))
    expect(
      await screen.findByRole("img", { name: "25 percent of points earned" }),
    ).toHaveClass("bar", "clay")
    expect(screen.getByText("Math", { selector: "strong" })).toBeInTheDocument()
  })

  it("scopes the rollups to a quiz and says when a grouping is empty", async () => {
    answer({
      ...base,
      [`/api/admin/results/rollups?limit=20&testId=${QUIZ}`]: rollups,
    })
    visit(`/results/summary?by=versions&testId=${QUIZ}`)

    expect(await screen.findByText("No summaries yet")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Version" })).toHaveAttribute(
      "aria-pressed",
      "true",
    )
  })

  it("shows 0 percent, not NaN, for a row with nothing to score", async () => {
    answer({
      ...base,
      "/api/admin/results/rollups?limit=20": {
        ...rollups,
        tests: [rollup("Empty quiz", 0, 0)],
      },
    })
    visit("/results/summary")

    expect(
      await screen.findByRole("img", { name: "0 percent of points earned" }),
    ).toBeInTheDocument()
  })
})

describe("attempt detail", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const detail = {
    ...result(),
    learnerName: "Mia Tran",
    answers: [
      {
        questionId: "k1",
        response: {
          selectedChoiceIds: ["aaaaaaaa-1111-4000-8000-000000000001"],
        },
        score: 1,
        maxScore: 1,
      },
      {
        questionId: "k2",
        response: {
          selectedChoiceIds: ["bbbbbbbb-1111-4000-8000-000000000002"],
        },
        score: 0,
        maxScore: 1,
      },
      {
        questionId: "k3",
        response: { selectedChoiceIds: [] },
        score: 0,
        maxScore: 1,
      },
      {
        questionId: "k4",
        response: {
          selectedChoiceIds: [
            "cccccccc-1111-4000-8000-000000000003",
            "dddddddd-1111-4000-8000-000000000004",
          ],
        },
        score: 1,
        maxScore: 2,
      },
      { questionId: "k5", response: "something new", score: 0, maxScore: 1 },
    ],
  }

  it("shows the audit notice and one verdict per question", async () => {
    answer({ [`/api/admin/results/attempts/${ATTEMPT}`]: detail })
    visit(`/results/attempts/${ATTEMPT}`)

    expect(
      await screen.findByRole("heading", { level: 1, name: "Mia Tran · 75%" }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "Read only. Opening this attempt is recorded in the audit log.",
      ),
    ).toBeInTheDocument()
    expect(screen.getByText("Correct · 1 pt")).toBeInTheDocument()
    expect(screen.getByText("Wrong · 0 pt")).toBeInTheDocument()
    expect(screen.getByText("Left blank")).toBeInTheDocument()
    expect(screen.getByText("Partly · 1 of 2 pts")).toBeInTheDocument()
    expect(screen.getByText("Response unavailable")).toBeInTheDocument()
    expect(screen.getByText("0 pt")).toBeInTheDocument()
    expect(screen.getByText("Chose cccccccc, dddddddd")).toBeInTheDocument()
  })

  it("asks the server for an attempt with no-store, because it is audited and private", async () => {
    const fetch = answer({ [`/api/admin/results/attempts/${ATTEMPT}`]: detail })

    visit(`/results/attempts/${ATTEMPT}`)
    await screen.findByRole("heading", { level: 1 })

    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ cache: "no-store" })
  })

  it("says the attempt is not there for an unknown id", async () => {
    answer({
      [`/api/admin/results/attempts/${ATTEMPT}`]: problem(
        404,
        "attempt_not_found",
      ),
    })
    visit(`/results/attempts/${ATTEMPT}`)

    expect(
      await screen.findByText("That attempt isn't here"),
    ).toBeInTheDocument()
  })

  it("reads a verdict from the points alone", () => {
    expect(
      verdictOf({
        questionId: "q",
        response: { selectedChoiceIds: ["x"] },
        score: 2,
        maxScore: 2,
      }).label,
    ).toBe("Correct · 2 pts")
    expect(
      verdictOf({
        questionId: "q",
        response: { selectedChoiceIds: ["x"] },
        score: 0,
        maxScore: 1,
      }).label,
    ).toBe("Wrong · 0 pt")
    expect(
      verdictOf({ questionId: "q", response: null, score: 0, maxScore: 0 })
        .label,
    ).toBe("0 pt")
  })

  it("renders without a router", () => {
    render(<AttemptScreen attempt={{ ...detail, answers: [] }} />)

    expect(screen.getByText("No answers recorded")).toBeInTheDocument()
  })
})
