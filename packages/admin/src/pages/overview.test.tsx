import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { answer, page, problem, visit } from "../test/visit.js"
import { OverviewScreen, type OverviewData } from "./_shell.index.js"

vi.mock("../lib/admin-access.js", () => ({
  requireAdminAccess: vi.fn(() => Promise.resolve()),
  resetAdminAccess: vi.fn(),
}))

const MIA = "11111111-aaaa-4000-8000-000000000001"
const counts = {
  tests: { total: 4, drafts: 7, published: 3 },
  attempts: { total: 10, inProgress: 2, completed: 8 },
  learners: { total: 3 },
}
const draft = (id: string, title: string, currentVersionId: string | null) => ({
  id,
  title,
  status: "draft",
  currentVersionId,
  updatedAt: "2026-11-30T12:00:00.000Z",
})
const result = {
  attemptId: "33333333-cccc-4000-8000-000000000003",
  testId: "t1",
  testTitle: "Fractions",
  learnerId: MIA,
  score: 3,
  maxScore: 4,
  completedAt: "2026-11-25T10:00:00.000Z",
}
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
const all = {
  "/api/admin/overview": counts,
  "/api/admin/tests?status=draft&limit=5": page([
    draft("q1", "Reading Practice", null),
    draft("q2", "Practice Test 3", "v1"),
  ]),
  "/api/admin/results?limit=4": page([result]),
  "/api/admin/learners?limit=100": learners,
}

describe("overview from the real route", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("shows the counts as links, the drafts that need attention and the recent results", async () => {
    answer(all)
    visit("/")

    expect(
      await screen.findByRole("link", { name: "Drafts 7" }),
    ).toHaveAttribute("href", "/quizzes?status=draft")
    expect(screen.getByRole("link", { name: "Published 3" })).toHaveAttribute(
      "href",
      "/quizzes?status=published",
    )
    expect(screen.getByRole("link", { name: "Learners 3" })).toHaveAttribute(
      "href",
      "/learners",
    )
    expect(screen.getByRole("link", { name: "Completed 8" })).toHaveAttribute(
      "href",
      "/results",
    )
    expect(screen.getByRole("link", { name: "In progress 2" })).toHaveAttribute(
      "href",
      "/results",
    )

    const attention = screen.getByRole("region", {
      name: "Needs your attention",
    })

    expect(within(attention).getByText("Never published")).toBeInTheDocument()
    expect(
      within(attention).getByText("Draft changes not published"),
    ).toBeInTheDocument()
    expect(
      within(attention).getByRole("link", { name: "5 more drafts" }),
    ).toHaveAttribute("href", "/quizzes?status=draft")
    expect(
      within(screen.getByRole("region", { name: "Recent results" })).getByRole(
        "link",
        { name: /Mia Tran/u },
      ),
    ).toBeInTheDocument()
  })

  it("says everything is up to date when no draft is waiting", async () => {
    answer({
      ...all,
      "/api/admin/tests?status=draft&limit=5": page([]),
      "/api/admin/overview": {
        ...counts,
        tests: { total: 3, drafts: 0, published: 3 },
      },
    })
    visit("/")

    expect(
      await screen.findByText("Everything is up to date."),
    ).toBeInTheDocument()
    expect(screen.queryByText(/more draft/u)).not.toBeInTheDocument()
  })

  it("shows the counts at 0 and an invitation when there are no quizzes at all", async () => {
    answer({
      ...all,
      "/api/admin/overview": {
        tests: { total: 0, drafts: 0, published: 0 },
        attempts: { total: 0, inProgress: 0, completed: 0 },
        learners: { total: 0 },
      },
    })
    visit("/")

    expect(
      await screen.findByRole("link", { name: "Quizzes 0" }),
    ).toBeInTheDocument()
    expect(screen.getByText("No quizzes yet")).toBeInTheDocument()
    expect(screen.queryByText("Needs your attention")).not.toBeInTheDocument()
  })

  it("keeps the counts when the drafts list fails, and retries just that", async () => {
    const user = userEvent.setup()
    let draftCalls = 0

    answer({
      ...all,
      "/api/admin/tests?status=draft&limit=5": () => {
        draftCalls += 1

        return draftCalls === 1
          ? problem(500)()
          : Response.json(page([draft("q1", "Reading Practice", null)]))
      },
    })
    visit("/")

    expect(await screen.findByText("Could not load drafts")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Drafts 7" })).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Try again" }))
    expect(await screen.findByText("Reading Practice")).toBeInTheDocument()
  })

  it("shows the page error when the counts themselves fail", async () => {
    answer({ ...all, "/api/admin/overview": problem(500) })
    visit("/")

    expect(
      await screen.findByText("Could not load this page"),
    ).toBeInTheDocument()
  })
})

describe("OverviewScreen", () => {
  const data: OverviewData = {
    overview: counts,
    drafts: { ok: true, value: page([]) },
    recent: { ok: true, value: page([]) },
    names: { nameOf: () => "x" },
  }

  it("greets by the hour and the first name, and says today's date", () => {
    const morning = new Date(2026, 11, 1, 9, 0)

    renderWithRouter(
      <OverviewScreen
        data={data}
        now={morning}
        userName="Sam Tran"
        offline={false}
        onRetry={vi.fn()}
      />,
    )

    expect(
      screen.getByRole("heading", { level: 1, name: "Good morning, Sam" }),
    ).toBeInTheDocument()
    expect(screen.getByText(/^Tue,? 1 Dec$/u)).toBeInTheDocument()
  })

  it("greets without a name when the account has none", () => {
    renderWithRouter(
      <OverviewScreen
        data={data}
        now={new Date(2026, 11, 1, 19, 0)}
        userName={null}
        offline={false}
        onRetry={vi.fn()}
      />,
    )

    expect(
      screen.getByRole("heading", { level: 1, name: "Good evening" }),
    ).toBeInTheDocument()
  })

  it("says the admin is offline in a failed section", () => {
    renderWithRouter(
      <OverviewScreen
        data={{ ...data, recent: { ok: false } }}
        now={new Date(2026, 11, 1, 9, 0)}
        userName={null}
        offline
        onRetry={vi.fn()}
      />,
    )

    expect(
      screen.getByText("You're offline. Reconnect, then try again."),
    ).toBeInTheDocument()
  })
})
