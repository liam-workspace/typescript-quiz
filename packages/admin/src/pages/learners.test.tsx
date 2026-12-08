import { screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { answer, page, visit } from "../test/visit.js"

vi.mock("../lib/admin-access.js", () => ({
  requireAdminAccess: vi.fn(() => Promise.resolve()),
  resetAdminAccess: vi.fn(),
}))

const MIA = "11111111-aaaa-4000-8000-000000000001"
const LEO = "22222222-bbbb-4000-8000-000000000002"
const ATTEMPT = "33333333-cccc-4000-8000-000000000003"
const learner = (
  id: string,
  displayName: string,
  activity: { attemptCount: number; lastAttemptAt: string | null } = {
    attemptCount: 0,
    lastAttemptAt: null,
  },
) => ({
  id,
  displayName,
  email: `${displayName.split(" ")[0]?.toLowerCase() ?? "x"}@example.test`,
  level: null,
  disabled: false,
  ...activity,
})
const result = {
  attemptId: ATTEMPT,
  testId: "t1",
  testTitle: "Fractions",
  learnerId: LEO,
  score: 1,
  maxScore: 2,
  completedAt: "2026-11-25T10:00:00.000Z",
}

describe("learner detail", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("finds a learner past the first page and lists their attempts", async () => {
    const fetch = answer({
      "/api/admin/learners?limit=100": page([learner(MIA, "Mia Tran")], "c1"),
      "/api/admin/learners?limit=100&cursor=c1": page([
        learner(LEO, "Leo Tran", {
          attemptCount: 1,
          lastAttemptAt: "2026-11-25T10:00:00.000Z",
        }),
      ]),
      [`/api/admin/results?limit=20&learnerId=${LEO}`]: page([result]),
    })

    visit(`/learners/${LEO}`)

    expect(
      await screen.findByRole("heading", { level: 1, name: "Leo Tran" }),
    ).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Fractions/u })).toHaveAttribute(
      "href",
      `/results/attempts/${ATTEMPT}`,
    )
    expect(screen.getByRole("link", { name: "All results" })).toHaveAttribute(
      "href",
      `/results?learnerId=${LEO}`,
    )
    expect(screen.getByText(/1 finished attempt · last/u)).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it("says the learner is not there for an id nobody has", async () => {
    answer({
      "/api/admin/learners?limit=100": page([learner(MIA, "Mia Tran")]),
    })
    visit(`/learners/${LEO}`)

    expect(
      await screen.findByText("That learner isn't here"),
    ).toBeInTheDocument()
  })

  it("does not ask the server about something that is not an id", async () => {
    const fetch = answer({})

    visit("/learners/not-an-id")

    expect(
      await screen.findByText("That learner isn't here"),
    ).toBeInTheDocument()
    expect(fetch).not.toHaveBeenCalled()
  })

  it("says so for a learner with no attempts", async () => {
    answer({
      "/api/admin/learners?limit=100": page([learner(MIA, "Mia Tran")]),
      [`/api/admin/results?limit=20&learnerId=${MIA}`]: page([]),
    })
    visit(`/learners/${MIA}`)

    expect(await screen.findByText("No attempts yet")).toBeInTheDocument()
  })

  it("is reachable from an attempt", async () => {
    answer({
      [`/api/admin/results/attempts/${ATTEMPT}`]: {
        ...result,
        learnerName: "Leo Tran",
        answers: [],
      },
    })
    visit(`/results/attempts/${ATTEMPT}`)

    expect(
      await screen.findByRole("link", { name: "Learner" }),
    ).toHaveAttribute("href", `/learners/${LEO}`)
  })
})
