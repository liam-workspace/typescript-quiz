# Phase 1b, Part 2 (file 2 of 3): Quizzes, Results, Learners

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Continuation of** `2026-12-02-phase-1b-part-2-admin-ui-kit-and-screens-a.md`. **Read file 1 first**: its Goal, Architecture, Global Constraints, Review Focus, "Deviations from part 1" and file structure apply here unchanged, and its Tasks 6-11 must be done before these. This file is Tasks 12-14; **file 3** (`...-screens-c.md`) holds Tasks 15-16 and the closing sections. Paths in "Files" lists are relative to `packages/admin/` unless they start with `packages/`. The test baseline when this file starts is 108 passing admin tests (file 1, Task 11).

**Navigation items.** Each screen task inserts its own item into `NAV_ITEMS` in `src/lib/nav.ts`, which ends up as Overview, Quizzes, Learners, Results (phone tabs) and Math (More sheet), in that order.

## Task Overview

12. Quizzes: list and read-only detail
13. Results: attempts, summaries, attempt detail
14. Learners: list and detail

---

### Task 12: Quizzes: list and read-only detail

The list shows each quiz's status chips; the detail shows the header, the sections and every question of the latest version. Draft questions keep the inline prompt and answer-key editor that already exists in the learner app (`AdminQuestionEditor`, moved unchanged: it is the one write the current API has); published versions render read-only through the same component. Plan 3 replaces it with the full editor.

**Files:**
- Create: `src/lib/quiz-status.ts`, `src/lib/quiz-status.test.ts`, `src/components/{QuizRow,QuizHeader,SectionList}.tsx`, `src/components/quiz-parts.test.tsx`, `src/test/visit.tsx`, `src/pages/_shell.quizzes.index.tsx`, `src/pages/quizzes.test.tsx`
- Create by `cp`: `src/components/AdminQuestionEditor.tsx`, `src/components/AdminQuestionEditor.test.tsx`, `src/pages/_shell.quizzes.$testId.tsx`
- Modify: `src/lib/nav.ts`, generated `src/route.gen.ts`

**Interfaces:**
- Consumes: Tasks 8-9 (`listAdminTests`, `getAdminTest`, `listAllAdminQuestions`, `patchDraftQuestion`, `orNotFound`, `usePagedList`, `PageHead`, `EmptyState`, `LoadMore`, `SearchField`, `SegmentedFilter`, `Chip`, `formatDay`, `plural`).
- Produces: routes `/quizzes` (search `status?: "draft" | "published"`, `search?: string`) and `/quizzes/$testId`; `quizChips(quiz): QuizChip[]` (`QuizChip { tone: ChipTone | undefined; label: string }`); `QuizRow({ quiz: AdminTestSummary })`; `QuizHeader({ quiz: AdminTestDetail; questionCount: number; note: string })`; `SectionList({ sections: AdminTestDetail["sections"] })`; `loadQuizzes(search)`, `QuizzesScreen`, `loadAdminQuizDetail(testId)`, `AdminQuizDetailScreen({ initialData })`; test helpers `visit(path)`, `answer(replies)`, `problem(status, type?)`, `page(items, nextCursor?)` in `src/test/visit.tsx`.

- [ ] **Step 1: Write the failing tests**

`src/lib/quiz-status.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import { quizChips } from "./quiz-status.js"

const labels = (status: "draft" | "published" | "archived", currentVersionId: string | null) =>
  quizChips({ status, currentVersionId }).map((chip) => chip.label)

describe("quizChips", () => {
  it("reads a never published draft", () => {
    expect(labels("draft", null)).toEqual(["Never published", "Draft"])
  })

  it("keeps the published pointer visible next to a newer draft", () => {
    expect(labels("draft", "v1")).toEqual(["Published", "Draft changes"])
  })

  it("reads a published quiz, whatever its pointer", () => {
    expect(labels("published", "v1")).toEqual(["Published"])
    expect(labels("published", null)).toEqual(["Published"])
  })

  it("reads an archived quiz", () => {
    expect(labels("archived", "v1")).toEqual(["Archived"])
  })
})
```

`src/components/quiz-parts.test.tsx`:

```tsx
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
    render(<QuizHeader quiz={detail} questionCount={3} note="Draft · edit here." />)

    expect(screen.getByRole("heading", { level: 1, name: "Practice Test 3" })).toHaveAttribute("data-title")
    expect(screen.getByText(/3 questions · 2 sections · 30 minutes · Updated/u)).toBeInTheDocument()
    expect(screen.getByText("Published")).toBeInTheDocument()
    expect(screen.getByText("Draft changes")).toBeInTheDocument()
    expect(screen.getByText("Showing the draft. Learners still see the published version.")).toBeInTheDocument()
    expect(screen.getByText("Warm-up before the exam.")).toBeInTheDocument()
  })

  it("leaves out a duration of zero and the newer-draft note for a never published draft", () => {
    render(<QuizHeader quiz={{ ...detail, currentVersionId: null, durationSeconds: 0, description: null }} questionCount={1} note="n" />)

    expect(screen.getByText(/^1 question · 2 sections · Updated/u)).toBeInTheDocument()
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
    renderWithRouter(<QuizRow quiz={{ id: "q-1", title: "Warm-up", status: "published", currentVersionId: "v1", updatedAt: "2026-10-01T00:00:00.000Z" }} />)

    expect(screen.getByRole("link", { name: /Warm-up/u })).toHaveAttribute("href", "/quizzes/q-1")
    expect(screen.getByText("Published")).toBeInTheDocument()
  })

  it("escapes an id that would break out of the address", () => {
    renderWithRouter(<QuizRow quiz={{ id: "a/b?c", title: "Odd", status: "draft", currentVersionId: null, updatedAt: "2026-10-01T00:00:00.000Z" }} />)

    expect(screen.getByRole("link", { name: /Odd/u }).getAttribute("href")).toBe("/quizzes/a%2Fb%3Fc")
  })
})
```

`src/test/visit.tsx` (the helper every route-level test of this and the next tasks uses: it builds the real route tree, so links, search params, loaders and the router defaults are all exercised):

```tsx
import { RouterProvider, createMemoryHistory, createRouter } from "@tanstack/react-router"
import { render } from "@testing-library/react"
import { vi } from "vitest"
import { RouteError, RoutePending } from "../pages/-route-states.js"
import { routeTree } from "../route.gen.js"

// A page in the real route tree, as the router builds it in the browser. The
// test file must replace the access guard first:
//   vi.mock("../lib/admin-access.js", () => ({
//     requireAdminAccess: vi.fn(() => Promise.resolve()),
//     resetAdminAccess: vi.fn(),
//   }))
export function visit(path: string) {
  vi.stubGlobal("scrollTo", vi.fn())

  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
    defaultHashScrollIntoView: false,
    defaultPendingComponent: RoutePending,
    defaultErrorComponent: RouteError,
  })

  return { router, ...render(<RouterProvider router={router} />) }
}

type Reply = unknown | Response | (() => Response | Promise<Response>)

// Stubs fetch with one reply per URL (path and query, as the app asks for
// it). An URL nobody listed fails the test instead of hanging it.
export function answer(replies: Record<string, Reply>) {
  const fetch = vi.fn((input: RequestInfo | URL, _init?: RequestInit) => {
    const url = String(input)
    const reply = replies[url]

    if (reply === undefined) {
      return Promise.reject(new Error(`Unexpected request: ${url}`))
    }

    const body = typeof reply === "function" ? (reply as () => Response | Promise<Response>)() : reply

    return Promise.resolve(body).then((value) => (value instanceof Response ? value : Response.json(value)))
  })

  vi.stubGlobal("fetch", fetch)

  return fetch
}

export function problem(status: number, type = "problem") {
  return () => Response.json({ type, title: type, status }, { status })
}

export const page = <T,>(items: T[], nextCursor: string | null = null) => ({ items, nextCursor })
```

`src/pages/quizzes.test.tsx`:

```tsx
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { answer, page, problem, visit } from "../test/visit.js"

vi.mock("../lib/admin-access.js", () => ({
  requireAdminAccess: vi.fn(() => Promise.resolve()),
  resetAdminAccess: vi.fn(),
}))

const quiz = (id: string, title: string, status: "draft" | "published" = "published") => ({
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
    answer({ "/api/admin/tests?limit=20": page([quiz("q1", "Warm-up"), quiz("q2", "Fractions", "draft")]) })
    visit("/quizzes")

    const link = await screen.findByRole("link", { name: /Warm-up/u })

    expect(link).toHaveAttribute("href", "/quizzes/q1")
    expect(screen.getByText("Never published")).toBeInTheDocument()
    expect(screen.getByRole("heading", { level: 1, name: "Quizzes" })).toBeInTheDocument()
  })

  it("asks the server for the filter and the search in the address", async () => {
    const fetch = answer({ "/api/admin/tests?limit=20&status=draft&search=area": page([quiz("q3", "Area", "draft")]) })

    visit("/quizzes?status=draft&search=area")

    expect(await screen.findByRole("link", { name: /Area/u })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Drafts" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByRole("searchbox", { name: "Search quizzes" })).toHaveValue("area")
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("ignores a filter value the server does not know instead of failing", async () => {
    answer({ "/api/admin/tests?limit=20": page([quiz("q1", "Warm-up")]) })
    visit("/quizzes?status=nonsense")

    expect(await screen.findByRole("link", { name: /Warm-up/u })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true")
  })

  it("changes the filter and the search by navigating", async () => {
    const user = userEvent.setup()
    const fetch = answer({
      "/api/admin/tests?limit=20": page([quiz("q1", "Warm-up")]),
      "/api/admin/tests?limit=20&status=published": page([quiz("q1", "Warm-up")]),
      "/api/admin/tests?limit=20&status=published&search=warm": page([quiz("q1", "Warm-up")]),
    })
    const { router } = visit("/quizzes")

    await screen.findByRole("link", { name: /Warm-up/u })
    await user.click(screen.getByRole("button", { name: "Published" }))
    await waitFor(() => { expect(router.state.location.search).toEqual({ status: "published" }) })
    await user.type(screen.getByRole("searchbox", { name: "Search quizzes" }), "warm{Enter}")
    await waitFor(() => { expect(router.state.location.search).toEqual({ status: "published", search: "warm" }) })
    await screen.findByRole("link", { name: /Warm-up/u })

    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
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

    expect(await screen.findByRole("link", { name: /Fractions/u })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Warm-up/u })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /Load more/u })).not.toBeInTheDocument()
  })

  it("tells an empty library from an empty search", async () => {
    answer({ "/api/admin/tests?limit=20": page([]), "/api/admin/tests?limit=20&search=zzz": page([]) })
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

        return calls === 1 ? problem(500)() : Response.json(page([quiz("q1", "Warm-up")]))
      },
    })
    visit("/quizzes")
    await user.click(await screen.findByRole("button", { name: "Try again" }))

    expect(await screen.findByRole("link", { name: /Warm-up/u })).toBeInTheDocument()
  })
})

describe("quiz detail", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("shows the quiz, its sections and its questions", async () => {
    answer({
      "/api/admin/tests/quiz-1": detail,
      "/api/admin/questions?limit=20&testId=quiz-1": page([{ id: "k1", prompt: "Which number is even?", choices: [{ id: "c1", label: "Two", isCorrect: true }, { id: "c2", label: "Three", isCorrect: false }] }]),
    })
    visit("/quizzes/quiz-1")

    expect(await screen.findByRole("heading", { level: 1, name: "Practice Test 3" })).toBeInTheDocument()
    expect(within(screen.getByRole("region", { name: "Sections" }) ?? document.body).getByText("Listening")).toBeInTheDocument()
    expect(screen.getByRole("textbox", { name: "Question prompt" })).toHaveValue("Which number is even?")
  })

  it("says the quiz is not there for an unknown id, without the generic error", async () => {
    answer({ "/api/admin/tests/missing": problem(404, "test_not_found"), "/api/admin/questions?limit=20&testId=missing": problem(404, "test_not_found") })
    visit("/quizzes/missing")

    expect(await screen.findByText("That quiz isn't here")).toBeInTheDocument()
    expect(screen.queryByText(/Could not load/u)).not.toBeInTheDocument()
  })
})
```

Copy the editor's test (its component and the detail page are copied in Step 3) and adapt it with the script below: the screen now comes from `_shell.quizzes.$testId.js`, and the last case, which tested the parent/child route hack the learner app needed, is dropped.

```bash
cp packages/app/src/components/AdminQuestionEditor.test.tsx packages/admin/src/components/
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @pp/admin exec vitest run src/lib/quiz-status.test.ts src/components/quiz-parts.test.tsx src/pages/quizzes.test.tsx`
Expected: FAIL: unresolved `./quiz-status.js`, `./QuizRow.js`, `./QuizHeader.js`; `/quizzes` is not in the route tree.

- [ ] **Step 3: Implement the status chips and the header parts**

`src/lib/quiz-status.ts`:

```ts
import type { ChipTone } from "../components/Chip.js"
import type { AdminTestSummary } from "./api-types.js"

export interface QuizChip {
  readonly tone: ChipTone | undefined
  readonly label: string
}

// `status` is that of the LATEST version, `currentVersionId` the version
// learners see. A published quiz with a newer draft has both.
export function quizChips(quiz: Pick<AdminTestSummary, "status" | "currentVersionId">): QuizChip[] {
  if (quiz.status === "archived") {
    return [{ tone: undefined, label: "Archived" }]
  }

  if (quiz.status === "published") {
    return [{ tone: "good", label: "Published" }]
  }

  return quiz.currentVersionId === null
    ? [
        { tone: "warn", label: "Never published" },
        { tone: "clay", label: "Draft" },
      ]
    : [
        { tone: "good", label: "Published" },
        { tone: "clay", label: "Draft changes" },
      ]
}
```

`src/components/SectionList.tsx`:

```tsx
import type { JSX } from "react"
import { plural } from "../lib/format.js"
import type { AdminTestDetail } from "../lib/api-types.js"
import { EmptyState } from "./EmptyState.js"
import { Icon } from "./Icon.js"

export function SectionList({ sections }: { readonly sections: AdminTestDetail["sections"] }): JSX.Element {
  return (
    <section className="stack" aria-labelledby="quiz-sections">
      <h2 className="h2" id="quiz-sections">
        Sections
      </h2>
      {sections.length === 0 ? (
        <EmptyState icon="list" title="No sections yet" text="The quiz has no sections." />
      ) : (
        <div className="list">
          {sections.map((section) => (
            <div key={section.id} className="item">
              <span className="ticon">
                <Icon name="list" />
              </span>
              <span className="name">
                <strong>{section.title}</strong>
                <br />
                <span className="meta">{plural(section.questionCount, "question")}</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
```

`src/components/QuizHeader.tsx`:

```tsx
import type { JSX } from "react"
import { formatDay, plural } from "../lib/format.js"
import { quizChips } from "../lib/quiz-status.js"
import type { AdminTestDetail } from "../lib/api-types.js"
import { Chip } from "./Chip.js"
import { PageHead } from "./PageHead.js"

export interface QuizHeaderProps {
  readonly quiz: AdminTestDetail
  readonly questionCount: number
  // One line about what the admin can do with this version.
  readonly note: string
}

function facts(quiz: AdminTestDetail, questionCount: number): string {
  const minutes = Math.round(quiz.durationSeconds / 60)
  const parts = [plural(questionCount, "question"), plural(quiz.sections.length, "section")]

  // A duration of 0 means "no time limit set"; saying "0 minutes" would be wrong.
  if (minutes > 0) {
    parts.push(`${String(minutes)} ${minutes === 1 ? "minute" : "minutes"}`)
  }

  return `${parts.join(" · ")} · Updated ${formatDay(quiz.updatedAt)}`
}

export function QuizHeader({ quiz, questionCount, note }: QuizHeaderProps): JSX.Element {
  const newerDraft = quiz.status === "draft" && quiz.currentVersionId !== null

  return (
    <div className="stack">
      <PageHead title={quiz.title} sub={facts(quiz, questionCount)} />
      <div className="chips">
        {quizChips(quiz).map((chip) => (
          <Chip key={chip.label} tone={chip.tone}>
            {chip.label}
          </Chip>
        ))}
      </div>
      {quiz.description ? <p>{quiz.description}</p> : null}
      {newerDraft ? <p className="meta">Showing the draft. Learners still see the published version.</p> : null}
      <p className="meta">{note}</p>
    </div>
  )
}
```

`src/components/QuizRow.tsx`:

```tsx
import { Link } from "@tanstack/react-router"
import type { JSX } from "react"
import { formatDay } from "../lib/format.js"
import { quizChips } from "../lib/quiz-status.js"
import type { AdminTestSummary } from "../lib/api-types.js"
import { Chip } from "./Chip.js"
import { Icon } from "./Icon.js"

export function QuizRow({ quiz }: { readonly quiz: AdminTestSummary }): JSX.Element {
  return (
    <Link to="/quizzes/$testId" params={{ testId: quiz.id }} className="item table">
      <span className="ticon">
        <Icon name="book" />
      </span>
      <span className="name">
        <strong>{quiz.title}</strong>
      </span>
      <span className="cols">
        <span className="chips">
          {quizChips(quiz).map((chip) => (
            <Chip key={chip.label} tone={chip.tone}>
              {chip.label}
            </Chip>
          ))}
        </span>
        <span className="meta">Updated {formatDay(quiz.updatedAt)}</span>
      </span>
      <span className="end">
        <Icon name="chev" />
      </span>
    </Link>
  )
}
```

- [ ] **Step 4: Move the detail page and its editor**

```bash
A=packages/app/src; B=packages/admin/src
cp $A/components/AdminQuestionEditor.tsx $B/components/
cp "$A/pages/admin.quizzes.\$testId.tsx" "$B/pages/_shell.quizzes.\$testId.tsx"
```

Save the script below outside the repo (for example `/tmp/edit-quiz-detail.mjs`) and run it from the repo root: `node /tmp/edit-quiz-detail.mjs`. It throws, naming the text, if any expected text is missing. It (1) removes the `Outlet`/`useMatches` imports and the `QuizzesRoute.update(...)` block at the bottom, which patched the learner app's catalogue to host this page; (2) loads questions with the bounded `listAllAdminQuestions` (first request still `/api/admin/questions?limit=20&testId=...`, so the editor's tests keep their fixtures) and records `truncated`; (3) replaces the old back link, `h2` and description by `QuizHeader` and `SectionList`; (4) turns a 404 into a "That quiz isn't here" state and drops the page's own pending and error components, which the router defaults replace; (5) adapts the editor's test.

```js
import { readFileSync, writeFileSync } from "node:fs"

const page = "packages/admin/src/pages/_shell.quizzes.$testId.tsx"
const test = "packages/admin/src/components/AdminQuestionEditor.test.tsx"
let text = ""

function open(file) {
  text = readFileSync(file, "utf8")
}

function replace(from, to) {
  if (!text.includes(from)) {
    throw new Error(`Not found: ${from.slice(0, 70)}`)
  }

  text = text.replace(from, () => to)
}

// Everything from `start` up to (not including) `end` becomes `to`.
function between(start, end, to) {
  const a = text.indexOf(start)
  const b = text.indexOf(end, a)

  if (a === -1 || b === -1) {
    throw new Error(`Cannot find ${start.slice(0, 60)}`)
  }

  text = text.slice(0, a) + to + text.slice(b)
}

// Everything from `start` to the end of the file becomes `to`.
function fromHere(start, to) {
  const a = text.indexOf(start)

  if (a === -1) {
    throw new Error(`Cannot find ${start.slice(0, 60)}`)
  }

  text = text.slice(0, a) + to
}

open(page)
replace(
  'import { Outlet, createFileRoute, useMatches } from "@tanstack/react-router"',
  'import { createFileRoute } from "@tanstack/react-router"',
)
replace(
  `import { AdminQuestionEditor } from "../components/AdminQuestionEditor.js"
import {
  getAdminTest,
  listAdminQuestions,
  patchDraftQuestion,
} from "../lib/admin-api.js"
import type { AdminQuestion, AdminTestDetail } from "../lib/api-types.js"
import { Route as QuizzesRoute } from "./admin.quizzes.js"
`,
  `import { AdminQuestionEditor } from "../components/AdminQuestionEditor.js"
import { EmptyState } from "../components/EmptyState.js"
import { QuizHeader } from "../components/QuizHeader.js"
import { SectionList } from "../components/SectionList.js"
import {
  getAdminTest,
  listAllAdminQuestions,
  patchDraftQuestion,
} from "../lib/admin-api.js"
import type { AdminQuestion, AdminTestDetail } from "../lib/api-types.js"
import { orNotFound } from "../lib/load.js"
`,
)
// The loader reads every page of questions, but no more than QUESTION_PAGES.
between(
  "interface AdminQuizDetailData",
  "function hasQuestionChanges",
  `interface AdminQuizDetailData {
  readonly quiz: AdminTestDetail
  readonly questions: AdminQuestion[]
  readonly nextCursor: null
  // The quiz has more questions than one screen reads (QUESTION_PAGES).
  readonly truncated?: boolean
}

const QUESTION_PAGES = 50

export async function loadAdminQuizDetail(
  testId: string,
): Promise<AdminQuizDetailData> {
  const [quiz, questions] = await Promise.all([
    getAdminTest(testId),
    listAllAdminQuestions(testId, QUESTION_PAGES),
  ])

  return {
    quiz,
    questions: questions.items,
    nextCursor: null,
    truncated: !questions.complete,
  }
}

`,
)
// The page header, the section list and the empty state come from the kit.
between(
  '  return (\n    <section aria-labelledby="admin-quiz-title">',
  "      {saved ? (",
  `  return (
    <div className="wrap stack lg">
      <QuizHeader
        quiz={data.quiz}
        questionCount={data.questions.length}
        note={description}
      />
      <SectionList sections={data.quiz.sections} />
      {data.truncated ? (
        <p role="status" className="notice">
          Showing the first {data.questions.length} questions of this quiz.
        </p>
      ) : null}
`,
)
replace(
  `      {data.questions.length === 0 ? (
        <p className="device-card mt-6">
          {t("admin.editor.empty", {
            defaultValue: "This quiz has no questions yet.",
          })}
        </p>
      ) : null}`,
  `      {data.questions.length === 0 ? (
        <EmptyState
          icon="list"
          title="No questions yet"
          text="This quiz has no questions."
        />
      ) : null}`,
)
replace("    </section>\n  )\n}\n\nfunction AdminQuizPending", "    </div>\n  )\n}\n\nfunction AdminQuizPending")
// Loading and error states are the router defaults now; a 404 is an answer.
fromHere(
  "function AdminQuizPending",
  `function QuizNotFound() {
  return (
    <div className="wrap stack lg">
      <EmptyState
        icon="search"
        title="That quiz isn't here"
        text="It may have been deleted."
        action={
          <a className="btn" href="/quizzes">
            All quizzes
          </a>
        }
      />
    </div>
  )
}

export const Route = createFileRoute("/_shell/quizzes/$testId")({
  loader: ({ params }) => orNotFound(loadAdminQuizDetail(params.testId)),
  component: function QuizDetailRoute() {
    const data = Route.useLoaderData()

    return data ? (
      <AdminQuizDetailScreen key={data.quiz.id} initialData={data} />
    ) : (
      <QuizNotFound />
    )
  },
})
`,
)
writeFileSync(page, text)

// The editor's test: import the screen from its new place, and drop the last
// case, which tested the parent/child route hack this file no longer has.
open(test)
between(
  "import {\n  Outlet,",
  'import { afterEach, describe, expect, it, vi } from "vitest"',
  "",
)
between(
  "import {\n  Route as QuizzesRoute,",
  "const question: AdminQuestion",
  `import {
  AdminQuizDetailScreen,
  loadAdminQuizDetail,
} from "../pages/_shell.quizzes.$testId.js"

`,
)
fromHere('  it("renders the nested detail route instead of the parent catalogue"', "})\n")
text = text.replace(/\n+\}\n$/u, "\n})\n")
writeFileSync(test, text)
```

- [ ] **Step 5: Implement the list page and the nav item**

`src/pages/_shell.quizzes.index.tsx`:

```tsx
import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { EmptyState } from "../components/EmptyState.js"
import { LoadMore } from "../components/LoadMore.js"
import { PageHead } from "../components/PageHead.js"
import { QuizRow } from "../components/QuizRow.js"
import { SearchField } from "../components/SearchField.js"
import { SegmentedFilter } from "../components/SegmentedFilter.js"
import { listAdminTests } from "../lib/admin-api.js"
import type { AdminTestPage } from "../lib/api-types.js"
import { usePagedList } from "../lib/use-paged-list.js"

const PAGE = 20
const searchSchema = z.object({
  status: z.enum(["draft", "published"]).optional().catch(undefined),
  search: z.string().trim().min(1).max(200).optional().catch(undefined),
})

export type QuizzesSearch = z.output<typeof searchSchema>
export type QuizStatusFilter = "all" | "draft" | "published"

export function loadQuizzes({ status, search }: QuizzesSearch): Promise<AdminTestPage> {
  return listAdminTests({ limit: PAGE, status, search })
}

export interface QuizzesScreenProps {
  readonly initial: AdminTestPage
  readonly status: QuizStatusFilter
  readonly search: string
  readonly onStatus: (status: QuizStatusFilter) => void
  readonly onSearch: (search: string) => void
  readonly readPage: (cursor: string) => Promise<AdminTestPage>
}

export function QuizzesScreen({ initial, status, search, onStatus, onSearch, readPage }: QuizzesScreenProps) {
  const list = usePagedList(initial, readPage)
  const filtered = status !== "all" || search !== ""

  return (
    <div className="wrap stack lg">
      <PageHead title="Quizzes" sub="Published versions never change. Edit them through a draft." />
      <div className="filters">
        <SearchField key={search} id="quiz-search" label="Search quizzes" value={search} onSearch={onSearch} />
        <SegmentedFilter
          label="Filter quizzes"
          value={status}
          onChange={onStatus}
          options={[
            { value: "all", label: "All" },
            { value: "draft", label: "Drafts" },
            { value: "published", label: "Published" },
          ]}
        />
      </div>
      {list.items.length === 0 ? (
        filtered ? (
          <EmptyState icon="search" title="No quizzes match" text="Change the filter or search for another title." />
        ) : (
          <EmptyState icon="book" title="No quizzes yet" text="Create one, import a file, or ask Claude to write the first draft." />
        )
      ) : (
        <div className="list">
          <div className="item table listhead" aria-hidden="true">
            <span className="ticon" />
            <span>Quiz</span>
            <span className="cols">
              <span>Status</span>
              <span>Updated</span>
            </span>
          </div>
          {list.items.map((quiz) => (
            <QuizRow key={quiz.id} quiz={quiz} />
          ))}
        </div>
      )}
      <LoadMore noun="quizzes" hasMore={list.hasMore} loading={list.loading} failed={list.failed} onLoadMore={list.loadMore} />
    </div>
  )
}

export const Route = createFileRoute("/_shell/quizzes/")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadQuizzes(deps),
  component: function QuizzesRoute() {
    const initial = Route.useLoaderData()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()

    return (
      <QuizzesScreen
        key={JSON.stringify(search)}
        initial={initial}
        status={search.status ?? "all"}
        search={search.search ?? ""}
        onStatus={(status) => {
          void navigate({ search: (previous) => ({ ...previous, status: status === "all" ? undefined : status }) })
        }}
        onSearch={(text) => {
          void navigate({ search: (previous) => ({ ...previous, search: text === "" ? undefined : text }) })
        }}
        readPage={(cursor) => listAdminTests({ limit: PAGE, status: search.status, search: search.search, cursor })}
      />
    )
  },
})
```

In `src/lib/nav.ts` add after the Overview item:

```ts
  { to: "/quizzes", label: "Quizzes", icon: "book", phone: true },
```

Run: `pnpm --filter @pp/admin exec vite build`
Expected: `src/route.gen.ts` gains `/_shell/quizzes/` and `/_shell/quizzes/$testId`; `git diff` shows only route-tree changes plus the files above.

- [ ] **Step 6: Run the tests and the gate**

Run: `pnpm --filter @pp/admin typecheck && pnpm --filter @pp/admin exec vitest run src/lib/quiz-status.test.ts src/components src/pages/quizzes.test.tsx`
Expected: no type errors; PASS (adds 4 + 7 + 5 + 9 tests). `pnpm --filter @pp/admin test`: 133 tests. Format and run the package gate.

- [ ] **Step 7: Commit**

```bash
git add packages/admin
git commit -m "feat(admin): quizzes list and read-only quiz detail with the draft question editor"
```

---

### Task 13: Results: attempts, summaries, attempt detail

**Files:**
- Create: `src/components/{AttemptRow,ResultsTabs,QuizSelect}.tsx`, `src/pages/_shell.results.index.tsx`, `src/pages/_shell.results.summary.tsx`, `src/pages/_shell.results.attempts.$attemptId.tsx`, `src/pages/results.test.tsx`
- Modify: `src/lib/nav.ts`, `src/components/shell.test.tsx`, generated `src/route.gen.ts`

**Interfaces:**
- Consumes: Task 8 (`listAdminResults`, `getAdminResultRollups`, `getAdminAttempt`, `loadLearnerDirectory`, `settle`, `orNotFound`, `percent`, `shortId`), Task 9 kit, Task 12 `visit` helpers.
- Produces: routes `/results` (search `testId?`, `learnerId?`, both validated as GUIDs), `/results/summary` (search `by?: "tests" | "versions" | "sections" | "questions"`, `testId?`), `/results/attempts/$attemptId`; `AttemptRow({ attempt: AdminResultSummary; learnerName?: string })` (a link to the attempt: without `learnerName` the quiz is the first line, for one learner's page); `ResultsTabs({ active: "attempts" | "summaries"; testId?: string })`; `QuizSelect({ options: {id; title}[]; value: string | undefined; onChange(testId | undefined) })`; `verdictOf(answer): { tone: ChipTone | undefined; label: string }`; `AttemptScreen({ attempt: AdminAttemptDetail; actions?: ReactNode })`; `loadResults`, `ResultsScreen`, `loadSummary`, `SummaryScreen`.

Attempt detail lists, per question, what the API gives: the selected choice ids and the points. The question text and choice labels are not in the attempt response; plan 4 adds them (see "Deferred"). The page says "Read only. Opening this attempt is recorded in the audit log." because the server writes an `attempt_detail_viewed` audit row.

- [ ] **Step 1: Write the failing tests**

`src/pages/results.test.tsx`:

```tsx
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { answer, page, problem, visit } from "../test/visit.js"
import { AttemptScreen, verdictOf } from "./_shell.results.attempts.$attemptId.js"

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
const learners = page([{ id: MIA, displayName: "Mia Tran", email: "mia@example.test", attemptCount: 1, lastAttemptAt: null }])
const quizzes = page([{ id: QUIZ, title: "Fractions", status: "published", currentVersionId: "v1", updatedAt: "2026-11-01T00:00:00.000Z" }])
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
    await user.selectOptions(screen.getByRole("combobox", { name: "Quiz" }), QUIZ)
    await waitFor(() => { expect(router.state.location.search).toEqual({ testId: QUIZ }) })

    expect(await screen.findByText("No results match")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Clear filters" }))
    expect(await screen.findByRole("link", { name: /Mia Tran/u })).toBeInTheDocument()
    expect(fetch.mock.calls.filter(([url]) => String(url).startsWith("/api/admin/results?")).length).toBe(3)
  })

  it("shows the learner filter from the address as a named chip", async () => {
    answer({ ...base, [`/api/admin/results?limit=20&learnerId=${MIA}`]: page([result()]) })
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

    expect(await screen.findByRole("link", { name: /Learner 11111111/u })).toBeInTheDocument()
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
    expect(screen.getByRole("option", { name: "Selected quiz" })).toBeInTheDocument()
  })

  it("loads more results", async () => {
    const user = userEvent.setup()

    answer({
      ...base,
      "/api/admin/results?limit=20": page([result()], "c1"),
      "/api/admin/results?limit=20&cursor=c1": page([result({ attemptId: "44444444-dddd-4000-8000-000000000004", testTitle: "Shapes" })]),
    })
    visit("/results")
    await screen.findByRole("link", { name: /Fractions/u })
    await user.click(screen.getByRole("button", { name: "Load more results" }))

    expect(await screen.findByRole("link", { name: /Shapes/u })).toBeInTheDocument()
  })
})

describe("results summaries", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const rollup = (label: string, score: number, maxScore: number) => ({ id: label, label, attemptCount: 2, score, maxScore, answeredCount: 8, correctCount: 6 })
  const rollups = { tests: [rollup("Fractions", 3, 4)], versions: [], sections: [rollup("Math", 1, 4)], questions: [] }

  it("shows the quiz rollups first and switches the grouping", async () => {
    const user = userEvent.setup()

    answer({ ...base, "/api/admin/results/rollups?limit=20": rollups })
    visit("/results/summary")

    const bar = await screen.findByRole("img", { name: "75 percent of points earned" })

    expect(bar).toBeInTheDocument()
    expect(screen.getByText("6 of 8 answers correct")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Section" }))
    expect(await screen.findByRole("img", { name: "25 percent of points earned" })).toHaveClass("bar", "clay")
    expect(screen.getByText("Math", { selector: "strong" })).toBeInTheDocument()
  })

  it("scopes the rollups to a quiz and says when a grouping is empty", async () => {
    answer({ ...base, [`/api/admin/results/rollups?limit=20&testId=${QUIZ}`]: rollups })
    visit(`/results/summary?by=versions&testId=${QUIZ}`)

    expect(await screen.findByText("No summaries yet")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Version" })).toHaveAttribute("aria-pressed", "true")
  })

  it("shows 0 percent, not NaN, for a row with nothing to score", async () => {
    answer({ ...base, "/api/admin/results/rollups?limit=20": { ...rollups, tests: [rollup("Empty quiz", 0, 0)] } })
    visit("/results/summary")

    expect(await screen.findByRole("img", { name: "0 percent of points earned" })).toBeInTheDocument()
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
      { questionId: "k1", response: { selectedChoiceIds: ["aaaaaaaa-1111-4000-8000-000000000001"] }, score: 1, maxScore: 1 },
      { questionId: "k2", response: { selectedChoiceIds: ["bbbbbbbb-1111-4000-8000-000000000002"] }, score: 0, maxScore: 1 },
      { questionId: "k3", response: { selectedChoiceIds: [] }, score: 0, maxScore: 1 },
      { questionId: "k4", response: { selectedChoiceIds: ["cccccccc-1111-4000-8000-000000000003", "dddddddd-1111-4000-8000-000000000004"] }, score: 1, maxScore: 2 },
      { questionId: "k5", response: "something new", score: 0, maxScore: 1 },
    ],
  }

  it("shows the audit notice and one verdict per question", async () => {
    answer({ [`/api/admin/results/attempts/${ATTEMPT}`]: detail })
    visit(`/results/attempts/${ATTEMPT}`)

    expect(await screen.findByRole("heading", { level: 1, name: "Mia Tran · 75%" })).toBeInTheDocument()
    expect(screen.getByText("Read only. Opening this attempt is recorded in the audit log.")).toBeInTheDocument()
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
    answer({ [`/api/admin/results/attempts/${ATTEMPT}`]: problem(404, "attempt_not_found") })
    visit(`/results/attempts/${ATTEMPT}`)

    expect(await screen.findByText("That attempt isn't here")).toBeInTheDocument()
  })

  it("reads a verdict from the points alone", () => {
    expect(verdictOf({ questionId: "q", response: { selectedChoiceIds: ["x"] }, score: 2, maxScore: 2 }).label).toBe("Correct · 2 pts")
    expect(verdictOf({ questionId: "q", response: { selectedChoiceIds: ["x"] }, score: 0, maxScore: 1 }).label).toBe("Wrong · 0 pt")
    expect(verdictOf({ questionId: "q", response: null, score: 0, maxScore: 0 }).label).toBe("0 pt")
  })

  it("renders without a router", () => {
    render(<AttemptScreen attempt={{ ...detail, answers: [] }} />)

    expect(screen.getByText("No answers recorded")).toBeInTheDocument()
  })
})
```

In `src/components/shell.test.tsx`, in the `topBarFor` table add two rows after the `"/results/attempts/a1"` row:

```tsx
    ["/results/summary", "Results", null],
    ["/quizzes", "Quizzes", null],
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @pp/admin exec vitest run src/pages/results.test.tsx src/components/shell.test.tsx`
Expected: FAIL: the results routes do not exist; `topBarFor("/results/summary")` returns back `"/results"`.

- [ ] **Step 3: Implement**

`src/components/AttemptRow.tsx`:

```tsx
import { Link } from "@tanstack/react-router"
import type { JSX } from "react"
import type { AdminResultSummary } from "../lib/api-types.js"
import { formatDay, percent } from "../lib/format.js"

export interface AttemptRowProps {
  readonly attempt: AdminResultSummary
  // Set on screens that list many learners. Left out on one learner's page,
  // where the quiz is the more useful first line.
  readonly learnerName?: string
}

export function AttemptRow({ attempt, learnerName }: AttemptRowProps): JSX.Element {
  const day = formatDay(attempt.completedAt)
  const points = `${String(attempt.score)} of ${String(attempt.maxScore)} points`

  return (
    <Link to="/results/attempts/$attemptId" params={{ attemptId: attempt.attemptId }} className="item noicon">
      <span className="name">
        <strong>{learnerName ?? attempt.testTitle}</strong>
        <br />
        <span className="meta">{learnerName === undefined ? `${day} · ${points}` : `${attempt.testTitle} · ${day}`}</span>
      </span>
      <strong className="num score" aria-label={`${points}: ${String(percent(attempt.score, attempt.maxScore))} percent`}>
        {percent(attempt.score, attempt.maxScore)}%
      </strong>
    </Link>
  )
}
```

`src/components/ResultsTabs.tsx`:

```tsx
import { Link } from "@tanstack/react-router"
import type { JSX } from "react"

export interface ResultsTabsProps {
  readonly active: "attempts" | "summaries"
  // Kept when moving between the two views.
  readonly testId?: string
}

export function ResultsTabs({ active, testId }: ResultsTabsProps): JSX.Element {
  return (
    <nav className="seg" aria-label="Result views">
      <Link to="/results" search={{ testId }} aria-current={active === "attempts" ? "page" : undefined}>
        Attempts
      </Link>
      <Link to="/results/summary" search={{ testId }} aria-current={active === "summaries" ? "page" : undefined}>
        Summaries
      </Link>
    </nav>
  )
}
```

`src/components/QuizSelect.tsx`:

```tsx
import type { JSX } from "react"

export interface QuizOption {
  readonly id: string
  readonly title: string
}

export interface QuizSelectProps {
  readonly options: readonly QuizOption[]
  // The quiz now in force, which may be missing from `options` (more than one
  // page of quizzes, or the list failed to load).
  readonly value: string | undefined
  readonly onChange: (testId: string | undefined) => void
}

export function QuizSelect({ options, value, onChange }: QuizSelectProps): JSX.Element {
  const known = value === undefined || options.some((option) => option.id === value)

  return (
    <>
      <label className="sr" htmlFor="result-quiz">
        Quiz
      </label>
      <select
        className="input"
        id="result-quiz"
        value={value ?? ""}
        onChange={(event) => {
          onChange(event.target.value === "" ? undefined : event.target.value)
        }}
      >
        <option value="">All quizzes</option>
        {known ? null : <option value={value}>Selected quiz</option>}
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.title}
          </option>
        ))}
      </select>
    </>
  )
}
```

`src/pages/_shell.results.attempts.$attemptId.tsx` (`staleTime: 0, gcTime: 0` so an audited, private detail is never served from the router's cache):

```tsx
import { Link, createFileRoute } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { z } from "zod"
import { Chip, type ChipTone } from "../components/Chip.js"
import { EmptyState } from "../components/EmptyState.js"
import { Icon } from "../components/Icon.js"
import { PageHead } from "../components/PageHead.js"
import { getAdminAttempt } from "../lib/admin-api.js"
import type { AdminAttemptDetail } from "../lib/api-types.js"
import { formatDay, percent, plural, shortId } from "../lib/format.js"
import { orNotFound } from "../lib/load.js"

const selectedChoices = z.object({ selectedChoiceIds: z.array(z.string()) })

type Answer = AdminAttemptDetail["answers"][number]

interface Verdict {
  readonly tone: ChipTone | undefined
  readonly label: string
}

// What the answer was, from the points it earned. The server scores each
// question; this only reads the result.
export function verdictOf(answer: Answer): Verdict {
  const chosen = selectedChoices.safeParse(answer.response)

  if (chosen.success && chosen.data.selectedChoiceIds.length === 0) {
    return { tone: undefined, label: "Left blank" }
  }

  if (answer.maxScore > 0 && answer.score >= answer.maxScore) {
    return { tone: "good", label: `Correct · ${plural(answer.score, "pt")}` }
  }

  if (answer.score > 0) {
    return { tone: "warn", label: `Partly · ${String(answer.score)} of ${plural(answer.maxScore, "pt")}` }
  }

  // A response in a shape this screen does not know says nothing about why it
  // earned nothing, so do not call it wrong.
  return chosen.success ? { tone: "bad", label: "Wrong · 0 pt" } : { tone: undefined, label: "0 pt" }
}

function chosenText(response: unknown): string {
  const chosen = selectedChoices.safeParse(response)

  if (!chosen.success) {
    return "Response unavailable"
  }

  return chosen.data.selectedChoiceIds.length === 0 ? "No option chosen" : `Chose ${chosen.data.selectedChoiceIds.map(shortId).join(", ")}`
}

export interface AttemptScreenProps {
  readonly attempt: AdminAttemptDetail
  // Buttons for the page: the route adds the link to the learner.
  readonly actions?: ReactNode
}

export function AttemptScreen({ attempt, actions }: AttemptScreenProps) {
  return (
    <div className="wrap narrow stack lg">
      <PageHead
        title={`${attempt.learnerName} · ${String(percent(attempt.score, attempt.maxScore))}%`}
        sub={`${attempt.testTitle} · ${formatDay(attempt.completedAt)}`}
        actions={actions}
      />
      <p className="notice info">
        <Icon name="shield" />
        <span>Read only. Opening this attempt is recorded in the audit log.</span>
      </p>
      {attempt.answers.length === 0 ? (
        <EmptyState icon="list" title="No answers recorded" text="This attempt has no questions." />
      ) : (
        <div className="list">
          {attempt.answers.map((answer, index) => {
            const verdict = verdictOf(answer)

            return (
              <div key={answer.questionId} className="item noicon">
                <span className="name">
                  <strong>Question {index + 1}</strong>
                  <br />
                  <span className="meta">{chosenText(answer.response)}</span>
                </span>
                <Chip tone={verdict.tone}>{verdict.label}</Chip>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function AttemptNotFound() {
  return (
    <div className="wrap stack lg">
      <EmptyState icon="search" title="That attempt isn't here" text="It may not be finished yet, or it was deleted." action={<a className="btn" href="/results">All results</a>} />
    </div>
  )
}

export const Route = createFileRoute("/_shell/results/attempts/$attemptId")({
  loader: ({ params }) => orNotFound(getAdminAttempt(params.attemptId)),
  // The detail is audited and holds answers: never reuse a cached copy.
  staleTime: 0,
  gcTime: 0,
  component: function AttemptRoute() {
    const attempt = Route.useLoaderData()

    return attempt ? (
      <AttemptScreen
        attempt={attempt}
        actions={
          <Link className="btn sec" to="/learners/$learnerId" params={{ learnerId: attempt.learnerId }}>
            Learner
          </Link>
        }
      />
    ) : (
      <AttemptNotFound />
    )
  },
})
```

`src/pages/_shell.results.index.tsx`:

```tsx
import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { AttemptRow } from "../components/AttemptRow.js"
import { Chip } from "../components/Chip.js"
import { EmptyState } from "../components/EmptyState.js"
import { LoadMore } from "../components/LoadMore.js"
import { PageHead } from "../components/PageHead.js"
import { QuizSelect } from "../components/QuizSelect.js"
import { ResultsTabs } from "../components/ResultsTabs.js"
import { listAdminResults, listAdminTests } from "../lib/admin-api.js"
import type { AdminResultPage, AdminTestPage } from "../lib/api-types.js"
import { loadLearnerDirectory, type LearnerDirectory } from "../lib/learner-directory.js"
import { settle, type Loaded } from "../lib/load.js"
import { usePagedList } from "../lib/use-paged-list.js"

const PAGE = 20
const QUIZ_CHOICES = 100
const id = z.guid().optional().catch(undefined)
const searchSchema = z.object({ testId: id, learnerId: id })

export type ResultsSearch = z.output<typeof searchSchema>

export interface ResultsData {
  readonly page: AdminResultPage
  readonly names: LearnerDirectory
  readonly quizzes: Loaded<AdminTestPage>
}

export async function loadResults({ testId, learnerId }: ResultsSearch): Promise<ResultsData> {
  const [page, names, quizzes] = await Promise.all([
    listAdminResults({ limit: PAGE, testId, learnerId }),
    loadLearnerDirectory(),
    settle(listAdminTests({ limit: QUIZ_CHOICES })),
  ])

  return { page, names, quizzes }
}

export interface ResultsScreenProps {
  readonly data: ResultsData
  readonly testId: string | undefined
  readonly learnerId: string | undefined
  readonly onQuiz: (testId: string | undefined) => void
  readonly onClear: () => void
  readonly readPage: (cursor: string) => Promise<AdminResultPage>
}

export function ResultsScreen({ data, testId, learnerId, onQuiz, onClear, readPage }: ResultsScreenProps) {
  const list = usePagedList(data.page, readPage)
  const filtered = testId !== undefined || learnerId !== undefined

  return (
    <div className="wrap stack lg">
      <PageHead title="Results" sub="Finished attempts only." />
      <ResultsTabs active="attempts" testId={testId} />
      <div className="filters">
        <QuizSelect options={data.quizzes.ok ? data.quizzes.value.items : []} value={testId} onChange={onQuiz} />
        {learnerId === undefined ? null : <Chip tone="teal">Learner: {data.names.nameOf(learnerId)}</Chip>}
        {filtered ? (
          <button type="button" className="btn ghost" onClick={onClear}>
            Clear filters
          </button>
        ) : null}
      </div>
      {list.items.length === 0 ? (
        <EmptyState icon="chart" title={filtered ? "No results match" : "No results yet"} text="Finished attempts appear here." />
      ) : (
        <div className="list">
          {list.items.map((attempt) => (
            <AttemptRow key={attempt.attemptId} attempt={attempt} learnerName={data.names.nameOf(attempt.learnerId)} />
          ))}
        </div>
      )}
      <LoadMore noun="results" hasMore={list.hasMore} loading={list.loading} failed={list.failed} onLoadMore={list.loadMore} />
    </div>
  )
}

export const Route = createFileRoute("/_shell/results/")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadResults(deps),
  component: function ResultsRoute() {
    const data = Route.useLoaderData()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()

    return (
      <ResultsScreen
        key={JSON.stringify(search)}
        data={data}
        testId={search.testId}
        learnerId={search.learnerId}
        onQuiz={(testId) => {
          void navigate({ search: (previous) => ({ ...previous, testId }) })
        }}
        onClear={() => {
          void navigate({ search: {} })
        }}
        readPage={(cursor) => listAdminResults({ limit: PAGE, testId: search.testId, learnerId: search.learnerId, cursor })}
      />
    )
  },
})
```

`src/pages/_shell.results.summary.tsx`:

```tsx
import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { EmptyState } from "../components/EmptyState.js"
import { PageHead } from "../components/PageHead.js"
import { QuizSelect } from "../components/QuizSelect.js"
import { ResultsTabs } from "../components/ResultsTabs.js"
import { SegmentedFilter } from "../components/SegmentedFilter.js"
import { getAdminResultRollups, listAdminTests } from "../lib/admin-api.js"
import type { AdminResultRollups, AdminTestPage } from "../lib/api-types.js"
import { percent, plural } from "../lib/format.js"
import { settle, type Loaded } from "../lib/load.js"

const LIMIT = 20
const QUIZ_CHOICES = 100
const dimensions = ["tests", "versions", "sections", "questions"] as const
const searchSchema = z.object({
  by: z.enum(dimensions).optional().catch(undefined),
  testId: z.guid().optional().catch(undefined),
})

export type Dimension = (typeof dimensions)[number]
export type SummarySearch = z.output<typeof searchSchema>

export interface SummaryData {
  readonly rollups: AdminResultRollups
  readonly quizzes: Loaded<AdminTestPage>
}

export async function loadSummary({ testId }: SummarySearch): Promise<SummaryData> {
  const [rollups, quizzes] = await Promise.all([
    getAdminResultRollups({ limit: LIMIT, testId }),
    settle(listAdminTests({ limit: QUIZ_CHOICES })),
  ])

  return { rollups, quizzes }
}

export interface SummaryScreenProps {
  readonly data: SummaryData
  readonly by: Dimension
  readonly testId: string | undefined
  readonly onBy: (by: Dimension) => void
  readonly onQuiz: (testId: string | undefined) => void
}

export function SummaryScreen({ data, by, testId, onBy, onQuiz }: SummaryScreenProps) {
  const rows = data.rollups[by]

  return (
    <div className="wrap stack lg">
      <PageHead title="Results" sub="Finished attempts only." />
      <ResultsTabs active="summaries" testId={testId} />
      <div className="filters">
        <QuizSelect options={data.quizzes.ok ? data.quizzes.value.items : []} value={testId} onChange={onQuiz} />
        <SegmentedFilter
          label="Group by"
          value={by}
          onChange={onBy}
          options={[
            { value: "tests", label: "Quiz" },
            { value: "versions", label: "Version" },
            { value: "sections", label: "Section" },
            { value: "questions", label: "Question" },
          ]}
        />
      </div>
      {rows.length === 0 ? (
        <EmptyState icon="chart" title="No summaries yet" text="Finished attempts appear here." />
      ) : (
        <div className="card stack lg">
          {rows.map((row) => {
            const share = percent(row.score, row.maxScore)

            return (
              <div key={row.id} className="stack" style={{ gap: 6 }}>
                <div className="row">
                  <strong className="grow break">{row.label}</strong>
                  <span className="meta num">{plural(row.attemptCount, "attempt")}</span>
                  <strong className="num">{share}%</strong>
                </div>
                <div className={share < 50 ? "bar clay" : "bar"} role="img" aria-label={`${String(share)} percent of points earned`}>
                  <i style={{ width: `${String(share)}%` }} />
                </div>
                <span className="meta">
                  {row.correctCount} of {plural(row.answeredCount, "answer")} correct
                </span>
              </div>
            )
          })}
          {rows.length >= LIMIT ? <p className="hint">Showing the {LIMIT} with the most attempts.</p> : null}
        </div>
      )}
    </div>
  )
}

export const Route = createFileRoute("/_shell/results/summary")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => ({ testId: search.testId }),
  loader: ({ deps }) => loadSummary(deps),
  component: function SummaryRoute() {
    const data = Route.useLoaderData()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()

    return (
      <SummaryScreen
        data={data}
        by={search.by ?? "tests"}
        testId={search.testId}
        onBy={(by) => {
          void navigate({ search: (previous) => ({ ...previous, by }) })
        }}
        onQuiz={(testId) => {
          void navigate({ search: (previous) => ({ ...previous, testId }) })
        }}
      />
    )
  },
})
```

In `src/lib/nav.ts` add the Results item after Quizzes, and teach `topBarFor` that `/results/summary` is a tab of Results, not a child page: replace the `topBarFor` function with

```ts
// Screens one level down that are tabs of their parent, not child pages.
const TAB_PAGES = new Set(["results/summary"])

export function topBarFor(pathname: string): { title: string; back: string | null } {
  const [first = "", ...rest] = pathname.split("/").filter(Boolean)
  const isChild = rest.length > 0 && !TAB_PAGES.has([first, ...rest].join("/"))

  return { title: TITLES.get(first) ?? "Admin", back: TITLES.has(first) && isChild ? `/${first}` : null }
}
```

and add the item:

```ts
  { to: "/results", label: "Results", icon: "chart", phone: true },
```

Run: `pnpm --filter @pp/admin exec vite build`
Expected: `src/route.gen.ts` gains the three results routes.

- [ ] **Step 4: Run the tests and the gate**

Run: `pnpm --filter @pp/admin typecheck && pnpm --filter @pp/admin exec vitest run src/pages/results.test.tsx src/components/shell.test.tsx`
Expected: PASS (15 results tests; the shell file now 12). `pnpm --filter @pp/admin test`: 150 tests. Format and run the package gate.

- [ ] **Step 5: Commit**

```bash
git add packages/admin
git commit -m "feat(admin): results attempts, summaries and audited attempt detail"
```

---

### Task 14: Learners: list and detail

There is no `GET /admin/learners/:id` until plan 4, so the detail finds the learner by reading the list page by page (`findAdminLearner`, at most 10 pages of 100) and then their attempts through `listAdminResults({ learnerId })`. It is read-only: invite instructions, profile edit, pause and assignment are plan 4.

**Files:**
- Create: `src/components/LearnerRow.tsx`, `src/pages/_shell.learners.index.tsx`, `src/pages/_shell.learners.$learnerId.tsx`, `src/pages/learners.test.tsx`
- Modify: `src/pages/_shell.results.attempts.$attemptId.tsx`, `src/lib/nav.ts`, generated `src/route.gen.ts`

**Interfaces:**
- Consumes: Tasks 8, 9, 12, 13 (`findAdminLearner`, `listAdminLearners`, `listAdminResults`, `AttemptRow`, `usePagedList`, `LoadMore`, `SearchField`).
- Produces: routes `/learners` (search `search?: string`) and `/learners/$learnerId`; `LearnerRow({ learner: AdminLearnerSummary })`; `loadLearners`, `LearnersScreen`, `loadLearner(learnerId): Promise<{ learner; attempts } | null>` (an id that is not a GUID returns `null` without a request), `LearnerScreen({ data, readPage })`; the attempt page gains a "Learner" button.

- [ ] **Step 1: Write the failing test**

`src/pages/learners.test.tsx`:

```tsx
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { answer, page, visit } from "../test/visit.js"

vi.mock("../lib/admin-access.js", () => ({
  requireAdminAccess: vi.fn(() => Promise.resolve()),
  resetAdminAccess: vi.fn(),
}))

const MIA = "11111111-aaaa-4000-8000-000000000001"
const LEO = "22222222-bbbb-4000-8000-000000000002"
const ATTEMPT = "33333333-cccc-4000-8000-000000000003"
const learner = (id: string, displayName: string, attemptCount = 0, lastAttemptAt: string | null = null) => ({ id, displayName, email: `${displayName.split(" ")[0]?.toLowerCase() ?? "x"}@example.test`, attemptCount, lastAttemptAt })
const result = { attemptId: ATTEMPT, testId: "t1", testTitle: "Fractions", learnerId: LEO, score: 1, maxScore: 2, completedAt: "2026-11-25T10:00:00.000Z" }

describe("learners list", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("lists learners with their attempts and last attempt", async () => {
    answer({ "/api/admin/learners?limit=20": page([learner(MIA, "Mia Tran", 3, "2026-11-25T10:00:00.000Z"), learner(LEO, "Leo Tran")]) })
    visit("/learners")

    const mia = await screen.findByRole("link", { name: /Mia Tran/u })

    expect(mia).toHaveAttribute("href", `/learners/${MIA}`)
    expect(within(mia).getByText("3 attempts")).toBeInTheDocument()
    expect(within(mia).getByText(/^Last /u)).toBeInTheDocument()
    expect(within(screen.getByRole("link", { name: /Leo Tran/u })).getByText("None yet")).toBeInTheDocument()
    expect(screen.getByText("leo@example.test")).toBeInTheDocument()
  })

  it("searches by name or email through the address", async () => {
    const user = userEvent.setup()
    const fetch = answer({
      "/api/admin/learners?limit=20": page([learner(MIA, "Mia Tran")]),
      "/api/admin/learners?limit=20&search=leo": page([learner(LEO, "Leo Tran")]),
    })
    const { router } = visit("/learners")

    await screen.findByRole("link", { name: /Mia Tran/u })
    await user.type(screen.getByRole("searchbox", { name: "Search name or email" }), "leo{Enter}")
    await waitFor(() => { expect(router.state.location.search).toEqual({ search: "leo" }) })

    expect(await screen.findByRole("link", { name: /Leo Tran/u })).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it("explains an empty list and an empty search", async () => {
    answer({ "/api/admin/learners?limit=20": page([]), "/api/admin/learners?limit=20&search=zzz": page([]) })
    const view = visit("/learners")

    expect(await screen.findByText("Learners appear here after their first sign-in.")).toBeInTheDocument()
    view.unmount()
    visit("/learners?search=zzz")
    expect(await screen.findByText("Try another name or email.")).toBeInTheDocument()
  })

  it("loads more learners", async () => {
    const user = userEvent.setup()

    answer({
      "/api/admin/learners?limit=20": page([learner(MIA, "Mia Tran")], "c1"),
      "/api/admin/learners?limit=20&cursor=c1": page([learner(LEO, "Leo Tran")]),
    })
    visit("/learners")
    await screen.findByRole("link", { name: /Mia Tran/u })
    await user.click(screen.getByRole("button", { name: "Load more learners" }))

    expect(await screen.findByRole("link", { name: /Leo Tran/u })).toBeInTheDocument()
  })
})

describe("learner detail", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("finds a learner past the first page and lists their attempts", async () => {
    const fetch = answer({
      "/api/admin/learners?limit=100": page([learner(MIA, "Mia Tran")], "c1"),
      "/api/admin/learners?limit=100&cursor=c1": page([learner(LEO, "Leo Tran", 1, "2026-11-25T10:00:00.000Z")]),
      [`/api/admin/results?limit=20&learnerId=${LEO}`]: page([result]),
    })

    visit(`/learners/${LEO}`)

    expect(await screen.findByRole("heading", { level: 1, name: "Leo Tran" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Fractions/u })).toHaveAttribute("href", `/results/attempts/${ATTEMPT}`)
    expect(screen.getByRole("link", { name: "All results" })).toHaveAttribute("href", `/results?learnerId=${LEO}`)
    expect(screen.getByText(/1 finished attempt · last/u)).toBeInTheDocument()
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it("says the learner is not there for an id nobody has", async () => {
    answer({ "/api/admin/learners?limit=100": page([learner(MIA, "Mia Tran")]) })
    visit(`/learners/${LEO}`)

    expect(await screen.findByText("That learner isn't here")).toBeInTheDocument()
  })

  it("does not ask the server about something that is not an id", async () => {
    const fetch = answer({})

    visit("/learners/not-an-id")

    expect(await screen.findByText("That learner isn't here")).toBeInTheDocument()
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
      [`/api/admin/results/attempts/${ATTEMPT}`]: { ...result, learnerName: "Leo Tran", answers: [] },
    })
    visit(`/results/attempts/${ATTEMPT}`)

    expect(await screen.findByRole("link", { name: "Learner" })).toHaveAttribute("href", `/learners/${LEO}`)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/admin exec vitest run src/pages/learners.test.tsx`
Expected: FAIL, no `/learners` routes.

- [ ] **Step 3: Implement**

`src/components/LearnerRow.tsx`:

```tsx
import { Link } from "@tanstack/react-router"
import type { JSX } from "react"
import type { AdminLearnerSummary } from "../lib/api-types.js"
import { formatDay, initialOf, plural } from "../lib/format.js"
import { Icon } from "./Icon.js"

export function LearnerRow({ learner }: { readonly learner: AdminLearnerSummary }): JSX.Element {
  return (
    <Link to="/learners/$learnerId" params={{ learnerId: learner.id }} className="item table">
      <span className="avatar" style={{ width: 44, height: 44 }}>
        {initialOf(learner.displayName)}
      </span>
      <span className="name">
        <strong>{learner.displayName}</strong>
        <br />
        <span className="meta break">{learner.email}</span>
      </span>
      <span className="cols">
        <span className="meta">{plural(learner.attemptCount, "attempt")}</span>
        <span className="meta">{learner.lastAttemptAt ? `Last ${formatDay(learner.lastAttemptAt)}` : "None yet"}</span>
      </span>
      <span className="end">
        <Icon name="chev" />
      </span>
    </Link>
  )
}
```

`src/pages/_shell.learners.index.tsx`:

```tsx
import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { EmptyState } from "../components/EmptyState.js"
import { LearnerRow } from "../components/LearnerRow.js"
import { LoadMore } from "../components/LoadMore.js"
import { PageHead } from "../components/PageHead.js"
import { SearchField } from "../components/SearchField.js"
import { listAdminLearners } from "../lib/admin-api.js"
import type { AdminLearnerPage } from "../lib/api-types.js"
import { usePagedList } from "../lib/use-paged-list.js"

const PAGE = 20
const searchSchema = z.object({ search: z.string().trim().min(1).max(200).optional().catch(undefined) })

export type LearnersSearch = z.output<typeof searchSchema>

export function loadLearners({ search }: LearnersSearch): Promise<AdminLearnerPage> {
  return listAdminLearners({ limit: PAGE, search })
}

export interface LearnersScreenProps {
  readonly initial: AdminLearnerPage
  readonly search: string
  readonly onSearch: (search: string) => void
  readonly readPage: (cursor: string) => Promise<AdminLearnerPage>
}

export function LearnersScreen({ initial, search, onSearch, readPage }: LearnersScreenProps) {
  const list = usePagedList(initial, readPage)

  return (
    <div className="wrap stack lg">
      <PageHead title="Learners" sub="A learner appears after their first sign-in." />
      <div className="filters">
        <SearchField key={search} id="learner-search" label="Search name or email" value={search} onSearch={onSearch} />
      </div>
      {list.items.length === 0 ? (
        <EmptyState icon="users" title="No learners found" text={search === "" ? "Learners appear here after their first sign-in." : "Try another name or email."} />
      ) : (
        <div className="list">
          <div className="item table listhead" aria-hidden="true">
            <span className="ticon" />
            <span>Learner</span>
            <span className="cols">
              <span>Attempts</span>
              <span>Last attempt</span>
            </span>
          </div>
          {list.items.map((learner) => (
            <LearnerRow key={learner.id} learner={learner} />
          ))}
        </div>
      )}
      <LoadMore noun="learners" hasMore={list.hasMore} loading={list.loading} failed={list.failed} onLoadMore={list.loadMore} />
    </div>
  )
}

export const Route = createFileRoute("/_shell/learners/")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => loadLearners(deps),
  component: function LearnersRoute() {
    const initial = Route.useLoaderData()
    const search = Route.useSearch()
    const navigate = Route.useNavigate()

    return (
      <LearnersScreen
        key={JSON.stringify(search)}
        initial={initial}
        search={search.search ?? ""}
        onSearch={(text) => {
          void navigate({ search: text === "" ? {} : { search: text } })
        }}
        readPage={(cursor) => listAdminLearners({ limit: PAGE, search: search.search, cursor })}
      />
    )
  },
})
```

`src/pages/_shell.learners.$learnerId.tsx`:

```tsx
import { Link, createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { AttemptRow } from "../components/AttemptRow.js"
import { EmptyState } from "../components/EmptyState.js"
import { LoadMore } from "../components/LoadMore.js"
import { PageHead } from "../components/PageHead.js"
import { findAdminLearner, listAdminResults } from "../lib/admin-api.js"
import type { AdminLearnerSummary, AdminResultPage } from "../lib/api-types.js"
import { formatDay, plural } from "../lib/format.js"
import { usePagedList } from "../lib/use-paged-list.js"

const PAGE = 20

export interface LearnerData {
  readonly learner: AdminLearnerSummary
  readonly attempts: AdminResultPage
}

// null: no such learner. An id that is not even an id is not looked for, so a
// mistyped address costs no requests.
export async function loadLearner(learnerId: string): Promise<LearnerData | null> {
  if (!z.guid().safeParse(learnerId).success) {
    return null
  }

  const learner = await findAdminLearner(learnerId)

  if (learner === null) {
    return null
  }

  return { learner, attempts: await listAdminResults({ limit: PAGE, learnerId }) }
}

export interface LearnerScreenProps {
  readonly data: LearnerData
  readonly readPage: (cursor: string) => Promise<AdminResultPage>
}

export function LearnerScreen({ data, readPage }: LearnerScreenProps) {
  const { learner } = data
  const list = usePagedList(data.attempts, readPage)

  return (
    <div className="wrap stack lg">
      <PageHead
        title={learner.displayName}
        sub={<span className="break">{learner.email}</span>}
        actions={
          <Link className="btn sec" to="/results" search={{ learnerId: learner.id }}>
            All results
          </Link>
        }
      />
      <p className="meta">
        {plural(learner.attemptCount, "finished attempt")}
        {learner.lastAttemptAt ? ` · last ${formatDay(learner.lastAttemptAt)}` : ""}
      </p>
      <section className="stack">
        <h2 className="h2">Attempts</h2>
        {list.items.length === 0 ? (
          <EmptyState icon="clock" title="No attempts yet" />
        ) : (
          <div className="list">
            {list.items.map((attempt) => (
              <AttemptRow key={attempt.attemptId} attempt={attempt} />
            ))}
          </div>
        )}
        <LoadMore noun="attempts" hasMore={list.hasMore} loading={list.loading} failed={list.failed} onLoadMore={list.loadMore} />
      </section>
    </div>
  )
}

function LearnerNotFound() {
  return (
    <div className="wrap stack lg">
      <EmptyState icon="users" title="That learner isn't here" text="They may not have signed in yet." action={<a className="btn" href="/learners">All learners</a>} />
    </div>
  )
}

export const Route = createFileRoute("/_shell/learners/$learnerId")({
  loader: ({ params }) => loadLearner(params.learnerId),
  component: function LearnerRoute() {
    const data = Route.useLoaderData()

    return data ? (
      <LearnerScreen key={data.learner.id} data={data} readPage={(cursor) => listAdminResults({ limit: PAGE, learnerId: data.learner.id, cursor })} />
    ) : (
      <LearnerNotFound />
    )
  },
})
```

In `src/pages/_shell.results.attempts.$attemptId.tsx` change the first import to `import { Link, createFileRoute } from "@tanstack/react-router"` and replace the `return attempt ? <AttemptScreen attempt={attempt} /> : <AttemptNotFound />` line of the route component with:

```tsx
    return attempt ? (
      <AttemptScreen
        attempt={attempt}
        actions={
          <Link className="btn sec" to="/learners/$learnerId" params={{ learnerId: attempt.learnerId }}>
            Learner
          </Link>
        }
      />
    ) : (
      <AttemptNotFound />
    )
```

In `src/lib/nav.ts` add the Learners item between Quizzes and Results:

```ts
  { to: "/learners", label: "Learners", icon: "users", phone: true },
```

Run: `pnpm --filter @pp/admin exec vite build`
Expected: `src/route.gen.ts` gains `/_shell/learners/` and `/_shell/learners/$learnerId`.

- [ ] **Step 4: Run the tests and the gate**

Run: `pnpm --filter @pp/admin typecheck && pnpm --filter @pp/admin exec vitest run src/pages/learners.test.tsx src/pages/results.test.tsx`
Expected: PASS (9 + 15). `pnpm --filter @pp/admin test`: 159 tests. Format and run the package gate.

- [ ] **Step 5: Commit**

```bash
git add packages/admin
git commit -m "feat(admin): learners list and read-only learner detail"
```

---

File 2 ends here. Continue with Tasks 15-16, Deferred, Rollout, Interfaces and Self-review in `2026-12-02-phase-1b-part-2-admin-ui-kit-and-screens-c.md`.
