# Phase 3c: Learners and Assignment, Admin App Screens Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the admin web app the Phase 3 screens: a learners list with Active or Paused status and an invite sheet that points to the sign-in console, a learner page (profile, pause or resume access, assigned quizzes with due dates, attempts), and a "Who sees it" page for each quiz (visibility, assignments, due dates), with the links between them and to the results.

**Architecture:** Screens are file routes under `packages/admin/src/pages/_shell.*.tsx` (the shell guards them). Each page file exports a stateful screen that takes its API as an optional prop, so tests pass a fake and never mock modules; presentational pieces live in `src/components/` (stateless) and the data calls in `src/lib/learners-api.ts`, a thin layer over the admin app's `apiFetch`. All rules are the API's (file a); the screens only call it and show its problems.

**Tech Stack:** React 19, Vite 8, TanStack Router (file routes), Radix dialog (`Sheet`), the prototype's plain CSS, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 3: admin app surface; Errors and audit; Testing). Reference UI: `docs/prototype/split/admin.html` and `src/admin.js` (`learnerList`, `App.routes.learner`, `assignmentTab`, `assignForm`), `src/admin.css`, `src/base.css`.

**Split in three files, run in order.** File a (`2026-12-02-phase-3-learners-and-assignment-a.md`, database and API) and **file b (`...-b.md`, MCP and the learner app) come first; this file (c) continues file b.** It needs file a's endpoints and the admin app skeleton from plan 1b (`packages/admin` with sign-in, shell, `apiFetch`, `Sheet`). Branch `feature/admin-management` stays checked out. **Never push, merge or switch branches.**

## Environment notes (verified 2026-12-02)

- `vitest` runs here and these tests need no database: `pnpm --filter @pp/admin exec vitest run <file>`. `pnpm install` is impossible (no registry token): **no dependency is added.**
- Style (enforced by `pnpm lint`): no semicolons, double quotes, trailing commas, 80 columns; oxlint (`curly`, `max-params` 3, `init-declarations`, blank lines around `if`/`return`, comments above the line and capitalised, no nested ternary, `.js` suffix on relative imports). `frontend-lint`: `src/components/*` is stateless (no `useState`/`useEffect`/`useReducer`/`useLayoutEffect`; `useRef` and `useRouter` are fine) and must not import `pages/`, `hooks/` or a path containing `/api/`; state lives in `src/pages/*` and `src/lib/*`. **Code blocks are compact:** after pasting a task's files run `pnpm exec oxlint --fix packages/admin && pnpm exec prettier --write packages/admin`, then the package gate: `pnpm --filter @pp/admin typecheck && pnpm exec oxlint packages/admin && pnpm exec frontend-lint packages/admin/src && pnpm exec prettier --check packages/admin`.
- `packages/admin/src/route.gen.ts` is generated and committed. After adding a file under `src/pages` run `pnpm --filter @pp/admin exec vite build`; `git diff` must then show only route-tree changes.

## Conventions assumed from plans 1b and 2

Plan 1b's first file is written (skeleton); its part 2 (`...-part-2-admin-ui-kit-and-screens.md`) may not exist when this plan is executed. This plan therefore **builds on the skeleton only** and creates or replaces the learner screens itself.

| Assumed (from plan 1b file 1) | If different |
| --- | --- |
| `apiFetch<T>(path, init?)` in `lib/api-client.ts` (path without `/api`, throws `ApiError` with `.problem: { type; title; status; detail? }`), `showToast(message, icon?)` (`icon` one of `check`, `alert`, `wifioff`, `refresh`) in `lib/toast.ts`, `useOnline()` in `lib/network.ts`, `Sheet({ open, onOpenChange, title, wide?, children })`, `Icon({ name, size? })` with the names `home book users chart calc dots user logout back chev x alert check lock wifioff refresh search clock shield` | Adapt imports only. Icons the set lacks (plus, pause, play, copy) are simply not used here. |
| Screens are `src/pages/_shell.<path>.tsx` with route id `/_shell/<path>`; `NAV_ITEMS` and `topBarFor` in `lib/nav.ts`; `renderWithRouter(children, initialEntry?)` in `src/test/renderWithRouter.tsx` with a list of known paths | Task 5 adds this plan's paths to that list. |
| Plan 1b part 2 (if it ran) built `components/{ConfirmDialog,FormField,EmptyState,ErrorState,LoadingList,ConflictBanner}`, `lib/format.ts` and `pages/_shell.learners.*.tsx` with a `findAdminLearner` page walk | This plan does not depend on them: it ships its own `ConfirmSheet` (swap for `ConfirmDialog` if you prefer; the props map 1:1) and **replaces** the two learner pages; delete `findAdminLearner` and its test (Task 3 says how). |
| Result routes `/results` (search `learnerId`, `testId`) and `/results/attempts/$attemptId`; quiz routes `/quizzes` and `/quizzes/$testId` | Links are built with `AppLink` (plain hrefs), so a different path only changes strings in Tasks 3 and 4. |
| Plan 2 owns the quiz list and the quiz detail screens; the quiz detail has no "Who sees it" tab yet | Task 4 adds the tab strip to the detail only if that file exists. |

## Global Constraints

Copied from the spec and the approved prototype:

- Admin app, learners: "learners list and detail (pause or resume access, profile, assignments, attempts, link to the auth console for invitations); visibility and assignment with an optional due date on the quiz page". A learner appears after their first sign-in; invitations and roles stay in the auth console.
- Wording: admins "pause access". Prototype copy: list heading "Learners" with "A learner appears after their first sign-in."; empty "No learners found" / "Learners appear here after their first sign-in."; chips "Active" / "Paused"; detail cards "Assigned quizzes", "Attempts", "Profile", "Access" with "Active. They can sign in and practise." and "Paused. They cannot open or start anything. Work saved on their device is kept and sent after you resume."; buttons "Pause access" / "Resume access"; "You cannot pause your own profile."; "Roles are managed in the sign-in console. A role change can take up to 8 hours."; confirm "Pause {name}?" / "They are stopped at their next action. Nothing is deleted."; toasts "Access paused.", "{name} can practise again.", "Profile saved."; invite sheet "Invite a learner" with the three steps; quiz tab "Who sees it" with "Everyone" / "Only assigned learners"; "Assigned learners" or "Due dates"; "Nobody is assigned"; hint "A due date is shown to the learner. It never blocks them."; unassign confirm "Unassign {name}?" with "The quiz leaves their library. An attempt in progress can still finish, and past results stay." (or "The due date is removed." when the quiz is open to everyone); "Assign learners" / "Assign quizzes" sheets with an optional "Due date (optional)" and "Choose at least one."; toasts "Everyone can see it now.", "Only assigned learners can see it.", "Due date saved.", "Unassigned."
- Never show data the API cannot supply, never mock it. Visible copy comes from the prototype. Offline: a write while offline changes nothing and says "You're offline. Nothing was changed."
- Light theme, plain prototype CSS; admin app is not a PWA. Every phase passes `pnpm typecheck`, `pnpm test` and `pnpm lint`.

## Review Focus

1. The admin's own profile must show "You cannot pause your own profile." with the button disabled, and a pause refused by the API (409 `cannot_disable_self`, a stale page) must show the API's message and leave the screen unchanged. Task 3.
2. A double-click or a slow network must not send two requests: every write button disables while its request runs, and a failed write reloads the page's data so the screen never shows a state the server does not hold. Tasks 3, 4.
3. A learner or quiz that does not exist (a stale link, a deleted learner) must show "That learner isn't here" / "That quiz isn't here", not a blank page or an endless spinner. Tasks 3, 4.
4. The due-date control must send `null` when cleared and never an empty string; assigning with no date is a valid assignment. Tasks 1, 4.
5. Typing in the search box must not show an older answer over a newer one (responses arrive out of order). Task 2.

## File structure

Create under `packages/admin/src`: `lib/{learners-api,assignment-state,day,use-resource,auth-console}.ts`, `components/{AppLink,ConfirmSheet,AssignmentRow,AssignPicker,LearnerStatusChip,QuizTabs,InviteSheet}.tsx`, `pages/{_shell.learners.index,_shell.learners.$learnerId,_shell.quizzes_.$testId.access}.tsx`; tests next to each file (`*.test.ts(x)`). Modify `lib/nav.ts`, `test/renderWithRouter.tsx`, `route.gen.ts` (generated), and the quiz detail page if it exists.

---

### Task 1: API calls, state helpers and the shared pieces

**Files:**
- Create: `packages/admin/src/lib/{learners-api,assignment-state,day,use-resource,auth-console}.ts`
- Create: `packages/admin/src/components/{AppLink,ConfirmSheet,AssignmentRow,AssignPicker,LearnerStatusChip,QuizTabs}.tsx`
- Test: `packages/admin/src/lib/{learners-api,assignment-state,use-resource}.test.ts`, `packages/admin/src/components/pieces.test.tsx`

**Interfaces:**
- Consumes: `apiFetch`, `ApiError`, `Sheet`, `Icon`, `renderWithRouter` (plan 1b).
- Produces:
  - `learners-api.ts`: types `Level`, `AssignmentState`, `LearnerSummary { id; displayName; email; level; disabled; attemptCount; lastAttemptAt }`, `LearnerPage { items; nextCursor }`, `LearnerAssignment { testId; testTitle; dueDate; state; assignedAt }`, `AttemptSummary { attemptId; testId; testTitle; learnerId; score; maxScore; completedAt }`, `LearnerDetail extends LearnerSummary { createdAt; disabledAt; isSelf; assignments; attempts }`, `QuizAssignment { id; learnerId; learnerName; learnerEmail; learnerDisabled; dueDate; assignedBy; assignedAt; state }`, `QuizAccess { testId; visibility; assignments }`, `QuizSummary { id; title; status; ... }`; the object `learnersApi: LearnersApi` with `list({ search, cursor })`, `get(id)`, `update(id, patch)`, `access(testId)`, `setVisibility(testId, visibility)`, `assign(testId, learnerId, dueDate)`, `unassign(testId, learnerId)`, `publishedQuizzes()`, `quizTitle(testId)`.
  - `assignment-state.ts`: `stateChip(state): { tone: "good" | "bad" | ""; label: string }`, `levelLabel(level)`, `LEVELS`.
  - `day.ts`: `formatDay(isoOrDay: string): string`, `localToday(now?): string`, `countOf(n, one, many?): string`.
  - `use-resource.ts`: `useResource<T>(load: () => Promise<T>, key: unknown): { state: "loading" | "ready" | "missing" | "error"; data: T | null; reload(): void; replace(next: T): void }` (`missing` = the API answered 404; stale answers are dropped).
  - `auth-console.ts`: `authConsoleUrl(path: string): string` built from `VITE_AUTH_ISSUER`.
  - Components: `AppLink({ href, className?, children, ... })`, `ConfirmSheet({ open, title, text, confirmLabel, danger?, busy?, onConfirm, onCancel })`, `AssignmentRow`, `AssignPicker`, `LearnerStatusChip({ disabled })`, `QuizTabs({ testId, current })`.

> The types are declared here, not imported from `@pp/common`, because the admin package only gets that dependency in plan 1b part 2. Once it has it, replace them with `import type { ... } from "@pp/common"` (the shapes are the same: `AdminLearnerSummary`, `AdminLearnerDetail`, `AdminTestAccess`, `AdminAssignment`).

- [ ] **Step 1: Write the failing tests**

`src/lib/learners-api.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest"

const apiFetch = vi.fn()

vi.mock("./api-client.js", () => ({ apiFetch }))

const { learnersApi } = await import("./learners-api.js")
const ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const T = "9b2f8f36-1c1f-4f6b-8d0e-5f2f7a1a1a11"

describe("learnersApi", () => {
  beforeEach(() => apiFetch.mockReset().mockResolvedValue({}))

  it("lists with a search and a cursor, leaving out what is empty", async () => {
    await learnersApi.list({ search: "", cursor: null })
    await learnersApi.list({ search: "mia & co", cursor: "abc" })

    expect(apiFetch.mock.calls.map((c) => c[0])).toEqual(["/admin/learners?limit=20", "/admin/learners?limit=20&search=mia+%26+co&cursor=abc"])
  })

  it("reads and patches one learner", async () => {
    await learnersApi.get(ID)
    await learnersApi.update(ID, { disabled: true })

    expect(apiFetch).toHaveBeenNthCalledWith(1, `/admin/learners/${ID}`)
    expect(apiFetch).toHaveBeenNthCalledWith(2, `/admin/learners/${ID}`, { method: "PATCH", body: JSON.stringify({ disabled: true }) })
  })

  it("sets visibility, assigns with a date or with null, and unassigns", async () => {
    await learnersApi.setVisibility(T, "assigned")
    await learnersApi.assign(T, ID, "2026-12-10")
    await learnersApi.assign(T, ID, null)
    await learnersApi.unassign(T, ID)

    expect(apiFetch.mock.calls).toEqual([
      [`/admin/tests/${T}/visibility`, { method: "PUT", body: JSON.stringify({ visibility: "assigned" }) }],
      [`/admin/tests/${T}/assignments/${ID}`, { method: "PUT", body: JSON.stringify({ dueDate: "2026-12-10" }) }],
      [`/admin/tests/${T}/assignments/${ID}`, { method: "PUT", body: JSON.stringify({ dueDate: null }) }],
      [`/admin/tests/${T}/assignments/${ID}`, { method: "DELETE" }],
    ])
  })

  it("never lets an id change the path", async () => {
    await expect(learnersApi.get("../me")).rejects.toThrow("Not an id")
    await expect(learnersApi.assign(T, `${ID}/x`, null)).rejects.toThrow("Not an id")
    expect(apiFetch).not.toHaveBeenCalled()
  })

  it("lists published quizzes for the assign pickers", async () => {
    apiFetch.mockResolvedValue({ items: [{ id: T, title: "Q", status: "published" }], nextCursor: null })

    expect(await learnersApi.publishedQuizzes()).toEqual([{ id: T, title: "Q", status: "published" }])
    expect(apiFetch).toHaveBeenCalledWith("/admin/tests?status=published&limit=100")
  })
})
```

`src/lib/assignment-state.test.ts` (state and day helpers together):

```ts
import { describe, expect, it } from "vitest"
import { levelLabel, stateChip } from "./assignment-state.js"
import { countOf, formatDay, localToday } from "./day.js"

describe("assignment state", () => {
  it("labels the three states and the levels", () => {
    expect(stateChip("done")).toEqual({ tone: "good", label: "Done" })
    expect(stateChip("overdue")).toEqual({ tone: "bad", label: "Overdue" })
    expect(stateChip("not_started")).toEqual({ tone: "", label: "Not started" })
    expect([levelLabel("primary-step-1"), levelLabel("primary-step-2"), levelLabel(null)]).toEqual(["Step 1", "Step 2", "No level"])
  })
})

describe("days", () => {
  it("formats a calendar day and a timestamp without shifting the day, and shows unreadable input as is", () => {
    expect(formatDay("2026-12-03")).toBe("3 Dec 2026")
    expect(formatDay("soon")).toBe("soon")
  })

  it("uses the browser's local day for today", () => {
    expect(localToday(new Date(2026, 11, 2, 23, 30))).toBe("2026-12-02")
  })

  it("counts", () => {
    expect([countOf(1, "quiz", "quizzes"), countOf(0, "quiz", "quizzes"), countOf(2, "learner")]).toEqual(["1 quiz", "0 quizzes", "2 learners"])
  })
})
```

`src/lib/use-resource.test.ts`:

```ts
import { renderHook, waitFor } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { ApiError } from "./api-client.js"
import { useResource } from "./use-resource.js"

const deferred = <T,>() => {
  let resolve: (value: T) => void = () => undefined
  const promise = new Promise<T>((r) => { resolve = r })

  return { promise, resolve }
}

describe("useResource", () => {
  it("loads, then reloads on demand", async () => {
    let n = 0
    const next = (): Promise<number> => {
      n += 1

      return Promise.resolve(n)
    }
    const { result } = renderHook(() => useResource(next, "k"))

    expect(result.current.state).toBe("loading")
    await waitFor(() => expect(result.current.data).toBe(1))
    result.current.reload()
    await waitFor(() => expect(result.current.data).toBe(2))
  })

  it("reports a 404 as missing and anything else as error", async () => {
    const gone = renderHook(() => useResource(() => Promise.reject(new ApiError({ type: "learner_not_found", title: "x", status: 404 })), "a"))
    const broken = renderHook(() => useResource(() => Promise.reject(new Error("boom")), "b"))

    await waitFor(() => expect(gone.result.current.state).toBe("missing"))
    await waitFor(() => expect(broken.result.current.state).toBe("error"))
  })

  it("drops an answer that arrives after the key changed", async () => {
    const slow = deferred<string>()
    const { result, rerender } = renderHook(({ key }) => useResource(() => (key === "old" ? slow.promise : Promise.resolve("new")), key), { initialProps: { key: "old" } })

    rerender({ key: "new" })
    await waitFor(() => expect(result.current.data).toBe("new"))
    slow.resolve("old")
    await Promise.resolve()
    expect(result.current.data).toBe("new")
  })
})
```

`src/components/pieces.test.tsx`:

```tsx
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { AppLink } from "./AppLink.js"
import { AssignPicker } from "./AssignPicker.js"
import { AssignmentRow } from "./AssignmentRow.js"
import { ConfirmSheet } from "./ConfirmSheet.js"
import { LearnerStatusChip } from "./LearnerStatusChip.js"
import { QuizTabs } from "./QuizTabs.js"

afterEach(cleanup)

describe("AppLink", () => {
  it("is a real link, navigates in the app on a plain click, and leaves a modified click to the browser", async () => {
    const { router } = renderWithRouter(<AppLink href="/learners/abc">Mia</AppLink>)
    const link = screen.getByRole("link", { name: "Mia" })

    expect(link).toHaveAttribute("href", "/learners/abc")
    await userEvent.keyboard("{Control>}")
    await userEvent.click(link)
    await userEvent.keyboard("{/Control}")
    expect(router.state.location.pathname).toBe("/")
    await userEvent.click(link)
    await waitFor(() => expect(router.state.location.pathname).toBe("/learners/abc"))
  })
})

describe("LearnerStatusChip", () => {
  it("says Active or Paused", () => {
    const view = render(<LearnerStatusChip disabled={false} />)

    expect(screen.getByText("Active")).toHaveClass("good")
    view.rerender(<LearnerStatusChip disabled />)
    expect(screen.getByText("Paused")).toHaveClass("warn")
  })
})

describe("ConfirmSheet", () => {
  it("shows the question, confirms, and cancels with the Cancel button and with Escape", async () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()

    render(<ConfirmSheet open title="Pause Mia?" text="They are stopped at their next action." confirmLabel="Pause access" danger onConfirm={onConfirm} onCancel={onCancel} />)
    expect(await screen.findByRole("dialog", { name: "Pause Mia?" })).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Pause access" }))
    expect(onConfirm).toHaveBeenCalledOnce()
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }))
    await userEvent.keyboard("{Escape}")
    expect(onCancel).toHaveBeenCalledTimes(2)
  })

  it("disables the confirm button while it is working", async () => {
    render(<ConfirmSheet open title="T" text="x" confirmLabel="Go" busy onConfirm={vi.fn()} onCancel={vi.fn()} />)
    expect(await screen.findByRole("button", { name: "Go" })).toBeDisabled()
  })
})

describe("AssignmentRow", () => {
  const base = { title: "Practice Test 3", href: "/quizzes/q1/access", state: "not_started" as const, dueDate: "2026-12-03", dueInputId: "due-q1", removeLabel: "Unassign Practice Test 3", onDueChange: vi.fn(), onRemove: vi.fn() }

  it("shows the state, the date, and reports a new date, a cleared date as null, and a removal", async () => {
    const onDueChange = vi.fn()
    const onRemove = vi.fn()

    renderWithRouter(<AssignmentRow {...base} onDueChange={onDueChange} onRemove={onRemove} />)
    expect(screen.getByText("Not started")).toBeInTheDocument()

    const date = screen.getByLabelText("Due")

    expect(date).toHaveValue("2026-12-03")
    await userEvent.clear(date)
    expect(onDueChange).toHaveBeenLastCalledWith(null)
    // A controlled date input is changed in one step, as the browser's date picker does.
    fireEvent.change(date, { target: { value: "2026-12-09" } })
    expect(onDueChange).toHaveBeenLastCalledWith("2026-12-09")
    await userEvent.click(screen.getByRole("button", { name: "Unassign Practice Test 3" }))
    expect(onRemove).toHaveBeenCalledOnce()
  })

  it("marks overdue and paused learners, and disables everything while busy", () => {
    renderWithRouter(<AssignmentRow {...base} state="overdue" chips={<span className="chip warn">Paused</span>} disabled />)
    expect(screen.getByText("Overdue")).toHaveClass("bad")
    expect(screen.getByText("Paused")).toBeInTheDocument()
    expect(screen.getByLabelText("Due")).toBeDisabled()
    expect(screen.getByRole("button", { name: "Unassign Practice Test 3" })).toBeDisabled()
  })
})

describe("AssignPicker", () => {
  const rows = [{ id: "a", title: "Mia Tran", sub: "Step 1" }, { id: "b", title: "Leo Tran", sub: "Step 2 · paused" }]

  it("toggles rows, passes the due date, and says what to do when nothing is chosen", async () => {
    const onToggle = vi.fn()
    const onDue = vi.fn()
    const onSubmit = vi.fn()

    render(<AssignPicker legend="Choose" rows={rows} picked={new Set(["a"])} due="" min="2026-12-02" error="Choose at least one." busy={false} submitLabel="Assign" onToggle={onToggle} onDue={onDue} onSubmit={onSubmit} onCancel={vi.fn()} />)
    expect(screen.getByRole("alert")).toHaveTextContent("Choose at least one.")
    expect(screen.getByRole("checkbox", { name: /Mia Tran/ })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: /Leo Tran/ })).not.toBeChecked()
    await userEvent.click(screen.getByRole("checkbox", { name: /Leo Tran/ }))
    expect(onToggle).toHaveBeenCalledWith("b")
    fireEvent.change(screen.getByLabelText("Due date (optional)"), { target: { value: "2026-12-09" } })
    expect(onDue).toHaveBeenLastCalledWith("2026-12-09")
    await userEvent.click(screen.getByRole("button", { name: "Assign" }))
    expect(onSubmit).toHaveBeenCalledOnce()
  })
})

describe("QuizTabs", () => {
  it("links Content and Who sees it, marking the current one", () => {
    renderWithRouter(<QuizTabs testId="q1" current="access" />)
    expect(screen.getByRole("link", { name: "Who sees it" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "Content" })).toHaveAttribute("href", "/quizzes/q1")
  })
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @pp/admin exec vitest run src/lib/learners-api.test.ts src/lib/assignment-state.test.ts src/lib/use-resource.test.ts src/components/pieces.test.tsx`
Expected: FAIL: unresolved imports (`./learners-api.js`, `./AppLink.js`, ...).

- [ ] **Step 3: Implement the lib files**

`src/lib/learners-api.ts`:

```ts
import { apiFetch } from "./api-client.js"

export type Level = "primary-step-1" | "primary-step-2"
export type AssignmentState = "not_started" | "done" | "overdue"
export type Visibility = "everyone" | "assigned"

export interface LearnerSummary {
  id: string
  displayName: string
  email: string
  level: Level | null
  disabled: boolean
  attemptCount: number
  lastAttemptAt: string | null
}
export interface LearnerPage {
  items: LearnerSummary[]
  nextCursor: string | null
}
export interface LearnerAssignment {
  testId: string
  testTitle: string
  dueDate: string | null
  state: AssignmentState
  assignedAt: string
}
export interface AttemptSummary {
  attemptId: string
  testId: string
  testTitle: string
  learnerId: string
  score: number
  maxScore: number
  completedAt: string
}
export interface LearnerDetail extends LearnerSummary {
  createdAt: string
  disabledAt: string | null
  /** The signed-in admin is this learner: pausing is refused. */
  isSelf: boolean
  assignments: LearnerAssignment[]
  attempts: AttemptSummary[]
}
export interface QuizAssignment {
  id: string
  learnerId: string
  learnerName: string
  learnerEmail: string
  learnerDisabled: boolean
  dueDate: string | null
  assignedBy: string
  assignedAt: string
  state: AssignmentState
}
export interface QuizAccess {
  testId: string
  visibility: Visibility
  assignments: QuizAssignment[]
}
export interface QuizSummary {
  id: string
  title: string
  status: "draft" | "published" | "archived"
}
export interface LearnerPatch {
  displayName?: string
  level?: Level | null
  disabled?: boolean
}

export interface LearnersApi {
  list(query: { search: string; cursor: string | null }): Promise<LearnerPage>
  get(id: string): Promise<LearnerDetail>
  update(id: string, patch: LearnerPatch): Promise<LearnerDetail>
  access(testId: string): Promise<QuizAccess>
  setVisibility(testId: string, visibility: Visibility): Promise<{ testId: string; visibility: Visibility }>
  assign(testId: string, learnerId: string, dueDate: string | null): Promise<{ created: boolean }>
  unassign(testId: string, learnerId: string): Promise<unknown>
  publishedQuizzes(): Promise<QuizSummary[]>
  /** Rejects with the API's 404 for a quiz that is not there. */
  quizTitle(testId: string): Promise<string>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** An id from the address bar or a row never reaches a path unless it is a UUID. */
function id(value: string): string {
  if (!UUID.test(value)) {
    throw new Error("Not an id")
  }

  return value
}

const json = (method: string, body?: unknown): RequestInit =>
  body === undefined ? { method } : { method, body: JSON.stringify(body) }

export const learnersApi: LearnersApi = {
  list({ search, cursor }) {
    const query = new URLSearchParams({ limit: "20" })

    if (search.trim() !== "") {
      query.set("search", search.trim())
    }

    if (cursor !== null) {
      query.set("cursor", cursor)
    }

    return apiFetch<LearnerPage>(`/admin/learners?${query}`)
  },
  // `async` so a bad id is a rejected promise, never a throw at the call site.
  get: async (learnerId) => apiFetch<LearnerDetail>(`/admin/learners/${id(learnerId)}`),
  update: async (learnerId, patch) => apiFetch<LearnerDetail>(`/admin/learners/${id(learnerId)}`, json("PATCH", patch)),
  access: async (testId) => apiFetch<QuizAccess>(`/admin/tests/${id(testId)}/assignments`),
  setVisibility: async (testId, visibility) => apiFetch(`/admin/tests/${id(testId)}/visibility`, json("PUT", { visibility })),
  assign: async (testId, learnerId, dueDate) => apiFetch(`/admin/tests/${id(testId)}/assignments/${id(learnerId)}`, json("PUT", { dueDate })),
  unassign: async (testId, learnerId) => apiFetch(`/admin/tests/${id(testId)}/assignments/${id(learnerId)}`, json("DELETE")),
  async publishedQuizzes() {
    const page = await apiFetch<{ items: QuizSummary[] }>("/admin/tests?status=published&limit=100")

    return page.items
  },
  async quizTitle(testId) {
    return (await apiFetch<{ title: string }>(`/admin/tests/${id(testId)}`)).title
  },
}
```


`src/lib/assignment-state.ts`:

```ts
import type { AssignmentState, Level } from "./learners-api.js"

export function stateChip(state: AssignmentState): { tone: "good" | "bad" | ""; label: string } {
  if (state === "done") {
    return { tone: "good", label: "Done" }
  }

  return state === "overdue" ? { tone: "bad", label: "Overdue" } : { tone: "", label: "Not started" }
}

export const LEVELS: ReadonlyArray<{ value: Level; label: string }> = [
  { value: "primary-step-1", label: "Step 1" },
  { value: "primary-step-2", label: "Step 2" },
]

export const levelLabel = (level: Level | null): string => LEVELS.find((l) => l.value === level)?.label ?? "No level"
```

`src/lib/day.ts`:

```ts
/** "3 Dec 2026" from `YYYY-MM-DD` or a timestamp; shown as is when unreadable. */
export function formatDay(value: string): string {
  const day = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)

  if (!day) {
    return value
  }

  // Built from the parts: no time zone can move the day.
  const date = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]))

  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(date)
}

/** The browser's LOCAL calendar day, the "today" a person means. */
export function localToday(now: Date = new Date()): string {
  const two = (n: number): string => String(n).padStart(2, "0")

  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

export const countOf = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
```

`src/lib/use-resource.ts`:

```ts
import { useCallback, useEffect, useRef, useState } from "react"
import { ApiError } from "./api-client.js"

export type ResourceState = "loading" | "ready" | "missing" | "error"

/**
 * Loads `load()` whenever `key` changes. An answer for an older key or an older
 * request is dropped, so a slow response can never overwrite a newer one.
 * 404 is `missing` (a stale link), anything else `error`.
 */
export function useResource<T>(load: () => Promise<T>, key: unknown) {
  const [state, setState] = useState<ResourceState>("loading")
  const [data, setData] = useState<T | null>(null)
  const [round, setRound] = useState(0)
  const latest = useRef(0)
  const loader = useRef(load)
  const lastKey = useRef(key)

  loader.current = load

  useEffect(() => {
    latest.current += 1

    const mine = latest.current
    const keyChanged = lastKey.current !== key

    lastKey.current = key
    // A reload keeps showing what is there; a different key never shows the old one.
    setState((current) => (current === "ready" && !keyChanged ? current : "loading"))
    loader.current().then(
      (value) => {
        if (mine === latest.current) {
          setData(value)
          setState("ready")
        }
      },
      (error: unknown) => {
        if (mine === latest.current) {
          setState(error instanceof ApiError && error.problem.status === 404 ? "missing" : "error")
        }
      },
    )
  }, [key, round])

  const reload = useCallback(() => {
    setRound((n) => n + 1)
  }, [])

  return { state, data, reload, replace: setData }
}
```

`src/lib/auth-console.ts`:

```ts
/** Where invitations and roles live: the same sign-in service the admin app signs in to. */
export function authConsoleUrl(path: string): string {
  const issuer = import.meta.env.VITE_AUTH_ISSUER as string | undefined

  return new URL(path, issuer ?? "https://auth.icovn.me").toString()
}
```

- [ ] **Step 4: Implement the components**

`components/AppLink.tsx`:

```tsx
import { useRouter } from "@tanstack/react-router"
import type { AnchorHTMLAttributes, MouseEvent } from "react"

/**
 * A real link that navigates inside the app on a plain click. Built from a
 * path string, not a typed route, so a screen can link to another plan's
 * route without depending on its generated types.
 */
export function AppLink({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { readonly href: string }) {
  const router = useRouter()

  function handle(event: MouseEvent<HTMLAnchorElement>): void {
    onClick?.(event)

    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return
    }

    event.preventDefault()
    void router.navigate({ href })
  }

  return <a {...rest} href={href} onClick={handle} />
}
```

`components/LearnerStatusChip.tsx`:

```tsx
export function LearnerStatusChip({ disabled }: { readonly disabled: boolean }) {
  return <span className={`chip ${disabled ? "warn" : "good"}`}>{disabled ? "Paused" : "Active"}</span>
}
```

`components/ConfirmSheet.tsx`:

```tsx
import { Sheet } from "./Sheet.js"

export interface ConfirmSheetProps {
  readonly open: boolean
  readonly title: string
  readonly text: string
  readonly confirmLabel: string
  readonly danger?: boolean
  readonly busy?: boolean
  readonly onConfirm: () => void
  readonly onCancel: () => void
}

/** A yes or no question as a sheet. Cancel is first and takes focus, so Enter never confirms by accident. */
export function ConfirmSheet({ open, title, text, confirmLabel, danger = false, busy = false, onConfirm, onCancel }: ConfirmSheetProps) {
  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) { onCancel() } }} title={title}>
      <p>{text}</p>
      <div className="actions">
        <button type="button" className="btn sec" autoFocus onClick={onCancel}>Cancel</button>
        <button type="button" className={danger ? "btn danger" : "btn"} disabled={busy} aria-busy={busy} onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </Sheet>
  )
}
```

`components/AssignmentRow.tsx`:

```tsx
import type { ReactNode } from "react"
import { stateChip } from "../lib/assignment-state.js"
import type { AssignmentState } from "../lib/learners-api.js"
import { AppLink } from "./AppLink.js"
import { Icon } from "./Icon.js"

export interface AssignmentRowProps {
  readonly title: string
  readonly href: string
  readonly state: AssignmentState
  /** Extra chips, e.g. "Paused". */
  readonly chips?: ReactNode
  readonly dueDate: string | null
  readonly dueInputId: string
  /** `null` when the date is cleared: never an empty string. */
  readonly onDueChange: (value: string | null) => void
  readonly removeLabel: string
  readonly onRemove: () => void
  readonly disabled?: boolean
}

export function AssignmentRow({ title, href, state, chips, dueDate, dueInputId, onDueChange, removeLabel, onRemove, disabled = false }: AssignmentRowProps) {
  const chip = stateChip(state)

  return (
    <div className="item noicon">
      <AppLink className="name" href={href}><strong>{title}</strong></AppLink>
      <button type="button" className="iconbtn" aria-label={removeLabel} disabled={disabled} onClick={onRemove}><Icon name="x" /></button>
      <div className="cols">
        <span className={`chip ${chip.tone}`.trim()}>{chip.label}</span>
        {chips}
        <label className="row meta" htmlFor={dueInputId}>
          Due
          <input className="input" type="date" id={dueInputId} style={{ width: "auto" }} value={dueDate ?? ""} disabled={disabled} onChange={(event) => { onDueChange(event.target.value === "" ? null : event.target.value) }} />
        </label>
      </div>
    </div>
  )
}
```

`components/AssignPicker.tsx` (the checkbox list plus the optional date; the state lives in the page):

```tsx
export interface PickRow {
  readonly id: string
  readonly title: string
  readonly sub: string
}

export interface AssignPickerProps {
  readonly legend: string
  readonly rows: readonly PickRow[]
  readonly picked: ReadonlySet<string>
  readonly due: string
  /** The earliest date the picker offers (today). */
  readonly min: string
  readonly error: string
  readonly busy: boolean
  readonly submitLabel: string
  readonly onToggle: (id: string) => void
  readonly onDue: (value: string) => void
  readonly onSubmit: () => void
  readonly onCancel: () => void
}

export function AssignPicker({ legend, rows, picked, due, min, error, busy, submitLabel, onToggle, onDue, onSubmit, onCancel }: AssignPickerProps) {
  return (
    <form className="stack" noValidate onSubmit={(event) => { event.preventDefault(); onSubmit() }}>
      <fieldset className="stack" style={{ gap: 8 }}>
        <legend className="sr">{legend}</legend>
        {rows.map((row) => (
          <label className="pickrow" key={row.id}>
            <input type="checkbox" checked={picked.has(row.id)} onChange={() => { onToggle(row.id) }} />
            <span><strong>{row.title}</strong><br /><span className="meta">{row.sub}</span></span>
          </label>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor="due-new">Due date (optional)</label>
        <input className="input" type="date" id="due-new" name="due" min={min} value={due} onChange={(event) => { onDue(event.target.value) }} />
      </div>
      <p className="err" role="alert">{error}</p>
      <div className="actions">
        <button className="btn sec" type="button" onClick={onCancel}>Cancel</button>
        <button className="btn" type="submit" disabled={busy} aria-busy={busy}>{submitLabel}</button>
      </div>
    </form>
  )
}
```

`components/QuizTabs.tsx`:

```tsx
import { AppLink } from "./AppLink.js"

/** The quiz page's tab strip. Versions arrives with plan 2's quiz screens. */
export function QuizTabs({ testId, current }: { readonly testId: string; readonly current: "content" | "access" }) {
  const tabs = [["content", "Content", `/quizzes/${testId}`], ["access", "Who sees it", `/quizzes/${testId}/access`]] as const

  return (
    <nav className="seg" aria-label="Quiz sections">
      {tabs.map(([key, label, href]) => (
        <AppLink key={key} href={href} aria-current={current === key ? "page" : undefined}>{label}</AppLink>
      ))}
    </nav>
  )
}
```

- [ ] **Step 5: Run to verify they pass**

Run: `pnpm --filter @pp/admin exec vitest run src/lib/learners-api.test.ts src/lib/assignment-state.test.ts src/lib/use-resource.test.ts src/components/pieces.test.tsx`
Expected: PASS. `renderWithRouter` knows `/learners/$learnerId` already; the `AppLink` navigation case needs no more paths.

- [ ] **Step 6: Commit**

```bash
git add packages/admin/src
git commit -m "feat(admin): learner API calls and the shared pieces for assignment screens"
```

---

### Task 2: The learners list and the invite sheet

**Files:**
- Create: `packages/admin/src/components/InviteSheet.tsx`, `packages/admin/src/pages/_shell.learners.index.tsx`
- Modify: `packages/admin/src/lib/nav.ts`
- Test: `packages/admin/src/pages/learners-list.test.tsx`

**Interfaces:**
- Consumes: Task 1.
- Produces: `LearnersScreen({ api?: LearnersApi })`; `InviteSheet({ open, onOpenChange, url, onCopy })`; the route `/learners` (id `/_shell/learners/`); a "Learners" `NAV_ITEMS` entry (`{ to: "/learners", label: "Learners", icon: "users", phone: true }`, placed after Quizzes) if the list has none.

- [ ] **Step 1: Write the failing test** (`src/pages/learners-list.test.tsx`)

```tsx
import { cleanup, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { LearnerPage, LearnerSummary, LearnersApi } from "../lib/learners-api.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { LearnersScreen } from "./_shell.learners.index.js"

const learner = (over: Partial<LearnerSummary> = {}): LearnerSummary => ({ id: "l1", displayName: "Mia Tran", email: "mia@example.com", level: "primary-step-1", disabled: false, attemptCount: 3, lastAttemptAt: "2026-11-25T10:00:00.000Z", ...over })
const page = (items: LearnerSummary[], nextCursor: string | null = null): LearnerPage => ({ items, nextCursor })
const api = (list: LearnersApi["list"]): LearnersApi => ({ list }) as unknown as LearnersApi

afterEach(cleanup)

describe("LearnersScreen", () => {
  it("lists learners with status, level, attempts and last attempt", async () => {
    renderWithRouter(<LearnersScreen api={api(vi.fn().mockResolvedValue(page([learner(), learner({ id: "l3", displayName: "Ana Tran", email: "ana@example.com", disabled: true, level: null, attemptCount: 0, lastAttemptAt: null })])))} />)

    expect(await screen.findByRole("heading", { name: "Learners" })).toBeInTheDocument()
    expect(screen.getByText("A learner appears after their first sign-in.")).toBeInTheDocument()

    const mia = screen.getByRole("link", { name: /Mia Tran/ })

    expect(mia).toHaveAttribute("href", "/learners/l1")
    expect(mia).toHaveTextContent("Active")
    expect(mia).toHaveTextContent("Step 1")
    expect(mia).toHaveTextContent("25 Nov 2026")
    expect(screen.getByRole("link", { name: /Ana Tran/ })).toHaveTextContent("Paused")
    expect(screen.getByRole("link", { name: /Ana Tran/ })).toHaveTextContent("None yet")
  })

  it("searches by name or email, and a slow old answer never overwrites a newer one", async () => {
    let release: (value: LearnerPage) => void = () => undefined
    const list = vi.fn((query: { search: string }) => (query.search === "m" ? new Promise<LearnerPage>((resolve) => { release = resolve }) : Promise.resolve(page(query.search === "" ? [learner(), learner({ id: "l2", displayName: "Leo Tran" })] : [learner({ id: "l2", displayName: "Leo Tran" })]))))

    renderWithRouter(<LearnersScreen api={api(list as LearnersApi["list"])} />)
    await screen.findByRole("link", { name: /Mia Tran/ })
    await userEvent.type(screen.getByRole("searchbox", { name: "Search name or email" }), "m")
    await userEvent.type(screen.getByRole("searchbox", { name: "Search name or email" }), "e")
    await screen.findByText(/Leo Tran/)
    release(page([learner()]))
    await waitFor(() => expect(list).toHaveBeenCalledWith({ search: "me", cursor: null }))
    expect(screen.queryByRole("link", { name: /Mia Tran/ })).toBeNull()
  })

  it("shows the empty state, a retry on failure, and Load more", async () => {
    const empty = renderWithRouter(<LearnersScreen api={api(vi.fn().mockResolvedValue(page([])))} />)

    expect(await screen.findByText("No learners found")).toBeInTheDocument()
    expect(screen.getByText("Learners appear here after their first sign-in.")).toBeInTheDocument()
    empty.unmount()

    const list = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce(page([learner()], "next")).mockResolvedValueOnce(page([learner({ id: "l9", displayName: "Zed" })]))

    renderWithRouter(<LearnersScreen api={api(list)} />)
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }))
    await screen.findByRole("link", { name: /Mia Tran/ })
    await userEvent.click(screen.getByRole("button", { name: "Load more" }))
    expect(await screen.findByRole("link", { name: /Zed/ })).toBeInTheDocument()
    expect(list).toHaveBeenLastCalledWith({ search: "", cursor: "next" })
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull()
  })

  it("explains how to invite someone and links to the sign-in console", async () => {
    renderWithRouter(<LearnersScreen api={api(vi.fn().mockResolvedValue(page([learner()])))} />)
    await userEvent.click(await screen.findByRole("button", { name: "Invite" }))

    expect(await screen.findByRole("dialog", { name: "Invite a learner" })).toBeInTheDocument()
    expect(screen.getByText(/Give them the/)).toHaveTextContent("student")
    expect(screen.getByRole("link", { name: /sign-in console/i })).toHaveAttribute("href", expect.stringContaining("/admin/users/new"))
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/admin exec vitest run src/pages/learners-list.test.tsx`
Expected: FAIL: unresolved import `./_shell.learners.index.js`.

- [ ] **Step 3: Implement**

`components/InviteSheet.tsx`:

```tsx
import { Sheet } from "./Sheet.js"

export interface InviteSheetProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly url: string
  readonly onCopy: () => void
}

/** The prototype's "Invite a learner": accounts and roles stay in the sign-in console. */
export function InviteSheet({ open, onOpenChange, url, onCopy }: InviteSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Invite a learner">
      <p>Accounts and roles are managed in the sign-in console.</p>
      <ol className="stack" style={{ listStyle: "decimal", paddingLeft: 20 }}>
        <li>Create the person there and share the invitation code.</li>
        <li>Give them the <strong>student</strong> role on Quiz.</li>
        <li>Ask them to sign in once. They then appear in this list.</li>
      </ol>
      <div className="card stack">
        <a className="mono break" href={url} target="_blank" rel="noreferrer">Open the sign-in console<span className="sr"> (new tab)</span></a>
        <span className="mono break">{url}</span>
        <button type="button" className="btn sec" onClick={onCopy}>Copy address</button>
      </div>
    </Sheet>
  )
}
```

`pages/_shell.learners.index.tsx`:

```tsx
import { createFileRoute } from "@tanstack/react-router"
import { useEffect, useRef, useState } from "react"
import { AppLink } from "../components/AppLink.js"
import { Icon } from "../components/Icon.js"
import { InviteSheet } from "../components/InviteSheet.js"
import { LearnerStatusChip } from "../components/LearnerStatusChip.js"
import { levelLabel } from "../lib/assignment-state.js"
import { authConsoleUrl } from "../lib/auth-console.js"
import { formatDay } from "../lib/day.js"
import { learnersApi, type LearnerSummary, type LearnersApi } from "../lib/learners-api.js"
import { showToast } from "../lib/toast.js"

type View = "loading" | "ready" | "error"

export function LearnersScreen({ api = learnersApi }: { readonly api?: LearnersApi }) {
  const [term, setTerm] = useState("")
  const [view, setView] = useState<View>("loading")
  const [items, setItems] = useState<LearnerSummary[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const [invite, setInvite] = useState(false)
  const latest = useRef(0)
  const inviteUrl = authConsoleUrl("/admin/users/new")

  function load(search: string, cursor: string | null): void {
    latest.current += 1

    const mine = latest.current

    if (cursor === null) {
      setView("loading")
    } else {
      setMore(true)
    }

    api.list({ search, cursor }).then(
      (page) => {
        // An older answer (a slow response to an earlier keystroke) is dropped.
        if (mine !== latest.current) {
          return
        }

        setItems((current) => (cursor === null ? page.items : [...current, ...page.items]))
        setNext(page.nextCursor)
        setView("ready")
        setMore(false)
      },
      () => {
        if (mine === latest.current) {
          setView("error")
          setMore(false)
        }
      },
    )
  }

  useEffect(() => {
    load(term, null)
  }, [term])

  function copy(): void {
    void globalThis.navigator.clipboard.writeText(inviteUrl).then(() => { showToast("Address copied.") }, () => { showToast("Could not copy. Select the address instead.", "alert") })
  }

  return (
    <div className="wrap stack lg">
      <div className="pagehead">
        <div className="grow">
          <h1 className="title break" tabIndex={-1} data-title>Learners</h1>
          <p className="sub">A learner appears after their first sign-in.</p>
        </div>
        <div className="actions"><button type="button" className="btn" onClick={() => { setInvite(true) }}>Invite</button></div>
      </div>
      <div className="filters">
        <div className="search">
          <label className="sr" htmlFor="learner-search">Search name or email</label>
          <input className="input" type="search" id="learner-search" placeholder="Search name or email" value={term} onChange={(event) => { setTerm(event.target.value) }} />
        </div>
      </div>
      {view === "loading" ? <div className="stack" aria-busy="true" aria-label="Loading learners"><div className="skel" /><div className="skel" /><div className="skel" /></div> : null}
      {view === "error" ? (
        <div className="card empty" role="alert">
          <span className="ticon clay"><Icon name="alert" size="lg" /></span>
          <p className="h2">Could not load learners</p>
          <button type="button" className="btn" onClick={() => { load(term, null) }}>Try again</button>
        </div>
      ) : null}
      {view === "ready" && items.length === 0 ? (
        <div className="card empty"><span className="ticon"><Icon name="users" size="lg" /></span><p className="h2">No learners found</p><p className="sub">Learners appear here after their first sign-in.</p></div>
      ) : null}
      {view === "ready" && items.length > 0 ? (
        <div className="list">
          <div className="item table listhead" aria-hidden="true"><span className="ticon" /><span>Learner</span><span className="cols"><span>Access</span><span>Attempts</span><span>Last attempt</span></span></div>
          {items.map((learner) => (
            <AppLink key={learner.id} className="item table" href={`/learners/${learner.id}`}>
              <span className="avatar" style={{ width: 44, height: 44 }}>{learner.displayName[0] ?? "?"}</span>
              <span className="name"><strong>{learner.displayName}</strong><br /><span className="meta break">{learner.email} · {levelLabel(learner.level)}</span></span>
              <span className="cols">
                <LearnerStatusChip disabled={learner.disabled} />
                <span className="meta">{learner.attemptCount}</span>
                <span className="meta">{learner.lastAttemptAt ? formatDay(learner.lastAttemptAt) : "None yet"}</span>
              </span>
              <span className="end"><Icon name="chev" /></span>
            </AppLink>
          ))}
        </div>
      ) : null}
      {view === "ready" && next !== null ? <button type="button" className="btn sec" disabled={more} aria-busy={more} onClick={() => { load(term, next) }}>Load more</button> : null}
      <InviteSheet open={invite} onOpenChange={setInvite} url={inviteUrl} onCopy={copy} />
    </div>
  )
}

export const Route = createFileRoute("/_shell/learners/")({ component: () => <LearnersScreen /> })
```

(`useEffect` with `load` in its body trips `react-hooks/exhaustive-deps` if that rule is on: move `load` into the effect as an inner function taking the same arguments, or list it in a `useCallback`; the behaviour above is what the test pins.)

`lib/nav.ts`: if `NAV_ITEMS` has no `/learners` entry, add `{ to: "/learners", label: "Learners", icon: "users", phone: true }` after the Quizzes entry (after Overview if Quizzes is not there yet). The "More" sheet and tab bar need nothing else.

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/admin exec vitest run src/pages/learners-list.test.tsx src/components/shell.test.tsx`
Expected: PASS (`shell.test.tsx` re-checks the nav). If part 2 built `_shell.learners.index.tsx` first, this task **replaces** that file (its list had no status and walked pages).

- [ ] **Step 5: Commit**

```bash
git add packages/admin/src
git commit -m "feat(admin): learners list with status, search and the invite sheet"
```

---

### Task 3: The learner page

**Files:**
- Create: `packages/admin/src/pages/_shell.learners.$learnerId.tsx`
- Modify: delete `findAdminLearner` and its test if plan 1b part 2 created them (`grep -rn findAdminLearner packages/admin/src`)
- Test: `packages/admin/src/pages/learner-detail.test.tsx`

**Interfaces:**
- Consumes: Task 1 pieces, `PATCH /api/admin/learners/:id`, `PUT|DELETE` assignment endpoints.
- Produces: `LearnerScreen({ learnerId, api?, online? })`; the route `/learners/$learnerId`. Behaviour: profile form (name required, level), Access card (Pause access with a `ConfirmSheet`, Resume access without one; disabled with the reason when `isSelf`), assigned quizzes with due-date edit, unassign (confirm) and an Assign sheet listing published quizzes not yet assigned, attempts (links to `/results/attempts/:id`, "See all results" to `/results?learnerId=:id`), the sign-in console link. A refused or failed write reloads the learner.

- [ ] **Step 1: Write the failing test** (`src/pages/learner-detail.test.tsx`)

```tsx
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "../lib/api-client.js"
import type { LearnerDetail, LearnersApi, QuizSummary } from "../lib/learners-api.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { LearnerScreen } from "./_shell.learners.$learnerId.js"

const ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const mia = (over: Partial<LearnerDetail> = {}): LearnerDetail => ({
  id: ID, displayName: "Mia Tran", email: "mia@example.com", level: "primary-step-1", disabled: false, attemptCount: 1, lastAttemptAt: "2026-11-25T10:00:00.000Z",
  createdAt: "2026-10-01T10:00:00.000Z", disabledAt: null, isSelf: false,
  assignments: [{ testId: "q1", testTitle: "Practice Test 3", dueDate: "2026-12-03", state: "not_started", assignedAt: "2026-11-20T10:00:00.000Z" }],
  attempts: [{ attemptId: "a1", testId: "q3", testTitle: "Words and Grammar 1", learnerId: ID, score: 1, maxScore: 2, completedAt: "2026-11-25T10:00:00.000Z" }],
  ...over,
})
const quizzes: QuizSummary[] = [{ id: "q1", title: "Practice Test 3", status: "published" }, { id: "q2", title: "Fractions", status: "published" }]

function fakeApi(over: Partial<LearnersApi> = {}) {
  return {
    get: vi.fn().mockResolvedValue(mia()),
    update: vi.fn().mockImplementation((_id: string, patch: object) => Promise.resolve(mia(patch as Partial<LearnerDetail>))),
    assign: vi.fn().mockResolvedValue({ created: true }),
    unassign: vi.fn().mockResolvedValue({ removed: true }),
    publishedQuizzes: vi.fn().mockResolvedValue(quizzes),
    ...over,
  } as unknown as LearnersApi & { get: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn>; assign: ReturnType<typeof vi.fn>; unassign: ReturnType<typeof vi.fn> }
}

const show = (api: LearnersApi, online = true) => renderWithRouter(<LearnerScreen learnerId={ID} api={api} online={online} />)

afterEach(cleanup)

describe("LearnerScreen: reading", () => {
  it("shows who they are, their status, assigned quizzes and attempts", async () => {
    show(fakeApi())

    expect(await screen.findByRole("heading", { name: "Mia Tran" })).toBeInTheDocument()
    expect(screen.getByText("mia@example.com")).toBeInTheDocument()
    expect(screen.getAllByText("Active").length).toBeGreaterThan(0)
    expect(screen.getByRole("link", { name: "Practice Test 3" })).toHaveAttribute("href", "/quizzes/q1/access")
    expect(screen.getByLabelText("Due")).toHaveValue("2026-12-03")
    expect(screen.getByRole("link", { name: /Words and Grammar 1/ })).toHaveAttribute("href", "/results/attempts/a1")
    expect(screen.getByRole("link", { name: "See all results" })).toHaveAttribute("href", `/results?learnerId=${ID}`)
    expect(screen.getByRole("link", { name: /sign-in console/i })).toHaveAttribute("href", expect.stringContaining("/admin/users"))
  })

  it("says so for a learner that is not there, and offers a retry when loading fails", async () => {
    show(fakeApi({ get: vi.fn().mockRejectedValue(new ApiError({ type: "learner_not_found", title: "x", status: 404 })) }))
    expect(await screen.findByText("That learner isn't here")).toBeInTheDocument()
    cleanup()

    const get = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce(mia())

    show(fakeApi({ get }))
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }))
    expect(await screen.findByRole("heading", { name: "Mia Tran" })).toBeInTheDocument()
  })
})

describe("LearnerScreen: access", () => {
  it("pauses only after a confirmation, then shows Paused and Resume access", async () => {
    const api = fakeApi()

    show(api)
    await userEvent.click(await screen.findByRole("button", { name: "Pause access" }))
    expect(await screen.findByRole("dialog", { name: "Pause Mia Tran?" })).toHaveTextContent("They are stopped at their next action. Nothing is deleted.")
    expect(api.update).not.toHaveBeenCalled()
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Pause access" }))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(ID, { disabled: true }))
    expect(await screen.findByRole("button", { name: "Resume access" })).toBeInTheDocument()
    expect(screen.getByText(/Paused\. They cannot open or start anything/)).toBeInTheDocument()
  })

  it("resumes at once, without a question", async () => {
    const api = fakeApi({ get: vi.fn().mockResolvedValue(mia({ disabled: true, disabledAt: "2026-11-30T10:00:00.000Z" })) })

    show(api)
    await userEvent.click(await screen.findByRole("button", { name: "Resume access" }))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(ID, { disabled: false }))
    expect(await screen.findByRole("button", { name: "Pause access" })).toBeInTheDocument()
  })

  it("will not offer to pause the admin's own profile", async () => {
    show(fakeApi({ get: vi.fn().mockResolvedValue(mia({ isSelf: true })) }))

    const button = await screen.findByRole("button", { name: "Pause access" })

    expect(button).toBeDisabled()
    expect(button).toHaveAccessibleDescription("You cannot pause your own profile.")
  })

  it("shows the API's refusal and reloads when the pause is refused", async () => {
    const api = fakeApi({ update: vi.fn().mockRejectedValue(new ApiError({ type: "cannot_disable_self", title: "You cannot pause your own profile.", status: 409 })) })

    show(api)
    await userEvent.click(await screen.findByRole("button", { name: "Pause access" }))
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Pause access" }))
    expect(await screen.findByText("You cannot pause your own profile.")).toBeInTheDocument()
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))
  })

  it("changes nothing while offline", async () => {
    const api = fakeApi()

    show(api, false)
    await userEvent.click(await screen.findByRole("button", { name: "Pause access" }))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(api.update).not.toHaveBeenCalled()
  })
})

describe("LearnerScreen: profile and assignments", () => {
  it("saves a name and a level, and refuses a blank name before sending", async () => {
    const api = fakeApi()

    show(api)

    const name = await screen.findByLabelText("Name")

    await userEvent.clear(name)
    await userEvent.click(screen.getByRole("button", { name: "Save profile" }))
    expect(screen.getByText("Enter a name.")).toBeInTheDocument()
    expect(name).toHaveAttribute("aria-invalid", "true")
    expect(api.update).not.toHaveBeenCalled()
    await userEvent.type(name, "Mia T")
    await userEvent.selectOptions(screen.getByLabelText("Level"), "primary-step-2")
    await userEvent.click(screen.getByRole("button", { name: "Save profile" }))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith(ID, { displayName: "Mia T", level: "primary-step-2" }))
  })

  it("moves a due date, and clears it with null", async () => {
    const api = fakeApi()

    show(api)

    const due = await screen.findByLabelText("Due")

    await userEvent.clear(due)
    await waitFor(() => expect(api.assign).toHaveBeenCalledWith("q1", ID, null))
  })

  it("unassigns after a confirmation that names the learner", async () => {
    const api = fakeApi()

    show(api)
    await userEvent.click(await screen.findByRole("button", { name: "Unassign Practice Test 3" }))
    expect(await screen.findByRole("dialog", { name: "Unassign Practice Test 3?" })).toBeInTheDocument()
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Unassign" }))
    await waitFor(() => expect(api.unassign).toHaveBeenCalledWith("q1", ID))
  })

  it("assigns the quizzes that are chosen, with an optional date, and offers only unassigned ones", async () => {
    const api = fakeApi()

    show(api)
    await userEvent.click(await screen.findByRole("button", { name: "Assign" }))

    const dialog = await screen.findByRole("dialog", { name: "Assign quizzes" })

    expect(within(dialog).queryByRole("checkbox", { name: /Practice Test 3/ })).toBeNull()
    await userEvent.click(within(dialog).getByRole("button", { name: "Assign" }))
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Choose at least one.")
    await userEvent.click(within(dialog).getByRole("checkbox", { name: /Fractions/ }))
    fireEvent.change(within(dialog).getByLabelText("Due date (optional)"), { target: { value: "2026-12-20" } })
    await userEvent.click(within(dialog).getByRole("button", { name: "Assign" }))
    await waitFor(() => expect(api.assign).toHaveBeenCalledWith("q2", ID, "2026-12-20"))
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/admin exec vitest run src/pages/learner-detail.test.tsx`
Expected: FAIL: unresolved import `./_shell.learners.$learnerId.js`.

- [ ] **Step 3: Implement** `pages/_shell.learners.$learnerId.tsx`

```tsx
import { createFileRoute } from "@tanstack/react-router"
import { useState, type FormEvent } from "react"
import { AppLink } from "../components/AppLink.js"
import { AssignPicker } from "../components/AssignPicker.js"
import { AssignmentRow } from "../components/AssignmentRow.js"
import { ConfirmSheet } from "../components/ConfirmSheet.js"
import { LearnerStatusChip } from "../components/LearnerStatusChip.js"
import { Sheet } from "../components/Sheet.js"
import { LEVELS, levelLabel } from "../lib/assignment-state.js"
import { authConsoleUrl } from "../lib/auth-console.js"
import { ApiError } from "../lib/api-client.js"
import { formatDay, localToday } from "../lib/day.js"
import { learnersApi, type Level, type LearnerDetail, type LearnersApi, type QuizSummary } from "../lib/learners-api.js"
import { useOnline } from "../lib/network.js"
import { showToast } from "../lib/toast.js"
import { useResource } from "../lib/use-resource.js"

const OFFLINE = "You're offline. Nothing was changed."

/** What the API said, or a plain sentence: never a stack or a token. */
const reasonOf = (error: unknown): string => (error instanceof ApiError ? error.problem.title : "Something went wrong. Nothing was changed.")

export function LearnerScreen({ learnerId, api = learnersApi, online }: { readonly learnerId: string; readonly api?: LearnersApi; readonly online?: boolean }) {
  const browserOnline = useOnline()
  const isOnline = online ?? browserOnline
  const { state, data, reload, replace } = useResource(() => api.get(learnerId), learnerId)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState("")
  const [confirm, setConfirm] = useState<"pause" | { testId: string; title: string } | null>(null)
  const [assigning, setAssigning] = useState(false)

  if (state === "loading") {
    return <div className="wrap stack lg" aria-busy="true" aria-label="Loading learner"><div className="skel" /><div className="skel" /></div>
  }

  if (state === "missing") {
    return <div className="wrap stack lg"><div className="card empty"><p className="h2" tabIndex={-1} data-title>That learner isn&apos;t here</p><AppLink className="btn sec" href="/learners">Back to learners</AppLink></div></div>
  }

  if (state === "error" || data === null) {
    return <div className="wrap stack lg"><div className="card empty" role="alert"><p className="h2">Could not load this learner</p><button type="button" className="btn" onClick={reload}>Try again</button></div></div>
  }

  const learner: LearnerDetail = data

  /** One write: blocked offline, one at a time, and the page is re-read if it fails so it never shows what the server does not hold. */
  async function write(action: () => Promise<LearnerDetail | void>, done: string): Promise<boolean> {
    if (!isOnline) {
      showToast(OFFLINE, "wifioff")

      return false
    }

    setBusy(true)
    setProblem("")

    try {
      const next = await action()

      if (next) {
        replace(next)
      } else {
        reload()
      }

      showToast(done)

      return true
    } catch (error) {
      setProblem(reasonOf(error))
      reload()

      return false
    } finally {
      setBusy(false)
    }
  }

  function pauseOrResume(): void {
    if (!isOnline) {
      showToast(OFFLINE, "wifioff")
    } else if (learner.disabled) {
      void write(() => api.update(learner.id, { disabled: false }), `${learner.displayName} can practise again.`)
    } else {
      setConfirm("pause")
    }
  }

  async function confirmed(): Promise<void> {
    const target = confirm

    // The sheet closes either way: a refusal is shown on the page, not behind it.
    if (target === "pause") {
      await write(() => api.update(learner.id, { disabled: true }), "Access paused.")
    } else if (target) {
      await write(() => api.unassign(target.testId, learner.id).then(() => undefined), "Unassigned.")
    }

    setConfirm(null)
  }

  const consoleUrl = authConsoleUrl("/admin/users")

  return (
    <div className="wrap stack lg">
      <div className="stack">
        <div className="pagehead"><div className="grow"><h1 className="title break" tabIndex={-1} data-title>{learner.displayName}</h1><p className="sub"><span className="break">{learner.email}</span></p></div></div>
        <div className="chips"><LearnerStatusChip disabled={learner.disabled} /><span className="chip">{levelLabel(learner.level)}</span></div>
      </div>
      {problem !== "" ? <p className="notice bad" role="alert">{problem}</p> : null}
      <div className="columns">
        <div className="stack lg">
          <section className="stack">
            <div className="row"><h2 className="h2 grow">Assigned quizzes</h2><button type="button" className="btn sec" onClick={() => { setAssigning(true) }}>Assign</button></div>
            {learner.assignments.length === 0 ? (
              <div className="card empty"><p className="h2">Nothing assigned</p><p className="sub">They still see quizzes that are open to everyone.</p></div>
            ) : (
              <div className="list">
                {learner.assignments.map((a) => (
                  <AssignmentRow
                    key={a.testId}
                    title={a.testTitle}
                    href={`/quizzes/${a.testId}/access`}
                    state={a.state}
                    dueDate={a.dueDate}
                    dueInputId={`due-${a.testId}`}
                    disabled={busy}
                    removeLabel={`Unassign ${a.testTitle}`}
                    onRemove={() => { setConfirm({ testId: a.testId, title: a.testTitle }) }}
                    onDueChange={(value) => { void write(() => api.assign(a.testId, learner.id, value).then(() => api.get(learner.id)), "Due date saved.") }}
                  />
                ))}
              </div>
            )}
          </section>
          <section className="stack">
            <div className="row"><h2 className="h2 grow">Attempts</h2><AppLink className="btn sec" href={`/results?learnerId=${learner.id}`}>See all results</AppLink></div>
            {learner.attempts.length === 0 ? (
              <div className="card empty"><p className="h2">No attempts yet</p></div>
            ) : (
              <div className="list">
                {learner.attempts.map((a) => (
                  <AppLink key={a.attemptId} className="item noicon" href={`/results/attempts/${a.attemptId}`}>
                    <span className="name"><strong>{a.testTitle}</strong><br /><span className="meta">{formatDay(a.completedAt)}</span></span>
                    <strong className="end">{a.score} / {a.maxScore}</strong>
                  </AppLink>
                ))}
              </div>
            )}
          </section>
        </div>
        <div className="stack lg">
          <ProfileCard learner={learner} busy={busy} onSave={(patch) => { void write(() => api.update(learner.id, patch), "Profile saved.") }} />
          <div className="card stack">
            <h2 className="h2">Access</h2>
            <p>{learner.disabled ? "Paused. They cannot open or start anything. Work saved on their device is kept and sent after you resume." : "Active. They can sign in and practise."}</p>
            <button type="button" className={learner.disabled ? "btn" : "btn danger sec"} disabled={busy || learner.isSelf} aria-describedby={learner.isSelf ? "self-why" : undefined} onClick={pauseOrResume}>
              {learner.disabled ? "Resume access" : "Pause access"}
            </button>
            {learner.isSelf ? <p className="reason" id="self-why">You cannot pause your own profile.</p> : null}
            <p className="hint">Roles are managed in the <a href={consoleUrl} target="_blank" rel="noreferrer">sign-in console</a>. A role change can take up to 8 hours.</p>
          </div>
        </div>
      </div>
      <ConfirmSheet
        open={confirm !== null}
        busy={busy}
        danger
        title={confirm === "pause" ? `Pause ${learner.displayName}?` : `Unassign ${confirm?.title ?? ""}?`}
        text={confirm === "pause" ? "They are stopped at their next action. Nothing is deleted." : "The quiz leaves their library if it is for assigned learners only. An attempt in progress can still finish, and past results stay."}
        confirmLabel={confirm === "pause" ? "Pause access" : "Unassign"}
        onConfirm={() => { void confirmed() }}
        onCancel={() => { setConfirm(null) }}
      />
      <AssignQuizzes open={assigning} api={api} learner={learner} busy={busy} onClose={() => { setAssigning(false) }} onAssign={async (quizzes, due) => {
        await write(async () => { for (const quiz of quizzes) { await api.assign(quiz.id, learner.id, due) } return api.get(learner.id) }, `Assigned ${quizzes.length} ${quizzes.length === 1 ? "quiz" : "quizzes"}.`)
        setAssigning(false)
      }} />
    </div>
  )
}

function ProfileCard({ learner, busy, onSave }: { readonly learner: LearnerDetail; readonly busy: boolean; readonly onSave: (patch: { displayName: string; level: Level | null }) => void }) {
  const [name, setName] = useState(learner.displayName)
  const [level, setLevel] = useState<Level | "">(learner.level ?? "")
  const [error, setError] = useState("")

  function submit(event: FormEvent): void {
    event.preventDefault()

    if (name.trim() === "") {
      setError("Enter a name.")

      return
    }

    setError("")
    onSave({ displayName: name.trim(), level: level === "" ? null : level })
  }

  return (
    <form className="card stack" noValidate onSubmit={submit}>
      <h2 className="h2">Profile</h2>
      <div className="field">
        <label htmlFor="p-name">Name</label>
        <input className="input" id="p-name" name="name" value={name} aria-invalid={error !== "" ? "true" : undefined} aria-describedby="p-err" onChange={(event) => { setName(event.target.value) }} />
        <p className="err" id="p-err" role="alert">{error}</p>
      </div>
      <div className="field">
        <label htmlFor="p-level">Level</label>
        <select className="input" id="p-level" value={level} onChange={(event) => { setLevel(event.target.value as Level | "") }}>
          <option value="">No level</option>
          {LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
        </select>
      </div>
      <div className="actions"><button className="btn" type="submit" disabled={busy}>Save profile</button></div>
    </form>
  )
}

function AssignQuizzes({ open, api, learner, busy, onClose, onAssign }: { readonly open: boolean; readonly api: LearnersApi; readonly learner: LearnerDetail; readonly busy: boolean; readonly onClose: () => void; readonly onAssign: (quizzes: QuizSummary[], due: string | null) => Promise<void> }) {
  const { state, data } = useResource(() => (open ? api.publishedQuizzes() : Promise.resolve([] as QuizSummary[])), open)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [due, setDue] = useState("")
  const [error, setError] = useState("")
  const assigned = new Set(learner.assignments.map((a) => a.testId))
  const rows = (data ?? []).filter((q) => !assigned.has(q.id))

  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) { onClose() } }} title="Assign quizzes">
      {state !== "ready" ? <p aria-busy={state === "loading"}>{state === "error" ? "Could not load the quizzes." : "Loading…"}</p> : null}
      {state === "ready" && rows.length === 0 ? <p>All published quizzes are already assigned.</p> : null}
      {state === "ready" && rows.length > 0 ? (
        <AssignPicker
          legend="Choose quizzes"
          rows={rows.map((q) => ({ id: q.id, title: q.title, sub: "Published" }))}
          picked={picked}
          due={due}
          min={localToday()}
          error={error}
          busy={busy}
          submitLabel="Assign"
          onToggle={(id) => { setPicked((current) => { const next = new Set(current); if (!next.delete(id)) { next.add(id) } return next }) }}
          onDue={setDue}
          onCancel={onClose}
          onSubmit={() => {
            if (picked.size === 0) {
              setError("Choose at least one.")

              return
            }

            setError("")
            void onAssign(rows.filter((q) => picked.has(q.id)), due === "" ? null : due)
          }}
        />
      ) : null}
    </Sheet>
  )
}

export const Route = createFileRoute("/_shell/learners/$learnerId")({
  component: function LearnerRoute() {
    const { learnerId } = Route.useParams()

    return <LearnerScreen learnerId={learnerId} />
  },
})
```

Delete the `findAdminLearner` helper and its test now if plan 1b part 2 created them: `grep -rln findAdminLearner packages/admin/src` and `git rm` the test; remove the function and its import from the old learner page (which this file replaces).

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/admin exec vitest run src/pages/learner-detail.test.tsx`
Expected: PASS. The unassign confirmation title is `Unassign Practice Test 3?` here (the page is about a learner, so the dialog names the quiz); the prototype's "Unassign {learner}?" appears on the quiz page (Task 4). If `react-hooks/exhaustive-deps` is on and complains about `useResource`'s load callbacks, they are intentionally keyed by the second argument.

- [ ] **Step 5: Commit**

```bash
git add packages/admin/src
git commit -m "feat(admin): learner page, profile, pause or resume access, assignments and attempts"
```

---

### Task 4: "Who sees it" on the quiz

**Files:**
- Create: `packages/admin/src/pages/_shell.quizzes_.$testId.access.tsx`
- Modify: the quiz detail page if it exists (`packages/admin/src/pages/_shell.quizzes.$testId.tsx`)
- Test: `packages/admin/src/pages/quiz-access.test.tsx`

**Interfaces:**
- Consumes: Task 1, `GET /admin/tests/:id` (title), `GET|PUT /admin/tests/:id/...`.
- Produces: `QuizAccessScreen({ testId, api?, online? })`; the route `/quizzes/$testId/access` (a sibling, not a child, of the quiz detail route). Behaviour: `QuizTabs`, visibility radios (immediate save with the prototype toasts), "Assigned learners" or "Due dates" list with state chips, a Paused chip, due-date edit, unassign (confirm), an "Assign learners" sheet (learners not yet assigned, paused ones tagged), the hint, a "See results" link to `/results?testId=:id`.

- [ ] **Step 1: Write the failing test** (`src/pages/quiz-access.test.tsx`)

```tsx
import { cleanup, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "../lib/api-client.js"
import type { LearnerSummary, LearnersApi, QuizAccess } from "../lib/learners-api.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { QuizAccessScreen } from "./_shell.quizzes_.$testId.access.js"

const T = "9b2f8f36-1c1f-4f6b-8d0e-5f2f7a1a1a11"
const row = (over: object = {}) => ({ id: "as1", learnerId: "l1", learnerName: "Mia Tran", learnerEmail: "mia@example.com", learnerDisabled: false, dueDate: "2026-12-03", assignedBy: "oidc|admin", assignedAt: "2026-11-20T10:00:00.000Z", state: "not_started", ...over })
const access = (over: Partial<QuizAccess> = {}): QuizAccess => ({ testId: T, visibility: "assigned", assignments: [row() as QuizAccess["assignments"][number]], ...over })
const learnerList: LearnerSummary[] = [
  { id: "l1", displayName: "Mia Tran", email: "mia@example.com", level: "primary-step-1", disabled: false, attemptCount: 0, lastAttemptAt: null },
  { id: "l2", displayName: "Leo Tran", email: "leo@example.com", level: "primary-step-2", disabled: false, attemptCount: 0, lastAttemptAt: null },
  { id: "l3", displayName: "Ana Tran", email: "ana@example.com", level: "primary-step-1", disabled: true, attemptCount: 0, lastAttemptAt: null },
]

function fakeApi(over: Partial<LearnersApi> = {}) {
  return {
    access: vi.fn().mockResolvedValue(access()),
    quizTitle: vi.fn().mockResolvedValue("Practice Test 3"),
    setVisibility: vi.fn().mockResolvedValue({ testId: T, visibility: "everyone" }),
    assign: vi.fn().mockResolvedValue({ created: true }),
    unassign: vi.fn().mockResolvedValue({ removed: true }),
    list: vi.fn().mockResolvedValue({ items: learnerList, nextCursor: null }),
    ...over,
  } as unknown as LearnersApi & Record<"access" | "setVisibility" | "assign" | "unassign" | "list", ReturnType<typeof vi.fn>>
}

const show = (api: LearnersApi, online = true) => renderWithRouter(<QuizAccessScreen testId={T} api={api} online={online} />)

afterEach(cleanup)

describe("QuizAccessScreen", () => {
  it("shows the tabs, the visibility choice and who is assigned, with their state and date", async () => {
    show(fakeApi({ access: vi.fn().mockResolvedValue(access({ assignments: [row({ state: "overdue", learnerDisabled: true }) as QuizAccess["assignments"][number]] })) }))

    expect(await screen.findByRole("heading", { name: "Practice Test 3" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Who sees it" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("radio", { name: /Only assigned learners/ })).toBeChecked()
    expect(screen.getByRole("heading", { name: "Assigned learners" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Mia Tran" })).toHaveAttribute("href", "/learners/l1")
    expect(screen.getByText("Overdue")).toBeInTheDocument()
    expect(screen.getByText("Paused")).toBeInTheDocument()
    expect(screen.getByLabelText("Due")).toHaveValue("2026-12-03")
    expect(screen.getByText("A due date is shown to the learner. It never blocks them.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "See results" })).toHaveAttribute("href", `/results?testId=${T}`)
  })

  it("switches visibility straight away and says what it now means", async () => {
    const api = fakeApi()

    show(api)
    await userEvent.click(await screen.findByRole("radio", { name: /Everyone/ }))
    await waitFor(() => expect(api.setVisibility).toHaveBeenCalledWith(T, "everyone"))
    expect(await screen.findByRole("heading", { name: "Due dates" })).toBeInTheDocument()
  })

  it("asks before unassigning, and word the question by who can see the quiz", async () => {
    const api = fakeApi()

    show(api)
    await userEvent.click(await screen.findByRole("button", { name: "Unassign Mia Tran" }))

    const dialog = await screen.findByRole("dialog", { name: "Unassign Mia Tran?" })

    expect(dialog).toHaveTextContent("The quiz leaves their library. An attempt in progress can still finish, and past results stay.")
    await userEvent.click(within(dialog).getByRole("button", { name: "Unassign" }))
    await waitFor(() => expect(api.unassign).toHaveBeenCalledWith(T, "l1"))
  })

  it("says the date is removed (not the quiz) when the quiz is open to everyone", async () => {
    show(fakeApi({ access: vi.fn().mockResolvedValue(access({ visibility: "everyone" })) }))
    await userEvent.click(await screen.findByRole("button", { name: "Unassign Mia Tran" }))
    expect(await screen.findByRole("dialog")).toHaveTextContent("The due date is removed.")
  })

  it("offers only learners who are not assigned yet, tags a paused one, and assigns with an optional date", async () => {
    const api = fakeApi()

    show(api)
    await userEvent.click(await screen.findByRole("button", { name: "Assign" }))

    const dialog = await screen.findByRole("dialog", { name: "Assign learners" })

    expect(within(dialog).queryByRole("checkbox", { name: /Mia Tran/ })).toBeNull()
    expect(within(dialog).getByRole("checkbox", { name: /Ana Tran/ })).toHaveAccessibleName(/paused/)
    await userEvent.click(within(dialog).getByRole("button", { name: "Assign" }))
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Choose at least one.")
    await userEvent.click(within(dialog).getByRole("checkbox", { name: /Leo Tran/ }))
    await userEvent.click(within(dialog).getByRole("button", { name: "Assign" }))
    await waitFor(() => expect(api.assign).toHaveBeenCalledWith(T, "l2", null))
  })

  it("moves a due date and clears it with null", async () => {
    const api = fakeApi()

    show(api)
    await userEvent.clear(await screen.findByLabelText("Due"))
    await waitFor(() => expect(api.assign).toHaveBeenCalledWith(T, "l1", null))
  })

  it("shows nobody-assigned copy that depends on the visibility", async () => {
    show(fakeApi({ access: vi.fn().mockResolvedValue(access({ assignments: [] })) }))
    expect(await screen.findByText("Nobody is assigned")).toBeInTheDocument()
    expect(screen.getByText("No learner can see this quiz yet.")).toBeInTheDocument()
  })

  it("reports a quiz that is not there, a failed write by reloading, and an offline write by changing nothing", async () => {
    show(fakeApi({ quizTitle: vi.fn().mockRejectedValue(new ApiError({ type: "test_not_found", title: "x", status: 404 })), access: vi.fn().mockRejectedValue(new ApiError({ type: "test_not_found", title: "x", status: 404 })) }))
    expect(await screen.findByText("That quiz isn't here")).toBeInTheDocument()
    cleanup()

    const failing = fakeApi({ setVisibility: vi.fn().mockRejectedValue(new ApiError({ type: "test_not_found", title: "No such test exists.", status: 404 })) })

    show(failing)
    await userEvent.click(await screen.findByRole("radio", { name: /Everyone/ }))
    expect(await screen.findByRole("alert")).toHaveTextContent("No such test exists.")
    await waitFor(() => expect(failing.access).toHaveBeenCalledTimes(2))
    cleanup()

    const offline = fakeApi()

    show(offline, false)
    await userEvent.click(await screen.findByRole("radio", { name: /Everyone/ }))
    expect(offline.setVisibility).not.toHaveBeenCalled()
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/admin exec vitest run src/pages/quiz-access.test.tsx`
Expected: FAIL: unresolved import `./_shell.quizzes_.$testId.access.js`.

- [ ] **Step 3: Implement** `pages/_shell.quizzes_.$testId.access.tsx`

```tsx
import { createFileRoute } from "@tanstack/react-router"
import { useState } from "react"
import { AppLink } from "../components/AppLink.js"
import { AssignPicker } from "../components/AssignPicker.js"
import { AssignmentRow } from "../components/AssignmentRow.js"
import { ConfirmSheet } from "../components/ConfirmSheet.js"
import { QuizTabs } from "../components/QuizTabs.js"
import { Sheet } from "../components/Sheet.js"
import { ApiError } from "../lib/api-client.js"
import { localToday } from "../lib/day.js"
import { learnersApi, type LearnerSummary, type LearnersApi, type QuizAccess, type Visibility } from "../lib/learners-api.js"
import { useOnline } from "../lib/network.js"
import { showToast } from "../lib/toast.js"
import { useResource } from "../lib/use-resource.js"
import { levelLabel } from "../lib/assignment-state.js"

const OFFLINE = "You're offline. Nothing was changed."
const reasonOf = (error: unknown): string => (error instanceof ApiError ? error.problem.title : "Something went wrong. Nothing was changed.")

const CHOICES: ReadonlyArray<[Visibility, string, string]> = [
  ["everyone", "Everyone", "All learners with access see it in their library."],
  ["assigned", "Only assigned learners", "Hidden from everyone else."],
]

export function QuizAccessScreen({ testId, api = learnersApi, online }: { readonly testId: string; readonly api?: LearnersApi; readonly online?: boolean }) {
  const browserOnline = useOnline()
  const isOnline = online ?? browserOnline
  const title = useResource(() => api.quizTitle(testId), testId)
  const { state, data, reload, replace } = useResource(() => api.access(testId), testId)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState("")
  const [removing, setRemoving] = useState<{ learnerId: string; name: string } | null>(null)
  const [assigning, setAssigning] = useState(false)

  if (state === "loading" || title.state === "loading") {
    return <div className="wrap stack lg" aria-busy="true" aria-label="Loading quiz"><div className="skel" /><div className="skel" /></div>
  }

  if (state === "missing" || title.state === "missing") {
    return <div className="wrap stack lg"><div className="card empty"><p className="h2" tabIndex={-1} data-title>That quiz isn&apos;t here</p><AppLink className="btn sec" href="/quizzes">Back to quizzes</AppLink></div></div>
  }

  if (state === "error" || data === null || title.data === null) {
    return <div className="wrap stack lg"><div className="card empty" role="alert"><p className="h2">Could not load this quiz</p><button type="button" className="btn" onClick={() => { reload(); title.reload() }}>Try again</button></div></div>
  }

  const access: QuizAccess = data

  /** One write at a time, never offline; a failed write re-reads the page so it shows only what the server holds. */
  async function write(action: () => Promise<unknown>, done: string, next?: (current: QuizAccess) => QuizAccess): Promise<boolean> {
    if (!isOnline) {
      showToast(OFFLINE, "wifioff")

      return false
    }

    setBusy(true)
    setProblem("")

    try {
      await action()

      if (next) {
        replace(next(access))
      } else {
        reload()
      }

      showToast(done)

      return true
    } catch (error) {
      setProblem(reasonOf(error))
      reload()

      return false
    } finally {
      setBusy(false)
    }
  }

  const assigned = access.visibility === "assigned"
  const taken = new Set(access.assignments.map((a) => a.learnerId))

  return (
    <div className="wrap stack lg">
      <div className="pagehead">
        <div className="grow"><h1 className="title break" tabIndex={-1} data-title>{title.data}</h1></div>
        <div className="actions"><AppLink className="btn sec" href={`/results?testId=${testId}`}>See results</AppLink></div>
      </div>
      <QuizTabs testId={testId} current="access" />
      {problem !== "" ? <p className="notice bad" role="alert">{problem}</p> : null}
      <fieldset className="card stack" disabled={busy}>
        <legend className="sr">Who sees this quiz</legend>
        <h2 className="h2">Who sees this quiz</h2>
        {CHOICES.map(([value, label, text]) => (
          <label className="pickrow" key={value}>
            <input type="radio" name="vis" value={value} checked={access.visibility === value} onChange={() => {
              void write(() => api.setVisibility(testId, value), value === "everyone" ? "Everyone can see it now." : "Only assigned learners can see it.", (current) => ({ ...current, visibility: value }))
            }} />
            <span><strong>{label}</strong><br /><span className="meta">{text}</span></span>
          </label>
        ))}
      </fieldset>
      <div className="row">
        <h2 className="h2 grow">{assigned ? "Assigned learners" : "Due dates"}</h2>
        <button type="button" className="btn sec" onClick={() => { setAssigning(true) }}>Assign</button>
      </div>
      {access.assignments.length === 0 ? (
        <div className="card empty"><p className="h2">Nobody is assigned</p><p className="sub">{assigned ? "No learner can see this quiz yet." : "Assign a learner to give them a due date."}</p></div>
      ) : (
        <div className="list">
          {access.assignments.map((a) => (
            <AssignmentRow
              key={a.id}
              title={a.learnerName}
              href={`/learners/${a.learnerId}`}
              state={a.state}
              chips={a.learnerDisabled ? <span className="chip warn">Paused</span> : null}
              dueDate={a.dueDate}
              dueInputId={`due-${a.learnerId}`}
              disabled={busy}
              removeLabel={`Unassign ${a.learnerName}`}
              onRemove={() => { setRemoving({ learnerId: a.learnerId, name: a.learnerName }) }}
              onDueChange={(value) => { void write(() => api.assign(testId, a.learnerId, value), "Due date saved.") }}
            />
          ))}
        </div>
      )}
      <p className="hint">A due date is shown to the learner. It never blocks them.</p>
      <ConfirmSheet
        open={removing !== null}
        busy={busy}
        danger
        title={`Unassign ${removing?.name ?? ""}?`}
        text={assigned ? "The quiz leaves their library. An attempt in progress can still finish, and past results stay." : "The due date is removed."}
        confirmLabel="Unassign"
        onCancel={() => { setRemoving(null) }}
        onConfirm={() => {
          const target = removing

          if (target) {
            void write(() => api.unassign(testId, target.learnerId), "Unassigned.").then(() => { setRemoving(null) })
          }
        }}
      />
      <AssignLearners open={assigning} api={api} taken={taken} busy={busy} onClose={() => { setAssigning(false) }} onAssign={async (learners, due) => {
        await write(async () => { for (const learner of learners) { await api.assign(testId, learner.id, due) } }, `Assigned ${learners.length} ${learners.length === 1 ? "learner" : "learners"}.`)
        setAssigning(false)
      }} />
    </div>
  )
}

function AssignLearners({ open, api, taken, busy, onClose, onAssign }: { readonly open: boolean; readonly api: LearnersApi; readonly taken: ReadonlySet<string>; readonly busy: boolean; readonly onClose: () => void; readonly onAssign: (learners: LearnerSummary[], due: string | null) => Promise<void> }) {
  const { state, data } = useResource(() => (open ? api.list({ search: "", cursor: null }).then((page) => page.items) : Promise.resolve([] as LearnerSummary[])), open)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [due, setDue] = useState("")
  const [error, setError] = useState("")
  const rows = (data ?? []).filter((l) => !taken.has(l.id))

  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) { onClose() } }} title="Assign learners">
      {state !== "ready" ? <p aria-busy={state === "loading"}>{state === "error" ? "Could not load the learners." : "Loading…"}</p> : null}
      {state === "ready" && rows.length === 0 ? <p>Every learner is already assigned.</p> : null}
      {state === "ready" && rows.length > 0 ? (
        <AssignPicker
          legend="Choose learners"
          rows={rows.map((l) => ({ id: l.id, title: l.displayName, sub: `${levelLabel(l.level)}${l.disabled ? " · paused" : ""}` }))}
          picked={picked}
          due={due}
          min={localToday()}
          error={error}
          busy={busy}
          submitLabel="Assign"
          onToggle={(id) => { setPicked((current) => { const next = new Set(current); if (!next.delete(id)) { next.add(id) } return next }) }}
          onDue={setDue}
          onCancel={onClose}
          onSubmit={() => {
            if (picked.size === 0) {
              setError("Choose at least one.")

              return
            }

            setError("")
            void onAssign(rows.filter((l) => picked.has(l.id)), due === "" ? null : due)
          }}
        />
      ) : null}
    </Sheet>
  )
}

export const Route = createFileRoute("/_shell/quizzes_/$testId/access")({
  component: function QuizAccessRoute() {
    const { testId } = Route.useParams()

    return <QuizAccessScreen testId={testId} />
  },
})
```

If plan 2's quiz detail page exists, give it the tab strip: `ls packages/admin/src/pages/_shell.quizzes.\$testId.tsx` then, in that file, import `QuizTabs` from `../components/QuizTabs.js` and render `<QuizTabs testId={testId} current="content" />` directly under its page header (before the editor). If the file does not exist yet, record in the hand-off that plan 2's quiz screens must render `QuizTabs`.

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/admin exec vitest run src/pages/quiz-access.test.tsx src/components/pieces.test.tsx`
Expected: PASS. A paused learner's checkbox label reads "Ana Tran Step 1 · paused" (the `sub` is inside the label), which is what the `/paused/` accessible-name assertion pins.

- [ ] **Step 5: Commit**

```bash
git add packages/admin/src
git commit -m "feat(admin): Who sees it on the quiz, visibility, assignments and due dates"
```

---

### Task 5: Route tree, test helper paths, and the gate

**Files:**
- Modify: `packages/admin/src/test/renderWithRouter.tsx`, `packages/admin/src/route.gen.ts` (generated)

- [ ] **Step 1: Teach the test router the new paths**

In `src/test/renderWithRouter.tsx` add `"/quizzes/$testId/access"` (and `"/learners"`, `"/learners/$learnerId"`, `"/results/attempts/$attemptId"`, `"/results"` if the list lacks them) to `PATHS`, so a `Link` or `AppLink` navigation in a test resolves.

- [ ] **Step 2: Regenerate and check the route tree**

Run: `pnpm --filter @pp/admin exec vite build && git diff --stat packages/admin/src/route.gen.ts && grep -n "access" packages/admin/src/route.gen.ts | head`
Expected: only route-tree changes; the `access` route has path `/quizzes/$testId/access` and its parent is the `_shell` route, **not** the quiz detail route (the `quizzes_` segment keeps it a sibling). If the generator nested it under `$testId`, rename the file to `_shell.quiz-access.$testId.tsx`, use the route id `/_shell/quiz-access/$testId`, and change the two hrefs (`QuizTabs`, `AssignmentRow` in the learner page) to `/quiz-access/${testId}`.

- [ ] **Step 3: Package gate and the whole package**

Run: `pnpm exec oxlint --fix packages/admin && pnpm exec prettier --write packages/admin && pnpm --filter @pp/admin typecheck && pnpm exec oxlint packages/admin && pnpm exec frontend-lint packages/admin/src && pnpm exec prettier --check packages/admin`
Expected: PASS (0 errors).

Run: `pnpm --filter @pp/admin test`
Expected: PASS.

- [ ] **Step 4: The repository gate**

Run: `pnpm typecheck && pnpm lint && pnpm format`
Expected: PASS. (`pnpm test` for the other packages was run at the end of files a and b; run it once more if anything outside `packages/admin` changed.)

- [ ] **Step 5: Commit**

```bash
git add packages/admin
git commit -m "build(admin): register the learner and assignment routes"
git status --short && git log --oneline -6
```

Expected: only this file's commits, tree clean, nothing pushed.

---

## Rollout (owner-run, not part of execution)

Release after files a and b (the API must be live first). A merge to `main` deploys production; nothing in `ai-devops` changes for this file: the admin app is already served on `quiz-admin.icovn.me` from plan 1b.

1. Merge, let the deploy finish, open `https://quiz-admin.icovn.me/learners` signed in as an admin.
2. With a **test learner** (never a real child's account): pause them, confirm their next tap in the learner app shows "Your practice is paused"; resume; confirm they are back without signing in again.
3. Set one quiz to "Only assigned learners", assign the test learner with a due date, confirm the quiz appears under "Assigned to you" with its date and disappears for another learner; unassign and confirm an attempt already started can still be finished.
4. Check the invite sheet's address opens the sign-in console's new-user page.

## Interfaces for later plans

- `lib/learners-api.ts` (`learnersApi`, the `LearnersApi` shape and its types), `lib/use-resource.ts` (`useResource`), `lib/day.ts` (`formatDay`, `localToday`, `countOf`), `components/{AppLink,ConfirmSheet,AssignmentRow,AssignPicker,LearnerStatusChip,QuizTabs,InviteSheet}.tsx`.
- Routes: `/learners`, `/learners/$learnerId`, `/quizzes/$testId/access`. Plan 2's quiz detail page renders `<QuizTabs testId current="content" />`; plan 5 can reuse `ConfirmSheet`, `AppLink` and `useResource`.
- Not built here by design: an "Assigned" count column and a "Who sees it" column in the lists (their endpoints do not carry them), an overdue list on the overview (not in the spec's API table), the Versions tab (plan 2).

## Self-review

- Spec coverage: learners list with status and an invite pointer to the auth console (Task 2); learner detail with profile, pause or resume access, assignments, attempts (Task 3); visibility and assignment with optional due date on the quiz (Task 4); results integration (links from the learner to attempt details and the filtered results, from the quiz to its results) (Tasks 3, 4); the admin cannot pause themselves (Task 3); wording from the prototype (Global Constraints); the API calls only, no rules in the screens.
- Placeholders: none; every step has code or an exact command. The two conditional spots (the quiz detail page, the route nesting) say exactly how to check and what to do.
- Names: `learnersApi`, `LearnersApi`, `useResource`, `AppLink`, `ConfirmSheet`, `AssignmentRow`, `AssignPicker`, `QuizTabs`, `LearnersScreen`, `LearnerScreen`, `QuizAccessScreen`, `formatDay`, `localToday`, `stateChip`, `levelLabel` are spelled the same in every task.
