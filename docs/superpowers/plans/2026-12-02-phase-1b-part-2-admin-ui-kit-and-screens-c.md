# Phase 1b, Part 2 (file 3 of 3): Overview, Learner-App Clean-up, Interfaces

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Continuation of** `2026-12-02-phase-1b-part-2-admin-ui-kit-and-screens-b.md`. **Read file 1 first**: its Goal, Architecture, Global Constraints, Review Focus, "Deviations from part 1" and file structure apply here unchanged, and Tasks 6-14 (files 1 and 2) must be done before these. This file is Tasks 15-16 and the closing sections: Deferred, Rollout, Interfaces for later plans, Self-review. Paths in "Files" lists are relative to `packages/admin/` unless they start with `packages/`. The test baseline when this file starts is 159 passing admin tests (file 2, Task 14).

## Task Overview

15. Overview: counts, needs your attention, recent results
16. Remove the admin module from the learner app

---

### Task 15: Overview: counts, needs your attention, recent results

Replaces part 1's stand-in `_shell.index.tsx`. Counts come from `GET /admin/overview` and are the page; the two lists load beside them and fail on their own. "Needs your attention" is the draft quizzes (`listAdminTests({ status: "draft", limit: 5 })`, with "N more drafts" when there are more); the prototype's math-review and overdue items need data the API does not have yet.

**Files:**
- Create: `src/components/StatTile.tsx`, `src/pages/overview.test.tsx`
- Modify (replace): `src/pages/_shell.index.tsx`

**Interfaces:**
- Consumes: Tasks 8-9, 13 (`getAdminOverview`, `listAdminTests`, `listAdminResults`, `loadLearnerDirectory`, `settle`, `AttemptRow`, `ErrorState`, `greetingFor`, `formatDay`, `currentUser`, `useOnline`).
- Produces: `StatTile({ label; value; to: "/quizzes" | "/learners" | "/results"; status?: "draft" | "published" })`; `loadOverview(): Promise<OverviewData>`; `OverviewData { overview; drafts: Loaded<AdminTestPage>; recent: Loaded<AdminResultPage>; names: LearnerDirectory }`; `OverviewScreen({ data; now: Date; userName: string | null; offline: boolean; onRetry })`.

- [ ] **Step 1: Write the failing test**

`src/pages/overview.test.tsx`:

```tsx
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
const counts = { tests: { total: 4, drafts: 7, published: 3 }, attempts: { total: 10, inProgress: 2, completed: 8 }, learners: { total: 3 } }
const draft = (id: string, title: string, currentVersionId: string | null) => ({ id, title, status: "draft", currentVersionId, updatedAt: "2026-11-30T12:00:00.000Z" })
const result = { attemptId: "33333333-cccc-4000-8000-000000000003", testId: "t1", testTitle: "Fractions", learnerId: MIA, score: 3, maxScore: 4, completedAt: "2026-11-25T10:00:00.000Z" }
const learners = page([{ id: MIA, displayName: "Mia Tran", email: "mia@example.test", attemptCount: 1, lastAttemptAt: null }])
const all = {
  "/api/admin/overview": counts,
  "/api/admin/tests?status=draft&limit=5": page([draft("q1", "Reading Practice", null), draft("q2", "Practice Test 3", "v1")]),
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

    expect(await screen.findByRole("link", { name: "Drafts 7" })).toHaveAttribute("href", "/quizzes?status=draft")
    expect(screen.getByRole("link", { name: "Published 3" })).toHaveAttribute("href", "/quizzes?status=published")
    expect(screen.getByRole("link", { name: "Learners 3" })).toHaveAttribute("href", "/learners")
    expect(screen.getByRole("link", { name: "Completed 8" })).toHaveAttribute("href", "/results")
    expect(screen.getByRole("link", { name: "In progress 2" })).toHaveAttribute("href", "/results")

    const attention = screen.getByRole("region", { name: "Needs your attention" })

    expect(within(attention).getByText("Never published")).toBeInTheDocument()
    expect(within(attention).getByText("Draft changes not published")).toBeInTheDocument()
    expect(within(attention).getByRole("link", { name: "5 more drafts" })).toHaveAttribute("href", "/quizzes?status=draft")
    expect(within(screen.getByRole("region", { name: "Recent results" })).getByRole("link", { name: /Mia Tran/u })).toBeInTheDocument()
  })

  it("says everything is up to date when no draft is waiting", async () => {
    answer({ ...all, "/api/admin/tests?status=draft&limit=5": page([]), "/api/admin/overview": { ...counts, tests: { total: 3, drafts: 0, published: 3 } } })
    visit("/")

    expect(await screen.findByText("Everything is up to date.")).toBeInTheDocument()
    expect(screen.queryByText(/more draft/u)).not.toBeInTheDocument()
  })

  it("shows the counts at 0 and an invitation when there are no quizzes at all", async () => {
    answer({ ...all, "/api/admin/overview": { tests: { total: 0, drafts: 0, published: 0 }, attempts: { total: 0, inProgress: 0, completed: 0 }, learners: { total: 0 } } })
    visit("/")

    expect(await screen.findByRole("link", { name: "Quizzes 0" })).toBeInTheDocument()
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

        return draftCalls === 1 ? problem(500)() : Response.json(page([draft("q1", "Reading Practice", null)]))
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

    expect(await screen.findByText("Could not load this page")).toBeInTheDocument()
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

    renderWithRouter(<OverviewScreen data={data} now={morning} userName="Sam Tran" offline={false} onRetry={vi.fn()} />)

    expect(screen.getByRole("heading", { level: 1, name: "Good morning, Sam" })).toBeInTheDocument()
    expect(screen.getByText(/^Tue,? 1 Dec$/u)).toBeInTheDocument()
  })

  it("greets without a name when the account has none", () => {
    renderWithRouter(<OverviewScreen data={data} now={new Date(2026, 11, 1, 19, 0)} userName={null} offline={false} onRetry={vi.fn()} />)

    expect(screen.getByRole("heading", { level: 1, name: "Good evening" })).toBeInTheDocument()
  })

  it("says the admin is offline in a failed section", () => {
    renderWithRouter(<OverviewScreen data={{ ...data, recent: { ok: false } }} now={new Date(2026, 11, 1, 9, 0)} userName={null} offline onRetry={vi.fn()} />)

    expect(screen.getByText("You're offline. Reconnect, then try again.")).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/admin exec vitest run src/pages/overview.test.tsx`
Expected: FAIL, `./_shell.index.js` does not export `OverviewScreen`.

- [ ] **Step 3: Implement**

`src/components/StatTile.tsx`:

```tsx
import { Link } from "@tanstack/react-router"
import type { JSX } from "react"

export interface StatTileProps {
  readonly label: string
  readonly value: number
  readonly to: "/quizzes" | "/learners" | "/results"
  readonly status?: "draft" | "published"
}

// The number comes second in the markup and last on screen (the tile is a
// column-reverse flex box), so a screen reader hears "Drafts 3".
export function StatTile({ label, value, to, status }: StatTileProps): JSX.Element {
  const count = new Intl.NumberFormat("en").format(value)

  return (
    <Link to={to} search={status ? { status } : undefined} className="tile">
      <span className="meta">{label}</span>
      {/* Ignored by the flex layout, but keeps "Drafts 7" from reading "Drafts7". */}{" "}
      <b className="num">{count}</b>
    </Link>
  )
}
```

Replace `src/pages/_shell.index.tsx`:

```tsx
import { Link, createFileRoute, useRouter } from "@tanstack/react-router"
import { AttemptRow } from "../components/AttemptRow.js"
import { EmptyState } from "../components/EmptyState.js"
import { ErrorState } from "../components/ErrorState.js"
import { Icon } from "../components/Icon.js"
import { PageHead } from "../components/PageHead.js"
import { StatTile } from "../components/StatTile.js"
import { getAdminOverview, listAdminResults, listAdminTests } from "../lib/admin-api.js"
import { currentUser } from "../lib/auth.js"
import type { AdminOverview, AdminResultPage, AdminTestPage } from "../lib/api-types.js"
import { formatDay, greetingFor, plural } from "../lib/format.js"
import { loadLearnerDirectory, type LearnerDirectory } from "../lib/learner-directory.js"
import { settle, type Loaded } from "../lib/load.js"
import { useOnline } from "../lib/network.js"

const ATTENTION_LIMIT = 5
const RECENT_LIMIT = 4

export interface OverviewData {
  readonly overview: AdminOverview
  readonly drafts: Loaded<AdminTestPage>
  readonly recent: Loaded<AdminResultPage>
  readonly names: LearnerDirectory
}

// The counts are the page; the two lists fail on their own and say so.
export async function loadOverview(): Promise<OverviewData> {
  const [overview, drafts, recent, names] = await Promise.all([
    getAdminOverview(),
    settle(listAdminTests({ status: "draft", limit: ATTENTION_LIMIT })),
    settle(listAdminResults({ limit: RECENT_LIMIT })),
    loadLearnerDirectory(),
  ])

  return { overview, drafts, recent, names }
}

export interface OverviewScreenProps {
  readonly data: OverviewData
  readonly now: Date
  readonly userName: string | null
  readonly offline: boolean
  readonly onRetry: () => void
}

export function OverviewScreen({ data, now, userName, offline, onRetry }: OverviewScreenProps) {
  const { overview, drafts, recent, names } = data
  const first = userName?.trim().split(/\s+/u)[0]
  const greeting = first ? `${greetingFor(now.getHours())}, ${first}` : greetingFor(now.getHours())
  const hiddenDrafts = drafts.ok ? overview.tests.drafts - drafts.value.items.length : 0

  return (
    <div className="wrap stack lg">
      <PageHead title={greeting} sub={formatDay(now.toISOString())} />
      <div className="tiles">
        <StatTile label="Quizzes" value={overview.tests.total} to="/quizzes" />
        <StatTile label="Published" value={overview.tests.published} to="/quizzes" status="published" />
        <StatTile label="Drafts" value={overview.tests.drafts} to="/quizzes" status="draft" />
        <StatTile label="Learners" value={overview.learners.total} to="/learners" />
        <StatTile label="Completed" value={overview.attempts.completed} to="/results" />
        <StatTile label="In progress" value={overview.attempts.inProgress} to="/results" />
      </div>
      {overview.tests.total === 0 ? (
        <EmptyState icon="book" title="No quizzes yet" text="Create one, import a file, or ask Claude to write the first draft." />
      ) : (
        <div className="columns">
          <section className="stack" aria-labelledby="attention">
            <h2 className="h2" id="attention">
              Needs your attention
            </h2>
            {drafts.ok ? (
              <div className="list">
                {drafts.value.items.length === 0 ? (
                  <div className="item noicon">
                    <span>Everything is up to date.</span>
                  </div>
                ) : (
                  drafts.value.items.map((quiz) => (
                    <Link key={quiz.id} to="/quizzes/$testId" params={{ testId: quiz.id }} className="item">
                      <span className="ticon clay">
                        <Icon name="alert" />
                      </span>
                      <span className="name">
                        <strong>{quiz.title}</strong>
                        <br />
                        <span className="meta">{quiz.currentVersionId === null ? "Never published" : "Draft changes not published"}</span>
                      </span>
                      <span className="end">
                        <Icon name="chev" />
                      </span>
                    </Link>
                  ))
                )}
                {hiddenDrafts > 0 ? (
                  <Link to="/quizzes" search={{ status: "draft" }} className="item noicon">
                    <span>{plural(hiddenDrafts, "more draft")}</span>
                    <Icon name="chev" />
                  </Link>
                ) : null}
              </div>
            ) : (
              <ErrorState noun="drafts" offline={offline} onRetry={onRetry} />
            )}
          </section>
          <section className="stack" aria-labelledby="recent">
            <div className="row">
              <h2 className="h2 grow" id="recent">
                Recent results
              </h2>
              <Link to="/results">All results</Link>
            </div>
            {recent.ok ? (
              <div className="list">
                {recent.value.items.length === 0 ? (
                  <div className="item noicon">
                    <span>No finished attempts yet.</span>
                  </div>
                ) : (
                  recent.value.items.map((attempt) => <AttemptRow key={attempt.attemptId} attempt={attempt} learnerName={names.nameOf(attempt.learnerId)} />)
                )}
              </div>
            ) : (
              <ErrorState noun="recent results" offline={offline} onRetry={onRetry} />
            )}
          </section>
        </div>
      )}
    </div>
  )
}

export const Route = createFileRoute("/_shell/")({
  loader: loadOverview,
  component: function OverviewRoute() {
    const data = Route.useLoaderData()
    const router = useRouter()
    const online = useOnline()

    return (
      <OverviewScreen
        data={data}
        now={new Date()}
        userName={currentUser()?.name ?? null}
        offline={!online}
        onRetry={() => {
          void router.invalidate()
        }}
      />
    )
  },
})
```

- [ ] **Step 4: Run the tests and the gate**

Run: `pnpm --filter @pp/admin typecheck && pnpm --filter @pp/admin exec vitest run src/pages/overview.test.tsx`
Expected: PASS, 8 tests. `pnpm --filter @pp/admin test`: 167 tests. The route tree does not change (`vite build` leaves `route.gen.ts` as it was). Format and run the package gate.

- [ ] **Step 5: Commit**

```bash
git add packages/admin
git commit -m "feat(admin): overview with counts, drafts that need attention and recent results"
```

---

### Task 16: Remove the admin module from the learner app

After this task `packages/app` has no admin screens, routes, API clients or strings. The server and the `Student.isAdmin` field of `GET /api/me` are untouched: the field is the API's contract (`openapi.yaml`), and removing it is a server change; the learner app simply never reads it any more.

**Files:**
- Delete: `packages/app/src/pages/admin.tsx`, `admin.test.tsx`, `admin.index.tsx`, `admin.learners.tsx`, `admin.quizzes.tsx`, `admin.quizzes.test.tsx`, `admin.quizzes.$testId.tsx`, `admin.results.tsx`, `admin.results.test.tsx`, `admin.candidates.index.tsx`, `admin.candidates.$candidateId.tsx`, `admin.candidates.$candidateId.test.tsx`; `packages/app/src/lib/admin-api.ts`, `admin-api.test.ts`, `admin-auth.ts`, `math-candidates-api.ts`; `packages/app/src/components/AdminQuestionEditor.tsx`, `AdminQuestionEditor.test.tsx`
- Modify: `packages/app/src/lib/api-types.ts`, `pages/profile.tsx`, `pages/profile.test.tsx`, `pages/layout.tsx`, `pages/layout.test.tsx`, `lib/shell-routes.test.ts`, `locales/{en,de,es,fr,it,ja}/runner.json`, `locales/pwa-strings.test.ts`, `index.css` (a comment), generated `route.gen.ts`
- Kept on purpose: `components/MathContent.tsx` (the learner's review and reading screens render it), `index.css` classes (`.history-table`, `.choice`, ... are learner classes too), `test/pwa-config.test.ts`'s "never caches `/api/admin/overview`" case (still true and still worth pinning).

**Interfaces:**
- Consumes: Tasks 11-12 (everything deleted here exists in `packages/admin` by then).
- Produces: a learner app whose `route.gen.ts` has no `/admin` route. `AppLayout` no longer branches on the path: the column layout, the offline banner and the update banner apply on every route.

- [ ] **Step 1: Prove the admin app already has everything that is deleted**

Run: `pnpm --filter @pp/admin test`
Expected: PASS, 167 tests. (The math review, the draft editor, quizzes, results and learners are all in `packages/admin` and tested there.) Do not continue if it fails.

- [ ] **Step 2: Delete the files and apply the edits**

```bash
cd packages/app/src
git rm pages/admin.tsx pages/admin.test.tsx pages/admin.index.tsx pages/admin.learners.tsx \
  pages/admin.quizzes.tsx pages/admin.quizzes.test.tsx 'pages/admin.quizzes.$testId.tsx' \
  pages/admin.results.tsx pages/admin.results.test.tsx pages/admin.candidates.index.tsx \
  'pages/admin.candidates.$candidateId.tsx' 'pages/admin.candidates.$candidateId.test.tsx' \
  lib/admin-api.ts lib/admin-api.test.ts lib/admin-auth.ts lib/math-candidates-api.ts \
  components/AdminQuestionEditor.tsx components/AdminQuestionEditor.test.tsx
cd ../../..
```

Save the script below outside the repo (for example `/tmp/learner-cleanup.mjs`) and run it from the repo root: `node /tmp/learner-cleanup.mjs`. It throws, naming the text, if any expected text is missing. It: (1) replaces the admin imports and types at the top of `lib/api-types.ts` by `import type { ContentBlock, SectionType } from "@pp/common"` (the file still re-exports `SectionType`); (2) deletes the `student.isAdmin` "Admin console" link from the profile screen, its test case, its `Link` import and a comment; (3) deletes the `"profile.admin"` string from the six `runner.json` files and the PWA string list (each file is parsed again after the edit); (4) removes `const admin = pathname.startsWith("/admin")` and its four uses from `pages/layout.tsx` (`column` stays: it is now always on), and the `/admin` route, the "no tab bar on /admin" case and the "leaves admin full width" half of the layout tests; (5) drops the two `/admin` rows of `shell-routes.test.ts` and an "(admin)" mention in an `index.css` comment.

```js
import { readFileSync, readdirSync, writeFileSync } from "node:fs"

const src = "packages/app/src"
let file = ""
let text = ""

function open(path) {
  file = path
  text = readFileSync(path, "utf8")
}

function save() {
  writeFileSync(file, text)
}

function replace(from, to) {
  if (!text.includes(from)) {
    throw new Error(`${file}: not found: ${from.slice(0, 70)}`)
  }

  text = text.replace(from, () => to)
}

function between(start, end, to) {
  const a = text.indexOf(start)
  const b = text.indexOf(end, a)

  if (a === -1 || b === -1) {
    throw new Error(`${file}: cannot find ${start.slice(0, 60)}`)
  }

  text = text.slice(0, a) + to + text.slice(b)
}

// 1. The admin types go; the learner app keeps only what it uses.
open(`${src}/lib/api-types.ts`)
between("import type {\n  AdminAttemptDetail,", "export type { SectionType }", 'import type { ContentBlock, SectionType } from "@pp/common"\n\n')
save()

// 2. The profile screen no longer links to an admin console.
open(`${src}/pages/profile.tsx`)
replace('import { Link, createFileRoute } from "@tanstack/react-router"', 'import { createFileRoute } from "@tanstack/react-router"')
between("        {student.isAdmin ? (", "        <button\n          ref={signOutTrigger}", "")
replace(
  "Language and the admin link are additive rows (spec §11).",
  "The language row is additive (spec §11).",
)
save()
open(`${src}/pages/profile.test.tsx`)
between('  it("shows the admin console link only to admins"', '  it("asks before signing out', "")
save()

// 3. The "Admin console" string, in every language and in the PWA string list.
for (const lang of readdirSync(`${src}/locales`, { withFileTypes: true }).filter((entry) => entry.isDirectory())) {
  open(`${src}/locales/${lang.name}/runner.json`)
  text = text
    .split("\n")
    .filter((line) => !/^\s*"profile\.admin":/u.test(line))
    .join("\n")
  JSON.parse(text)
  save()
}

open(`${src}/locales/pwa-strings.test.ts`)
replace('  "profile.admin",\n', "")
save()

// 4. The layout no longer knows an admin area.
open(`${src}/pages/layout.tsx`)
replace('  const admin = pathname.startsWith("/admin")\n  const tab = admin ? null : tabForPath(pathname)\n', "  const tab = tabForPath(pathname)\n")
replace("<AppShell column={!admin} withTabBar={tab !== null}>", "<AppShell column withTabBar={tab !== null}>")
replace("{!admin && !network.online && !isRunPath(pathname) ? (", "{!network.online && !isRunPath(pathname) ? (")
replace("{!admin && pwa.updateReady ? (", "{pwa.updateReady ? (")
save()

open(`${src}/pages/layout.test.tsx`)
replace(
  `      createRoute({
        getParentRoute: () => rootRoute,
        path: "/admin",
        component: page("admin page"),
      }),
`,
  "",
)
between(
  '  it.each(["/attempts/a1/run", "/admin"])(',
  '  it("marks the current tab and switches route when another tab is tapped"',
  `  it("shows no tab bar on the run screen", async () => {
    await renderAt("/attempts/a1/run")

    expect(
      screen.queryByRole("navigation", { name: "Main" }),
    ).not.toBeInTheDocument()
  })

`,
)
between(
  '  it("constrains student screens to the app column but leaves admin full width"',
  '\n})\n\ndescribe("AppLayout page-title focus"',
  `  it("constrains student screens to the app column", async () => {
    await renderAt("/")
    expect(document.querySelector(".app-shell")).toHaveClass(
      "app-shell--column",
      "app-shell--tabs",
    )
  })`,
)
save()

open(`${src}/lib/shell-routes.test.ts`)
replace('    "/admin",\n    "/admin/quizzes",\n', "")
save()

open(`${src}/index.css`)
replace(
  "   * .device-page scroll their own content area; anything else (admin) scrolls\n   * here, so no screen can be cut off by the non-scrolling body. */",
  "   * .device-page scroll their own content area; anything else scrolls here,\n   * so no screen can be cut off by the non-scrolling body. */",
)
save()
```

- [ ] **Step 3: Regenerate the route tree**

Run: `pnpm --filter @pp/app exec vite build`
Expected: `git diff packages/app/src/route.gen.ts` removes only the eight `/admin...` routes (imports, `update` calls, the `FileRoutesByPath` entries and the children lists).

- [ ] **Step 4: Check nothing admin is left**

Run: `grep -rniE "admin" packages/app/src packages/app/test | grep -vE "isAdmin|administrator|/api/admin/overview|admin-gated"`
Expected: no output. (Allowed leftovers: the `isAdmin` field and its fixtures, the "Ask an administrator" copy, the pwa-config "never caches" case, and a comment in `ChoiceList.tsx`.) `ls packages/app/src/pages | grep -ci admin` prints `0`.

- [ ] **Step 5: Run the whole gate**

Run: `pnpm typecheck && pnpm test && pnpm lint && pnpm format`
Expected: all green. In the scratch copy used to write this plan, `tsc` was clean and these files passed after the edits: `pages/layout.test.tsx`, `pages/profile.test.tsx`, `lib/shell-routes.test.ts`, `locales/*`, `test/pwa-config.test.ts` (120 tests in 6 files). `pnpm lint` also runs `i18n-lint packages/app/src`, which was not run there.

- [ ] **Step 6: Commit**

```bash
git add -A packages/app
git commit -m "refactor(app): remove the admin module, it lives in the admin app"
```

---

## Deferred to plans 3-5

Not built here because the API cannot feed it. Not mocked either.

- **Plan 3 (quizzes, questions, media):** New quiz, Import, Export, Revise, Archive/Unarchive and the **Archived** filter chip and status chip (no archive state exists yet), Delete draft/quiz, Publish with the violations panel and `Check draft`; the draft editor (outline, question, section, group, title and level forms, figure editor, formula preview, learner preview, unsaved-changes prompt, `ConflictBanner` on `409 draft_changed`); the Questions list and published question view; the **Versions** tab (needs a versions list endpoint: `AdminTestDetail` carries one `versionId`), version numbers and level and minutes in the quiz row (`AdminTestSummary` has none); question grouping by section (`AdminQuestion` has no section id); Media; "Upload for Claude".
- **Plan 4 (learners and assignment):** Invite instructions, profile edit (name, level), Pause/Resume access, "Who sees it" and assignment with due dates, overdue items in "Needs your attention", level and Active/Paused chips and the "Who sees it" column, a `GET /admin/learners/:id` (retiring `findAdminLearner`'s page walk) and learner names on result rows (`AdminResultSummary` has only `learnerId`; retiring the learner directory), question text and choice labels in the attempt detail.
- **Plan 5 (math generation):** New request, request list, Make a quiz from approved candidates, the math-review count in "Needs your attention", restyling the moved candidate review to the prototype (and with it dropping Tailwind from `packages/admin`).

## Rollout (owner-run, not part of execution)

Deploy-plane work in `ai-devops` and release decisions, only with the owner's approval:

0. Before anyone executes Tasks 1 and 7, `pnpm install` must run once with the GitHub Packages token to update the `packages/admin` importer in `pnpm-lock.yaml`.
1. Everything in part 1's Rollout (client `quiz-admin-web`, `admin` role on `quiz-web`, DNS/tunnel/Kong host `quiz-admin.icovn.me`, `ADMIN_HOST`, `Host` header check) must be in place before the admin app is usable.
2. Merging this branch removes `quiz.icovn.me/admin` from the learner app. After that nothing signs in to the admin with the learner client, so the Phase 1 plan's step 5 can be finished: set `TOKEN_CHECKS=enforce` in the quiz Helm values (it was kept at `report` only because the integrated admin still used the learner client).
3. Click through at `https://quiz-admin.icovn.me` with an admin account: overview counts equal the lists they link to; a quiz opens with its sections and questions; a draft question edit saves; results list, summaries (all four groupings) and an attempt open; a learner opens with their attempts; the Math review approves or rejects a candidate. A learner-only account lands on "This account is not a quiz admin". Turn the network off: the offline banner shows and "Try again" says the admin is offline.
4. Rollback is a revert of the merge: nothing here changes the database or the API.

## Interfaces for later plans

Everything below exists after Task 16. Paths are relative to `packages/admin/src`.

**API client** (`lib/admin-api.ts`; later plans add their calls here, using `apiFetch` from part 1's `lib/api-client.ts`): `getAdminOverview`, `listAdminTests(query?: AdminTestQuery)`, `getAdminTest(testId)`, `listAdminQuestions(query?)`, `patchDraftQuestion(versionId, questionId, patch)`, `listAdminResults(query?)`, `getAdminResultRollups(query?)`, `getAdminAttempt(attemptId)`, `listAdminLearners(query?)`, `listAllAdminLearners(maxPages)`, `findAdminLearner(learnerId, maxPages?)`, `listAllAdminQuestions(testId, maxPages?)`, constants `LEARNER_PAGE_LIMIT`, `QUESTION_PAGE_LIMIT`; types in `lib/api-types.ts`. The math review client is `lib/math-candidates-api.ts`.

**Dialogs and forms** (`components/`):
- `ConfirmDialog({ open, onOpenChange, title, text: ReactNode, confirmLabel, cancelLabel?, danger?, busy?, onConfirm })`: does not close itself on confirm; the caller sets `open` false on success and may keep it open to show a failure inline (use `FormField`/`.notice.bad` inside `text`). Focus starts on Cancel; focus returns to the opener.
- `FormField({ label, hint?, error?, children: (control: FieldControl) => ReactNode })`, `FieldControl { id; "aria-describedby"; "aria-invalid" }`: spread `{...control}` on the input; pass `error` from validation.
- `ConflictBanner({ savedRevision: number | null; onLoadLatest })`: render it where `ApiError.problem.type === "draft_changed"`; `savedRevision` is the revision the 409 carries.
- `useReturnFocus()` (`lib/return-focus.ts`): spread its result on any Radix `Content` opened by state.

**States and layout** (`components/`): `PageHead({ title, sub?, actions? })` (**the slot for page actions**: pass the page's buttons as `actions`; part 1's `AdminShell` has only `children`), `EmptyState({ icon, title, text?, action? })`, `ErrorState({ noun, offline, onRetry })`, `LoadingList({ noun })`, `LoadMore({ noun, hasMore, loading, failed, onLoadMore })`, `Chip({ tone?, children })`, `SearchField({ id, label, value, onSearch })`, `SegmentedFilter({ label, options, value, onChange })`, `QuizRow`, `QuizHeader`, `SectionList`, `AttemptRow`, `LearnerRow`, `StatTile`, `ResultsTabs`, `QuizSelect`. Router defaults (`pages/-route-states.tsx`): `RoutePending`, `RouteError`, `RouteErrorView`.

**Lib:** `usePagedList(first, readPage)` / `Page<T>` / `PagedList<T>` (`lib/use-paged-list.ts`), `settle`, `orNotFound`, `isForbidden`, `Loaded<T>` (`lib/load.ts`), `plural`, `percent`, `formatDay`, `greetingFor`, `shortId`, `initialOf` (`lib/format.ts`), `quizChips` (`lib/quiz-status.ts`), `loadLearnerDirectory`, `directoryOf`, `LearnerDirectory` (`lib/learner-directory.ts`), `showToast(message, icon?)` (`lib/toast.ts`, part 1).

**Screen registration pattern** (copy `pages/_shell.quizzes.index.tsx`): one file `pages/_shell.<path>.tsx` per screen (`index` for a section's list: `_shell.<section>.index.tsx`; `$param` for a detail). It exports (1) a `load<Name>(search)` function that returns the page's data, (2) a `<Name>Screen` component with props in and callbacks out (no router inside, so it renders in a test with `renderWithRouter`), and (3) `Route = createFileRoute("/_shell/<path>")({ validateSearch, loaderDeps, loader, component })`, where `validateSearch` is a zod object whose every field ends in `.catch(undefined)`, `loaderDeps: ({ search }) => search`, and the component renders the screen with `key={JSON.stringify(search)}` and navigates with `Route.useNavigate()`. A detail loader wraps its read in `orNotFound` and renders an `EmptyState` for `null`. Add the item to `NAV_ITEMS` (`lib/nav.ts`), run `pnpm --filter @pp/admin exec vite build`, and test through `visit(path)` + `answer({ "<exact url>": reply })` from `test/visit.tsx` with `vi.mock("../lib/admin-access.js", ...)` (copy the 4 lines from `pages/quizzes.test.tsx`).

**Writes** (plans 3-5), as the prototype's `blocked()` does: refuse while offline with `showToast("You're offline. Nothing was changed.", "wifioff")`; on `409 draft_changed` show `ConflictBanner`; confirm destructive actions with `ConfirmDialog` (`danger`); audit and revision rules are the server's.

**Moved screens**: `components/AdminQuestionEditor.tsx` (props `question`, `editable`, `saving`, `onChange`, `onSave`; plan 3 replaces it) and the candidate review (`pages/_shell.candidates.*`, `components/MathContent.tsx`), which keep Tailwind classes. New code does not use utilities.

## Self-review

- **Spec coverage.** Part 1's "What is left" items: UI kit and legacy styling (Tasks 7-10: Tailwind decision with justification, i18n shim, `ConfirmDialog`, `FormField`, `ConflictBanner`, state components, `LoadMore`/`usePagedList`, `format.ts` with `formatDay`, `percent`, `plural`); math review move (Task 11); quizzes list and detail (Task 12); results (Task 13); learners with `findAdminLearner` and its three required tests, in Task 8 (found on page 2 / unknown id `null` / a never-ending cursor stops) and Task 14; overview (Task 15); learner-app removal (Task 16). Prototype screens with data: overview, quizzes, quiz detail content, results (attempts, four summaries, attempt detail), learners list and detail; each has loading, error (offline wording), empty and, where relevant, not-found states.
- **Placeholders.** None: every step has code, a script or an exact command; the three `cp` + script edits were run against the real learner-app files and produce the tested result.
- **Names.** `usePagedList`, `LoadMore`, `orNotFound`, `settle`, `loadLearnerDirectory`, `QuizSelect`, `ResultsTabs`, `AttemptRow`, `verdictOf`, `visit`/`answer` are spelled the same wherever used; route ids are `/_shell/...`; `Walked<T>` is the only shape `listAll*` return.
- **Unverified.** `oxlint` (no native binary in the planning environment; the package gate runs it), `vite build` with the Tailwind plugin (Task 7 Step 5 is its check), `i18n-lint` and the full `pnpm test`/`pnpm lint` of Task 16, the Docker image, and a visual check of any screen in a browser (nothing was rendered). Part 1's code was extracted from its plan text, not executed from the repository, because `packages/admin` does not exist yet.
