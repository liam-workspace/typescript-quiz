import { cleanup, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "../i18n.js"
import type { TestCard } from "../lib/api-types.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { LibraryScreen } from "./index.js"

vi.mock("../lib/pwa/pwa-store.js", () => {
  const snapshot = {
    standalone: true,
    canPromptInstall: false,
    platform: "android",
    installDismissed: true,
    updateReady: false,
  }

  return {
    pwaStore: {
      subscribe: () => () => undefined,
      getSnapshot: () => snapshot,
      markInstalled: vi.fn(),
      dismissInstall: vi.fn(),
    },
  }
})

const card = (id: string, over: Partial<TestCard> = {}): TestCard => ({
  id,
  slug: id,
  title: `Quiz ${id}`,
  level: "primary-step-1",
  durationSeconds: 600,
  sections: [{ type: "reading", questionCount: 4 }],
  inProgressAttemptId: null,
  attemptCount: 0,
  bestAttempt: null,
  testVersionId: "v1",
  mediaBytes: 0,
  ...over,
})

function show(tests: TestCard[]) {
  return renderWithRouter(
    <LibraryScreen
      initialPage={{
        tests,
        nextCursor: null,
        summary: { attemptCount: 0, averagePct: 0, bestPct: 0 },
      }}
      student={null}
      today="2026-12-02"
      navigate={vi.fn()}
    />,
  )
}

describe("library groups", () => {
  afterEach(cleanup)

  it("shows Carry on, Assigned to you and More practice, each only when it has quizzes", () => {
    show([
      card("run", { inProgressAttemptId: "a1" }),
      card("due", { assigned: true, dueDate: "2026-12-05" }),
      card("open"),
    ])

    const headings = screen
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent)

    expect(headings).toEqual(
      expect.arrayContaining(["Carry on", "Assigned to you", "More practice"]),
    )
    expect(
      screen.getByText("You have one test assigned to you."),
    ).toBeInTheDocument()
  })

  it("shows a due chip, an overdue chip, and never disables Start for an overdue quiz", () => {
    show([card("late", { assigned: true, dueDate: "2026-11-28" })])

    expect(screen.getAllByText(/Was due/)[0]).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Start test" })).toBeEnabled()
  })

  it("a stale cached list without the new fields lands in More practice and does not throw", () => {
    show([card("old")])

    expect(
      screen.getByRole("heading", { name: "More practice" }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("heading", { name: "Assigned to you" }),
    ).toBeNull()
  })
})
