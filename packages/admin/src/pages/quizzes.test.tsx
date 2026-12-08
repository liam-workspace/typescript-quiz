import { cleanup, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { answer, page, problem, visit } from "../test/visit.js"

vi.mock("../lib/admin-access.js", () => ({
  requireAdminAccess: vi.fn(() => Promise.resolve()),
  resetAdminAccess: vi.fn(),
}))

const noop = (): void => undefined

const quiz = (
  id: string,
  title: string,
  status: "draft" | "published" = "published",
) => ({
  id,
  title,
  status,
  currentVersionId: status === "published" ? "v1" : null,
  updatedAt: "2026-11-30T12:00:00.000Z",
})
const detail = {
  ...quiz("quiz-1", "Practice Test 3", "draft"),
  versionId: "v1",
  description: null,
  durationSeconds: 600,
  sections: [{ id: "s1", title: "Listening", questionCount: 1 }],
}

describe("quizzes list", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("lists quizzes with their status chips and links", async () => {
    answer({
      "/api/admin/tests?limit=20": page([
        quiz("q1", "Warm-up"),
        quiz("q2", "Fractions", "draft"),
      ]),
    })
    visit("/quizzes")

    const link = await screen.findByRole("link", { name: /Warm-up/u })

    expect(link).toHaveAttribute("href", "/quizzes/q1")
    expect(screen.getByText("Never published")).toBeInTheDocument()
    expect(
      screen.getByRole("heading", { level: 1, name: "Quizzes" }),
    ).toBeInTheDocument()
  })

  it("asks the server for the filter and the search in the address", async () => {
    const fetch = answer({
      "/api/admin/tests?limit=20&status=draft&search=area": page([
        quiz("q3", "Area", "draft"),
      ]),
    })

    visit("/quizzes?status=draft&search=area")

    expect(
      await screen.findByRole("link", { name: /Area/u }),
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Drafts" })).toHaveAttribute(
      "aria-pressed",
      "true",
    )
    expect(
      screen.getByRole("searchbox", { name: "Search quizzes" }),
    ).toHaveValue("area")
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("ignores a filter value the server does not know instead of failing", async () => {
    answer({ "/api/admin/tests?limit=20": page([quiz("q1", "Warm-up")]) })
    visit("/quizzes?status=nonsense")

    expect(
      await screen.findByRole("link", { name: /Warm-up/u }),
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "All" })).toHaveAttribute(
      "aria-pressed",
      "true",
    )
  })

  it("changes the filter and the search by navigating", async () => {
    const user = userEvent.setup()
    const fetch = answer({
      "/api/admin/tests?limit=20": page([quiz("q1", "Warm-up")]),
      "/api/admin/tests?limit=20&status=published": page([
        quiz("q1", "Warm-up"),
      ]),
      "/api/admin/tests?limit=20&status=published&search=warm": page([
        quiz("q1", "Warm-up"),
      ]),
    })
    const { router } = visit("/quizzes")

    await screen.findByRole("link", { name: /Warm-up/u })
    await user.click(screen.getByRole("button", { name: "Published" }))
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ status: "published" })
    })
    await user.type(
      screen.getByRole("searchbox", { name: "Search quizzes" }),
      "warm{Enter}",
    )
    await waitFor(() => {
      expect(router.state.location.search).toEqual({
        status: "published",
        search: "warm",
      })
    })
    await screen.findByRole("link", { name: /Warm-up/u })

    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      "/api/admin/tests?limit=20",
      "/api/admin/tests?limit=20&status=published",
      "/api/admin/tests?limit=20&status=published&search=warm",
    ])
  })

  it("loads the next page and keeps the first", async () => {
    const user = userEvent.setup()

    answer({
      "/api/admin/tests?limit=20": page([quiz("q1", "Warm-up")], "c1"),
      "/api/admin/tests?limit=20&cursor=c1": page([quiz("q2", "Fractions")]),
    })
    visit("/quizzes")
    await screen.findByRole("link", { name: /Warm-up/u })
    await user.click(screen.getByRole("button", { name: "Load more quizzes" }))

    expect(
      await screen.findByRole("link", { name: /Fractions/u }),
    ).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Warm-up/u })).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: /Load more/u }),
    ).not.toBeInTheDocument()
  })

  it("tells an empty library from an empty search", async () => {
    answer({
      "/api/admin/tests?limit=20": page([]),
      "/api/admin/tests?limit=20&search=zzz": page([]),
    })
    const view = visit("/quizzes")

    expect(await screen.findByText("No quizzes yet")).toBeInTheDocument()
    view.unmount()
    visit("/quizzes?search=zzz")
    expect(await screen.findByText("No quizzes match")).toBeInTheDocument()
  })

  it("shows a retry when the list cannot load, and loads it on retry", async () => {
    const user = userEvent.setup()
    let calls = 0

    answer({
      "/api/admin/tests?limit=20": () => {
        calls += 1

        return calls === 1
          ? problem(500)()
          : Response.json(page([quiz("q1", "Warm-up")]))
      },
    })
    visit("/quizzes")
    await user.click(await screen.findByRole("button", { name: "Try again" }))

    expect(
      await screen.findByRole("link", { name: /Warm-up/u }),
    ).toBeInTheDocument()
  })
})

describe("quiz detail", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("shows the quiz and its sections", async () => {
    answer({
      "/api/admin/tests/quiz-1": detail,
      "/api/admin/questions?limit=20&testId=quiz-1": page([
        {
          id: "k1",
          prompt: "Which number is even?",
          choices: [
            { id: "c1", label: "Two", isCorrect: true },
            { id: "c2", label: "Three", isCorrect: false },
          ],
        },
      ]),
    })
    visit("/quizzes/quiz-1")

    expect(
      await screen.findByRole("heading", { level: 1, name: "Practice Test 3" }),
    ).toBeInTheDocument()
    expect(
      within(screen.getByRole("region", { name: "Sections" })).getByText(
        "Listening",
      ),
    ).toBeInTheDocument()
  })

  it("offers New quiz and Import, and the new quiz and import pages open", async () => {
    answer({ "/api/admin/tests?limit=20": page([quiz("q1", "Warm-up")]) })
    const { router } = visit("/quizzes")

    expect(
      await screen.findByRole("link", { name: "New quiz" }),
    ).toHaveAttribute("href", "/quizzes/new")
    expect(screen.getByRole("link", { name: "Import" })).toHaveAttribute(
      "href",
      "/quizzes/import",
    )

    await userEvent.click(screen.getByRole("link", { name: "New quiz" }))
    expect(
      await screen.findByRole("heading", { level: 1, name: "New quiz" }),
    ).toBeInTheDocument()
    await router.navigate({ to: "/quizzes/import" })
    expect(
      await screen.findByRole("heading", { level: 1, name: "Import a quiz" }),
    ).toBeInTheDocument()
  })

  it("exports the version it was asked for, and ignores a version that is not a number", async () => {
    const doc = {
      title: "Shapes",
      slug: "shapes",
      durationSeconds: 60,
      sections: [],
    }
    const fetch = answer({
      "/api/admin/tests/q1/export?version=2": doc,
      "/api/admin/tests/q1/export": doc,
    })
    visit("/quizzes/q1/export?version=2")

    expect(await screen.findByText(/"slug": "shapes"/)).toBeInTheDocument()
    expect(fetch.mock.calls.at(-1)?.[0]).toBe(
      "/api/admin/tests/q1/export?version=2",
    )

    for (const bad of ["abc", "0", "-1", "1.5", "1e21", "9007199254740993"]) {
      cleanup()
      fetch.mockClear()
      visit(`/quizzes/q1/export?version=${bad}`)
      // oxlint-disable-next-line no-await-in-loop -- each page must finish before the next is opened
      expect(await screen.findByText(/"slug": "shapes"/)).toBeInTheDocument()
      expect(fetch.mock.calls.map((call) => call[0])).toEqual([
        "/api/admin/tests/q1/export",
      ])
    }
  })

  it("moving to another version of the export does not leave the old one on screen", async () => {
    const doc = {
      title: "Shapes",
      slug: "shapes",
      durationSeconds: 60,
      sections: [],
    }
    const never = new Promise<Response>(noop)

    answer({
      "/api/admin/tests/q1/export?version=2": doc,
      "/api/admin/tests/q1/export?version=3": () => never,
    })
    const { router } = visit("/quizzes/q1/export?version=2")

    expect(await screen.findByText(/"slug": "shapes"/)).toBeInTheDocument()
    await router.navigate({
      to: "/quizzes/$testId/export",
      params: { testId: "q1" },
      search: { version: 3 },
    })
    await waitFor(() =>
      expect(screen.queryByText(/"slug": "shapes"/)).toBeNull(),
    )
  })

  describe("after an action the page shows the new state", () => {
    const published = {
      ...detail,
      id: "q1",
      status: "published",
      currentVersionId: "v1",
      archived: false,
      publishedVersion: 1,
      draftVersionId: null,
      draftVersion: null,
      draftRevision: null,
    }
    const questions = "/api/admin/questions?limit=20&testId=q1"

    it("archiving offers Unarchive", async () => {
      let current: object = published

      answer({
        "/api/admin/tests/q1": () => Response.json(current),
        [questions]: page([]),
        "/api/admin/tests/q1/archive": () => {
          current = { ...published, status: "archived", archived: true }

          return Response.json({
            testId: "q1",
            archived: true,
            archivedAt: "x",
          })
        },
      })
      visit("/quizzes/q1")
      await userEvent.click(
        await screen.findByRole("button", { name: "More actions" }),
      )
      await userEvent.click(screen.getByRole("button", { name: /^Archive/ }))
      await userEvent.click(screen.getByRole("button", { name: "Archive" }))

      await userEvent.click(
        await screen.findByRole("button", { name: "More actions" }),
      )
      expect(
        await screen.findByRole("button", { name: /Unarchive/ }),
      ).toBeInTheDocument()
    })

    it("deleting the draft of an archived quiz leaves no Edit draft or Delete draft", async () => {
      const archivedWithDraft = {
        ...published,
        versionId: "v2",
        revision: 4,
        status: "archived",
        archived: true,
        draftVersionId: "v2",
        draftVersion: 2,
        draftRevision: 4,
      }
      const archivedPublished = {
        ...published,
        revision: 4,
        status: "archived",
        archived: true,
      }
      let current: object = archivedWithDraft

      answer({
        "/api/admin/tests/q1": () => Response.json(current),
        [questions]: page([]),
        "/api/admin/tests/q1/draft?revision=4": () => {
          current = archivedPublished

          return Response.json({
            testId: "q1",
            deletedVersion: 2,
            releasedCandidates: 0,
          })
        },
      })
      visit("/quizzes/q1")
      expect(
        await screen.findByRole("link", { name: "Edit draft" }),
      ).toBeInTheDocument()
      await userEvent.click(
        screen.getByRole("button", { name: "More actions" }),
      )
      await userEvent.click(
        screen.getByRole("button", { name: /Delete draft/ }),
      )
      await userEvent.click(
        screen.getByRole("button", { name: "Delete draft" }),
      )

      expect(
        await screen.findByRole("button", { name: "Revise" }),
      ).toBeInTheDocument()
      expect(screen.queryByRole("link", { name: "Edit draft" })).toBeNull()
      await userEvent.click(
        screen.getByRole("button", { name: "More actions" }),
      )
      expect(
        screen.getByRole("button", { name: /Delete draft/ }),
      ).toBeDisabled()
    })
  })

  it("says the quiz is not there for an unknown id, without the generic error", async () => {
    answer({
      "/api/admin/tests/missing": problem(404, "test_not_found"),
      "/api/admin/questions?limit=20&testId=missing": problem(
        404,
        "test_not_found",
      ),
    })
    visit("/quizzes/missing")

    expect(await screen.findByText("That quiz isn't here")).toBeInTheDocument()
    expect(screen.queryByText(/Could not load/u)).not.toBeInTheDocument()
  })
})
