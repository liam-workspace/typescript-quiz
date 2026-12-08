# Phase 4: Math Generation, Part 4 of 4 (Review, Make a Quiz, Gate and Rollout) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish the admin app's math screens: review queue, candidate review (approve, ask again, reject, failed-check block), and make a quiz from approved candidates; then run the phase gate and give the owner the rollout.

**Architecture:** Same as `-c`: a stateful `Screen` component per page wired to its route by a thin route component, stateless components, pure rules in `lib/`. These screens replace the candidate screens that plan 1b part 2 moved into the admin app.

**Tech Stack:** React 19, Vite 8, TanStack Router (file routes), Zod 4, Vitest + Testing Library. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 4, Testing, Rollout). Reference UI: `docs/prototype/split/src/admin.js` (`candidate`, `math-review`, `math-import`).

**Continuation:** Part 4 of 4. Parts 1 to 3 are `2026-12-02-phase-4-math-generation-a.md` (Tasks 1-5), `-b.md` (Tasks 6-10) and `-c.md` (Tasks 11-13); all must be committed first. Task numbers continue here (14-17). `-c`'s "Interfaces for `-d`" lists what this file uses.

## Environment notes

- `@pp/admin` tests run in jsdom with Testing Library; no database. Per-task commands run only touched files. The full gate is Task 17.
- `pnpm install` cannot run here. No dependency is added.
- After adding a file under `src/pages`, regenerate the route tree with `pnpm --filter @pp/admin exec vite build`; `git diff` must then show only route-tree changes (plan 1b convention).
- Branch `feature/admin-management` stays checked out. Commit after each task. Never push.

## Conventions assumed from plans 2 and 1b part 2

Neither file existed when this plan was written; these come from the spec and from plan 1b's "What is left" and "Interfaces" sections. Run the check first; if it differs, change only the place named.

| # | Assumed | Check | If different |
| --- | --- | --- | --- |
| A-1 | Plan 1b part 2 moved the candidate screens: `src/pages/_shell.candidates.index.tsx`, `src/pages/_shell.candidates.$candidateId.tsx` (+ `.test.tsx`), `src/lib/math-candidates-api.ts`, `src/components/MathContent.tsx` (exports `MathContent({ blocks })`), `src/i18n.ts`, and a Math entry in `NAV_ITEMS` with `to: "/candidates"` | `ls packages/admin/src/pages packages/admin/src/lib packages/admin/src/components \| grep -i "candidate\|MathContent\|i18n"` | Do plan 1b part 2 first; this file overwrites the two pages and the api file but relies on the other three |
| A-2 | `src/pages/_shell.quizzes.$testId.tsx` exists (route `/quizzes/$testId`, param `testId`) | `ls packages/admin/src/pages \| grep quizzes` | Task 15's navigation after import needs it; without it navigate to `/` and change the one `to` |
| A-3 | `src/lib/api-client.ts` exports `apiFetch<T>(path, init?)` (path without `/api`) and `ApiError` built as `new ApiError({ type, title, status })` with `.problem` (stated in plan 1b Task 2) | `grep -n "class ApiError" -A6 packages/admin/src/lib/api-client.ts` | None |
| A-4 | `src/test/renderWithRouter.tsx` with a `PATHS` array of route paths, `src/components/Icon.tsx` with `Icon({ name, size? })` and names `calc`, `check`, `x`, `chev`; `src/lib/toast.ts` `showToast(message, icon?)`; `src/lib/nav.ts` `NAV_ITEMS`/`topBarFor` (plan 1b Tasks 2-3) | `ls packages/admin/src/test packages/admin/src/lib` | None |
| A-5 | `@pp/common` exports the figure renderer from plan 2 as `renderFigure(figure): { svg: string; alt: string; caption: string }` (draws from the numbers, caption "Not drawn to scale") | `grep -rn "export function renderFigure" packages/common/src` | Edit only `src/lib/figure-adapter.ts` (Task 12) |
| A-6 | The prototype classes are in the admin CSS (plan 1b Task 1): `.seg .item .list .chip .card .lchoice .lprompt .learner .fig .kv .pickrow .check .field .err .reason .notice .columns .pagehead .empty .actions .btn .sec .danger` | `grep -c "\.pickrow\|\.lchoice\|\.pagehead" packages/admin/src/styles/prototype.css` | Add the missing rule from `docs/prototype/split/src/{base,admin}.css` |

## Global Constraints

Copied from the spec and plan 1b, one line each:

- "Admin app: screens to request generation, review each candidate (approve, ask again, reject) and make a quiz from approved ones." Visible copy comes from the prototype.
- The admin app needs the `admin` role only; it never calls `POST /api/session` or `GET /api/me`.
- Never show data the API cannot supply: no mock rows, no invented names (the prototype's "Reviewed by Sam Tran" becomes the decision date).
- "Not drawn to scale" accompanies every figure; a screen-reader description comes from the shared renderer.
- Light theme only; the learner preview inside a candidate uses the prototype's `.learner` card.
- Human approval stays: Approve is impossible while any check failed; nothing is student-visible until the admin imports and publishes.
- `src/components/*` is stateless (no `useState`/`useEffect`/`useReducer`/`useLayoutEffect`; `useRef` ok) and must not import `pages/`, `hooks/` or a path containing `/api/`. State lives in `src/pages/*` and `src/lib/*`.
- Style (`pnpm lint`): no semicolons, double quotes, trailing commas, 80 columns, `curly` always, no `++`, max 3 parameters per function, blank lines around `if`/`return`/`export`, comments above the line and capitalised, no nested ternary, `.js` suffix on relative imports, strict TS with `erasableSyntaxOnly`.
- **Code blocks below are written compactly.** After pasting a task's files run `pnpm exec oxlint --fix packages/admin && pnpm exec prettier --write packages/admin`, then the package gate: `pnpm --filter @pp/admin typecheck && pnpm exec oxlint packages/admin && pnpm exec frontend-lint packages/admin/src && pnpm exec prettier --check packages/admin`.

## Review Focus (this file)

1. A candidate with a failed check shows the failed block, the reason and a disabled Approve; Ask again and Reject stay available. Task 14 (`CandidateScreen`).
2. A double click on Ask again, Approve or Reject sends one request; a 409 (already decided) shows a plain message and re-enables the buttons. Task 14.
3. A quiz title that is taken (409 `quiz_exists`) or turns into an empty slug, a selection of zero questions, a blank title or a zero time limit show a message and send nothing (or nothing more); a double click sends one import. Task 15.
4. The review queue explains an empty list per view, pages without repeating, and a malformed `status`, `requestId` or `cursor` in the address falls back instead of failing. Task 14.
5. The Math navigation and every math route exist and read "Math" with Back to the list. Task 16.

## File structure (this file)

All under `packages/admin/src`: `components/` create `CandidateList.tsx`, `MakeQuizForm.tsx`, tests `math-make-quiz.test.tsx`, append to `math-requests.test.tsx`; `pages/` replace `_shell.candidates.$candidateId.tsx`, create `_shell.candidates.review.tsx`, `_shell.candidates.import.tsx`, append to `candidates-screens.test.tsx`, create `candidates-routes.test.ts`, delete the moved `_shell.candidates.$candidateId.test.tsx`; `lib/` test `math-nav.test.ts`, and `nav.ts` only if its check fails; generated `route.gen.ts` changes.

## Task overview

14. Review queue and candidate review (list, two screens, old test removed)
15. Make a quiz from approved candidates
16. Navigation, route wiring and the route test
17. Final gate, then the rollout section

---

### Task 14: Review queue and candidate review

**Files:**
- Create: `packages/admin/src/components/CandidateList.tsx`, `packages/admin/src/pages/_shell.candidates.review.tsx`
- Replace: `packages/admin/src/pages/_shell.candidates.$candidateId.tsx`
- Delete: `packages/admin/src/pages/_shell.candidates.$candidateId.test.tsx` (the moved test of the old screen; it imports functions this plan removed)
- Test: `packages/admin/src/pages/candidates-screens.test.tsx` (append), `packages/admin/src/components/math-requests.test.tsx` (append the list test)

**Interfaces:**
- Consumes: Tasks 11 to 13.
- Produces:
  - `CandidateList({ items })`; `ReviewQueueScreen({ page, status, requestId })` exported from `_shell.candidates.review.tsx`; route `/candidates/review` with search `{ status: "in_review" | "approved" | "rejected" (default in_review), requestId?, cursor? }`.
  - `CandidateScreen({ candidate, decide })` from `_shell.candidates.$candidateId.tsx` (`decide(decision, reason) => Promise<void>`); route `/candidates/$candidateId`. After a decision the route shows a toast and opens the next candidate in review, or the queue when none is left.

- [ ] **Step 1: Write the failing tests**

Append to `packages/admin/src/components/math-requests.test.tsx` (put the two `import` lines below into the import block at the top of the file; the `summary` helper and the `describe` go at the end):

```tsx
import { CandidateList } from "./CandidateList.js"
import type { MathCandidateSummary } from "../lib/math-types.js"

const summary = (over: Partial<MathCandidateSummary> = {}): MathCandidateSummary => ({
  id: "c1", requestId: "r1", status: "in_review", promptBlocks: [{ kind: "text", value: "What is the area of this rectangle?" }],
  choices: [], solutionBlocks: [], contentHash: "h", validation: { valid: true, errors: [], source: "math" },
  reviewReason: null, reviewerSubject: null, reviewedAt: null, testVersionId: null, createdAt: "2026-12-02T08:00:00Z",
  family: "rectangle_area", figure: { kind: "rect", w: 8, h: 5 }, ...over,
})

describe("CandidateList", () => {
  it("links each question to its review with a status chip and a checks chip", () => {
    renderWithRouter(
      <CandidateList items={[summary(), summary({ id: "c2", status: "approved", testVersionId: "v1", validation: { valid: false, errors: ["x"], source: "presentation" } }), summary({ id: "c3", promptBlocks: null })]} />,
    )

    const rows = screen.getAllByRole("link")

    expect(rows[0]).toHaveAttribute("href", "/candidates/c1")
    expect(within(rows[0]).getByText("To review")).toBeInTheDocument()
    expect(within(rows[0]).getByText("Checks passed")).toBeInTheDocument()
    expect(within(rows[1]).getByText("In a quiz")).toBeInTheDocument()
    expect(within(rows[1]).getByText("A check failed")).toBeInTheDocument()
    expect(within(rows[2]).getByText("No learner presentation")).toBeInTheDocument()
  })
})
```

Append to `packages/admin/src/pages/candidates-screens.test.tsx` (put the four `import` lines below into the import block at the top; the helpers and the `describe` blocks go at the end):

```tsx
import type { MathCandidateDetail, MathReviewDecision } from "../lib/math-types.js"
import { CandidateScreen } from "./_shell.candidates.$candidateId.js"
import { ReviewQueueScreen } from "./_shell.candidates.review.js"

const text = (value: string) => ({ kind: "text" as const, value })
const passed = (id: "answer" | "choices" | "wording" | "formulas" | "figure", label: string, ok = true) => ({ id, label, passed: ok })
const detail = (over: Partial<MathCandidateDetail> = {}): MathCandidateDetail => ({
  id: "c1", requestId: "r1", status: "in_review",
  promptBlocks: [text("Two angles of this triangle are 50° and 60°. What is the third angle?")],
  choices: [{ label: "70°", labelBlocks: [text("70°")], isCorrect: true }, { label: "80°", labelBlocks: [text("80°")], isCorrect: false }],
  solutionBlocks: [text("The three angles of a triangle add up to 180°.")],
  contentHash: "9f2c4a1e5b7d8c3a", validation: { valid: true, errors: [], source: "math" },
  reviewReason: null, reviewerSubject: "oidc|a", reviewedAt: null, testVersionId: null, createdAt: "2026-12-02T08:00:00Z",
  family: "triangle_third_angle", figure: { kind: "triangle", a: 50, b: 60 }, canonicalSpec: null,
  provenance: { templateId: null, provider: "local", model: "template-v1", promptTemplateVersion: "1", seed: "s" },
  checks: [passed("answer", "Answer recomputed"), passed("choices", "Exactly one correct choice"), passed("wording", "Wording matches the pattern"), passed("formulas", "Formulas can be shown"), passed("figure", "Figure matches the numbers")],
  ...over,
})

describe("ReviewQueueScreen", () => {
  it("offers the three views, lists the page and pages on", () => {
    renderWithRouter(<ReviewQueueScreen page={{ items: [detail()], nextCursor: "c0" }} status="in_review" requestId={undefined} />, "/candidates/review")

    expect(screen.getByRole("link", { name: "To review" })).toHaveAttribute("aria-current", "true")
    expect(screen.getByRole("link", { name: "Approved" })).not.toHaveAttribute("aria-current")
    expect(screen.getByRole("link", { name: "More" })).toHaveAttribute("href", expect.stringContaining("cursor=c0"))
  })

  it("explains an empty queue and an empty other view", () => {
    const view = renderWithRouter(<ReviewQueueScreen page={{ items: [], nextCursor: null }} status="in_review" requestId={undefined} />, "/candidates/review")

    expect(screen.getByText("Nothing in this list")).toBeInTheDocument()
    expect(screen.getByText("New questions appear here when a request is ready.")).toBeInTheDocument()
    view.unmount()
    renderWithRouter(<ReviewQueueScreen page={{ items: [], nextCursor: null }} status="rejected" requestId={undefined} />, "/candidates/review")
    expect(screen.queryByText("New questions appear here when a request is ready.")).not.toBeInTheDocument()
  })
})

describe("CandidateScreen", () => {
  it("shows the learner view with the figure, all five checks and Approve enabled", () => {
    renderWithRouter(<CandidateScreen candidate={detail()} decide={vi.fn()} />, "/candidates/c1")

    expect(screen.getByText("To review")).toBeInTheDocument()
    expect(screen.getByRole("img")).toBeInTheDocument()
    expect(screen.getAllByText("Passed")).toHaveLength(5)
    expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled()
    expect(screen.getByText("Where it came from")).toBeInTheDocument()
  })

  it("blocks approval and says why when a check failed", () => {
    renderWithRouter(
      <CandidateScreen candidate={detail({ checks: [passed("answer", "Answer recomputed", false), passed("figure", "Figure matches the numbers", false)], validation: { valid: false, errors: ["The angles in the question text do not match the figure."], source: "presentation" } })} decide={vi.fn()} />,
      "/candidates/c1",
    )

    expect(screen.getAllByText("Failed")).toHaveLength(2)
    expect(screen.getByText("The angles in the question text do not match the figure.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled()
    expect(screen.getByText("A failed check blocks approval.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Ask again" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Reject" })).toBeEnabled()
  })

  it("sends one decision for a double click, with the note", async () => {
    let finish: () => void = () => {}
    const decide = vi.fn((_d: MathReviewDecision, _r: string) => new Promise<void>((resolve) => { finish = resolve }))

    renderWithRouter(<CandidateScreen candidate={detail()} decide={decide} />, "/candidates/c1")
    await userEvent.type(screen.getByLabelText("Note (optional)"), "Too easy")
    await userEvent.dblClick(screen.getByRole("button", { name: "Ask again" }))

    expect(decide).toHaveBeenCalledTimes(1)
    expect(decide).toHaveBeenCalledWith("regeneration_requested", "Too easy")
    expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled()
    await act(async () => { finish() })
  })

  it("shows a plain message after a conflict and lets the admin try again", async () => {
    const decide = vi.fn().mockRejectedValueOnce(new ApiError({ type: "invalid_candidate_transition", title: "x", status: 409 })).mockResolvedValue(undefined)

    renderWithRouter(<CandidateScreen candidate={detail()} decide={decide} />, "/candidates/c1")
    await userEvent.click(screen.getByRole("button", { name: "Approve" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("This question was already decided. Reload the list.")
    expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled()
    await userEvent.click(screen.getByRole("button", { name: "Approve" }))
    await waitFor(() => { expect(decide).toHaveBeenCalledTimes(2) })
  })

  it("offers no actions once decided, and says when and why", () => {
    renderWithRouter(
      <CandidateScreen candidate={detail({ status: "regeneration_requested", reviewedAt: "2026-12-03T09:00:00Z", reviewReason: "Too easy" })} decide={vi.fn()} />,
      "/candidates/c1",
    )

    expect(screen.getByText("Asked again")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument()
    expect(screen.getByText(/Decided \d+ Dec 2026/u)).toBeInTheDocument()
    expect(screen.getByText(/Too easy/u)).toBeInTheDocument()
  })

  it("says an approved question is already in a draft quiz", () => {
    renderWithRouter(<CandidateScreen candidate={detail({ status: "approved", testVersionId: "v1", reviewedAt: "2026-12-03T09:00:00Z" })} decide={vi.fn()} />, "/candidates/c1")

    expect(screen.getByText("In a quiz")).toBeInTheDocument()
    expect(screen.getByText(/in a draft quiz/iu)).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @pp/admin exec vitest run src/components/math-requests.test.tsx src/pages/candidates-screens.test.tsx`
Expected: FAIL: unresolved `./CandidateList.js`, `./_shell.candidates.review.js`, and the old detail page does not export `CandidateScreen`.

- [ ] **Step 3: Implement**

`packages/admin/src/components/CandidateList.tsx`:

```tsx
import { Link } from "@tanstack/react-router"
import type { JSX } from "react"
import { candidateChip } from "../lib/math-patterns.js"
import type { MathCandidateSummary } from "../lib/math-types.js"
import { Icon } from "./Icon.js"
import { MathContent } from "./MathContent.js"

export function CandidateList({ items }: { readonly items: readonly MathCandidateSummary[] }): JSX.Element {
  return (
    <div className="list">
      {items.map((candidate) => {
        const [tone, label] = candidateChip(candidate)

        return (
          <Link key={candidate.id} className="item noicon" to="/candidates/$candidateId" params={{ candidateId: candidate.id }}>
            <span className="name">
              <strong>
                {candidate.promptBlocks?.length ? <MathContent blocks={candidate.promptBlocks} /> : "No learner presentation"}
              </strong>
            </span>
            <Icon name="chev" />
            <span className="cols">
              <span className={`chip ${tone}`}>{label}</span>
              {candidate.validation?.valid === true ? <span className="chip good">Checks passed</span> : <span className="chip bad">A check failed</span>}
            </span>
          </Link>
        )
      })}
    </div>
  )
}
```

`packages/admin/src/pages/_shell.candidates.review.tsx`:

```tsx
import { Link, createFileRoute } from "@tanstack/react-router"
import type { JSX } from "react"
import { z } from "zod"
import { CandidateList } from "../components/CandidateList.js"
import { MathEmpty, MathFrame } from "../components/MathFrame.js"
import { listMathCandidatePage } from "../lib/math-candidates-api.js"
import type { MathCandidatePage } from "../lib/math-types.js"

const STATUSES = [
  { value: "in_review", label: "To review" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
] as const
type ViewStatus = (typeof STATUSES)[number]["value"]

const searchSchema = z.object({
  status: z.enum(["in_review", "approved", "rejected"]).catch("in_review"),
  requestId: z.uuid().optional().catch(undefined),
  cursor: z.uuid().optional().catch(undefined),
})

export function ReviewQueueScreen({
  page,
  status,
  requestId,
}: {
  readonly page: MathCandidatePage
  readonly status: ViewStatus
  readonly requestId: string | undefined
}): JSX.Element {
  return (
    <MathFrame tab="review">
      <div className="seg" role="group" aria-label="Filter">
        {STATUSES.map((entry) => (
          <Link key={entry.value} to="/candidates/review" search={{ status: entry.value, requestId }} aria-current={status === entry.value ? "true" : undefined}>{entry.label}</Link>
        ))}
      </div>
      {page.items.length > 0 ? (
        <CandidateList items={page.items} />
      ) : (
        <MathEmpty title="Nothing in this list" text={status === "in_review" ? "New questions appear here when a request is ready." : undefined} />
      )}
      {page.nextCursor ? (
        <div className="actions">
          <Link className="btn sec" to="/candidates/review" search={{ status, requestId, cursor: page.nextCursor }}>More</Link>
        </div>
      ) : null}
    </MathFrame>
  )
}

export const Route = createFileRoute("/_shell/candidates/review")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => search,
  loader: ({ deps, abortController }) =>
    listMathCandidatePage({ status: deps.status, requestId: deps.requestId }, { cursor: deps.cursor }, abortController.signal),
  component: ReviewQueueRoute,
})

function ReviewQueueRoute() {
  const page = Route.useLoaderData()
  const { status, requestId } = Route.useSearch()

  return <ReviewQueueScreen page={page} status={status} requestId={requestId} />
}
```

`packages/admin/src/pages/_shell.candidates.$candidateId.tsx`:

```tsx
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useRef, useState, type JSX } from "react"
import { CandidateChecks } from "../components/CandidateChecks.js"
import { CandidateView } from "../components/CandidateView.js"
import { Icon } from "../components/Icon.js"
import { ReviewActions } from "../components/ReviewActions.js"
import { getMathCandidate, listMathCandidatePage, reviewMathCandidate } from "../lib/math-candidates-api.js"
import { describeMathError } from "../lib/math-errors.js"
import { candidateChip } from "../lib/math-patterns.js"
import type { MathCandidateDetail, MathReviewDecision } from "../lib/math-types.js"
import { showToast } from "../lib/toast.js"

const day = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" })

export function CandidateScreen({
  candidate,
  decide,
}: {
  readonly candidate: MathCandidateDetail
  readonly decide: (decision: MathReviewDecision, reason: string) => Promise<void>
}): JSX.Element {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const inflight = useRef(false)
  const open = candidate.status === "in_review"
  const canApprove = open && candidate.validation?.valid !== false && candidate.checks.every((check) => check.passed)
  const [tone, label] = candidateChip(candidate)

  const onDecide = async (decision: MathReviewDecision, reason: string) => {
    // A second click while the first decision is in flight must not send a second one.
    if (inflight.current) {
      return
    }

    inflight.current = true
    setBusy(true)
    setError("")

    try {
      await decide(decision, reason)
    } catch (caught) {
      setError(describeMathError(caught))
      inflight.current = false
      setBusy(false)
    }
  }

  return (
    <div className="wrap stack lg">
      <div className="pagehead">
        <div className="grow">
          <h1 className="title break" tabIndex={-1} data-title>Review question</h1>
          <p className="sub"><span className={`chip ${tone}`}>{label}</span></p>
        </div>
      </div>
      <div className="columns">
        <CandidateView prompt={candidate.promptBlocks} figure={candidate.figure} choices={candidate.choices} solution={candidate.solutionBlocks} />
        <div className="stack lg">
          <CandidateChecks checks={candidate.checks} errors={candidate.validation?.valid === false ? candidate.validation.errors : []} />
          <details className="card">
            <summary className="h2" style={{ cursor: "pointer", minHeight: 32 }}>Where it came from</summary>
            <dl className="kv" style={{ marginTop: 10 }}>
              <dt>Request</dt><dd className="mono">{candidate.requestId}</dd>
              <dt>Generator</dt><dd>{`${candidate.provenance.provider} · ${candidate.provenance.model}`}</dd>
              <dt>Content hash</dt><dd className="mono">{`${candidate.contentHash.slice(0, 12)}…`}</dd>
            </dl>
            <pre className="code" tabIndex={0}>{candidate.canonicalSpec ? JSON.stringify(candidate.canonicalSpec, null, 2) : "No canonical spec was stored."}</pre>
          </details>
          {open ? (
            <>
              <ReviewActions busy={busy} canApprove={canApprove} onDecide={(decision, reason) => { void onDecide(decision, reason) }} />
              {error ? <p className="err" role="alert">{error}</p> : null}
            </>
          ) : (
            <p className="notice info">
              <Icon name="check" />
              <span>
                {candidate.reviewedAt ? `Decided ${day.format(new Date(candidate.reviewedAt))}.` : "Decided."}
                {candidate.reviewReason ? ` Note: ${candidate.reviewReason}.` : ""}
                {candidate.testVersionId ? " It is in a draft quiz." : ""}
              </span>
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

const TOAST: Record<MathReviewDecision, string> = {
  approved: "Approved.",
  rejected: "Rejected.",
  regeneration_requested: "Asked again. A replacement is on its way.",
}

export const Route = createFileRoute("/_shell/candidates/$candidateId")({
  loader: ({ params, abortController }) => getMathCandidate(params.candidateId, abortController.signal),
  component: CandidateRoute,
})

function CandidateRoute() {
  const candidate = Route.useLoaderData()
  const navigate = useNavigate()
  const decide = async (decision: MathReviewDecision, reason: string) => {
    await reviewMathCandidate(candidate.id, decision, reason === "" ? undefined : reason)
    // Show the next question waiting for review, as the prototype does.
    const next = (await listMathCandidatePage({ status: "in_review" }, { limit: 1 })).items.at(0)

    showToast(`${TOAST[decision]}${next ? " Showing the next one." : ""}`)

    if (next) {
      await navigate({ to: "/candidates/$candidateId", params: { candidateId: next.id } })
    } else {
      await navigate({ to: "/candidates/review", search: { status: "in_review" } })
    }
  }

  return <CandidateScreen candidate={candidate} decide={decide} />
}
```

Delete the old moved test: `git rm -f "packages/admin/src/pages/_shell.candidates.\$candidateId.test.tsx"` (skip if the file does not exist).

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm --filter @pp/admin exec vitest run src/components/math-requests.test.tsx src/pages/candidates-screens.test.tsx`
Expected: PASS. Mutation check, once, then revert: delete the `inflight.current` early return in `CandidateScreen`; the double-click test must fail with 2 calls.

- [ ] **Step 5: Regenerate the route tree**

Run: `pnpm --filter @pp/admin exec vite build && git diff --stat packages/admin/src/route.gen.ts`
Expected: only route-tree lines changed (routes `new`, `review` and `$candidateId` appear; `import` appears after Task 15). The typecheck gate runs in Task 15.

- [ ] **Step 6: Commit**

```bash
git add packages/admin/src
git commit -m "feat(admin): math review queue and candidate review with ask again"
```

---

### Task 15: Make a quiz from approved candidates

**Files:**
- Create: `packages/admin/src/components/MakeQuizForm.tsx`, `packages/admin/src/pages/_shell.candidates.import.tsx`
- Test: `packages/admin/src/components/math-make-quiz.test.tsx`, `packages/admin/src/pages/candidates-screens.test.tsx` (append)

**Interfaces:**
- Consumes: Tasks 11 to 14; route `/quizzes/$testId` (A-2).
- Produces: `MakeQuizForm({ candidates, error, busy, onSubmit })` with `onSubmit(values: ImportFormValues)`; `ImportScreen({ page, submit })` where `submit(input: MathImportInput) => Promise<void>`; route `/candidates/import` listing approved, not-yet-imported candidates (first 100). A successful import shows "Draft quiz created." and opens the new quiz.

- [ ] **Step 1: Write the failing tests**

`packages/admin/src/components/math-make-quiz.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import "../i18n.js"
import type { MathCandidateSummary } from "../lib/math-types.js"
import { MakeQuizForm } from "./MakeQuizForm.js"

const text = (value: string) => ({ kind: "text" as const, value })
const candidate = (id: string, prompt: string, figure: MathCandidateSummary["figure"] = null): MathCandidateSummary => ({
  id, requestId: "r1", status: "approved", promptBlocks: [text(prompt)], choices: [], solutionBlocks: [], contentHash: "h",
  validation: { valid: true, errors: [], source: "math" }, reviewReason: null, reviewerSubject: null, reviewedAt: null,
  testVersionId: null, createdAt: "2026-12-02T08:00:00Z", family: figure ? "rectangle_area" : "fraction_addition", figure,
})
const shapes = [candidate("c1", "What is the area of this rectangle?", { kind: "rect", w: 9, h: 4 }), candidate("c2", "What is the area of this rectangle?", { kind: "rect", w: 6, h: 3 })]

describe("MakeQuizForm", () => {
  it("lists every approved question ticked, suggests a title from the figures and submits the ticked ones in order", async () => {
    const onSubmit = vi.fn()

    render(<MakeQuizForm candidates={shapes} error="" busy={false} onSubmit={onSubmit} />)

    expect(screen.getAllByRole("checkbox")).toHaveLength(2)
    expect(screen.getAllByRole("checkbox").every((box) => (box as HTMLInputElement).checked)).toBe(true)
    expect(screen.getByLabelText("Quiz title")).toHaveValue("Shape Practice")
    expect(screen.getByLabelText("Time limit (minutes)")).toHaveValue(10)
    await userEvent.click(screen.getAllByRole("checkbox")[1])
    await userEvent.click(screen.getByRole("button", { name: "Create draft quiz" }))

    expect(onSubmit).toHaveBeenCalledWith({ candidateIds: ["c1"], title: "Shape Practice", minutes: "10", level: "primary-step-1" })
  })

  it("suggests a plain title when any question has no figure, and shows an error and busy state", () => {
    const view = render(<MakeQuizForm candidates={[...shapes, candidate("c3", "What is 1/2 + 1/2?")]} error="A quiz with this title already exists." busy={false} onSubmit={vi.fn()} />)

    expect(screen.getByLabelText("Quiz title")).toHaveValue("Math Practice")
    expect(screen.getByText("A quiz with this title already exists.")).toBeInTheDocument()
    view.rerender(<MakeQuizForm candidates={shapes} error="" busy onSubmit={vi.fn()} />)
    expect(screen.getByRole("button", { name: "Create draft quiz" })).toBeDisabled()
  })
})
```

Append to `candidates-screens.test.tsx` (the two `import` lines below go into the import block at the top; the rest goes at the end):

```tsx
import { ImportScreen } from "./_shell.candidates.import.js"
import type { MathCandidateSummary, MathImportInput } from "../lib/math-types.js"

const approved = (id: string, w: number): MathCandidateSummary => ({
  id, requestId: "r1", status: "approved", promptBlocks: [text("What is the area of this rectangle?")], choices: [], solutionBlocks: [],
  contentHash: "h", validation: { valid: true, errors: [], source: "math" }, reviewReason: null, reviewerSubject: null, reviewedAt: null,
  testVersionId: null, createdAt: "2026-12-02T08:00:00Z", family: "rectangle_area", figure: { kind: "rect", w, h: 4 },
})

describe("ImportScreen", () => {
  it("invites the admin to approve first when nothing is ready", () => {
    renderWithRouter(<ImportScreen page={{ items: [], nextCursor: null }} submit={vi.fn()} />, "/candidates/import")

    expect(screen.getByText("No approved questions")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Review questions" })).toHaveAttribute("href", expect.stringContaining("/candidates/review"))
  })

  it("sends nothing for an empty selection, a blank title or a zero time limit", async () => {
    const submit = vi.fn()

    renderWithRouter(<ImportScreen page={{ items: [approved("c1", 9)], nextCursor: null }} submit={submit} />, "/candidates/import")
    await userEvent.click(screen.getByRole("checkbox"))
    await userEvent.click(screen.getByRole("button", { name: "Create draft quiz" }))
    expect(screen.getByText("Choose at least one question.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("checkbox"))
    await userEvent.clear(screen.getByLabelText("Quiz title"))
    await userEvent.click(screen.getByRole("button", { name: "Create draft quiz" }))
    expect(screen.getByText("Enter a quiz title.")).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText("Quiz title"), "Shapes")
    await userEvent.clear(screen.getByLabelText("Time limit (minutes)"))
    await userEvent.type(screen.getByLabelText("Time limit (minutes)"), "0")
    await userEvent.click(screen.getByRole("button", { name: "Create draft quiz" }))
    expect(screen.getByText("The time limit must be at least 1 minute.")).toBeInTheDocument()
    expect(submit).not.toHaveBeenCalled()
  })

  it("sends the import with a derived slug and minutes as seconds", async () => {
    const submit = vi.fn((_input: MathImportInput) => Promise.resolve())

    renderWithRouter(<ImportScreen page={{ items: [approved("c1", 9), approved("c2", 6)], nextCursor: null }} submit={submit} />, "/candidates/import")
    await userEvent.click(screen.getByRole("button", { name: "Create draft quiz" }))

    expect(submit).toHaveBeenCalledWith({ candidateIds: ["c1", "c2"], title: "Shape Practice", slug: "shape-practice", durationSeconds: 600, level: "primary-step-1" })
  })

  it("explains a taken title and keeps the form usable", async () => {
    const submit = vi.fn().mockRejectedValueOnce(new ApiError({ type: "quiz_exists", title: "A quiz with this title already exists.", status: 409 }))

    renderWithRouter(<ImportScreen page={{ items: [approved("c1", 9)], nextCursor: null }} submit={submit} />, "/candidates/import")
    await userEvent.click(screen.getByRole("button", { name: "Create draft quiz" }))

    expect(await screen.findByText("A quiz with this title already exists.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Create draft quiz" })).toBeEnabled()
  })

  it("sends once for a double click", async () => {
    let finish: () => void = () => {}
    const submit = vi.fn(() => new Promise<void>((resolve) => { finish = resolve }))

    renderWithRouter(<ImportScreen page={{ items: [approved("c1", 9)], nextCursor: null }} submit={submit} />, "/candidates/import")
    await userEvent.dblClick(screen.getByRole("button", { name: "Create draft quiz" }))

    expect(submit).toHaveBeenCalledTimes(1)
    await act(async () => { finish() })
  })
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @pp/admin exec vitest run src/components/math-make-quiz.test.tsx src/pages/candidates-screens.test.tsx`
Expected: FAIL: unresolved `./MakeQuizForm.js` and `./_shell.candidates.import.js`.

- [ ] **Step 3: Implement**

`packages/admin/src/components/MakeQuizForm.tsx`:

```tsx
import type { FormEvent, JSX } from "react"
import { MATH_LEVELS, defaultQuizTitle } from "../lib/math-patterns.js"
import type { ImportFormValues } from "../lib/math-patterns.js"
import type { MathCandidateSummary } from "../lib/math-types.js"
import { MathContent } from "./MathContent.js"
import { MathField } from "./MathField.js"

const read = (data: FormData, key: string): string => {
  const value = data.get(key)

  return typeof value === "string" ? value : ""
}

export interface MakeQuizFormProps {
  readonly candidates: readonly MathCandidateSummary[]
  readonly error: string
  readonly busy: boolean
  readonly onSubmit: (values: ImportFormValues) => void
}

export function MakeQuizForm({ candidates, error, busy, onSubmit }: MakeQuizFormProps): JSX.Element {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)

    onSubmit({
      candidateIds: data.getAll("pick").filter((value): value is string => typeof value === "string"),
      title: read(data, "title"),
      minutes: read(data, "minutes"),
      level: read(data, "level"),
    })
  }

  return (
    <form className="card stack lg" noValidate onSubmit={submit}>
      <fieldset className="stack" style={{ gap: 8 }}>
        <legend className="h2">Approved questions</legend>
        {candidates.map((candidate) => (
          <label key={candidate.id} className="pickrow">
            <input type="checkbox" name="pick" value={candidate.id} defaultChecked />
            <strong>
              {candidate.promptBlocks?.length ? <MathContent blocks={candidate.promptBlocks} /> : "No learner presentation"}
            </strong>
          </label>
        ))}
      </fieldset>
      <MathField id="mt" label="Quiz title">
        {(props) => <input className="input" name="title" defaultValue={defaultQuizTitle(candidates)} {...props} />}
      </MathField>
      <div className="grid two">
        <MathField id="mm" label="Time limit (minutes)">
          {(props) => <input className="input" name="minutes" type="number" min={1} defaultValue={10} inputMode="numeric" {...props} />}
        </MathField>
        <MathField id="ml" label="Level">
          {(props) => (
            <select className="input" name="level" defaultValue="primary-step-1" {...props}>
              {MATH_LEVELS.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}
            </select>
          )}
        </MathField>
      </div>
      <p className="err" role="alert">{error}</p>
      <div className="actions">
        <button className="btn" type="submit" disabled={busy} aria-busy={busy || undefined}>Create draft quiz</button>
      </div>
    </form>
  )
}
```

`packages/admin/src/pages/_shell.candidates.import.tsx`:

```tsx
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { useRef, useState, type JSX } from "react"
import { MakeQuizForm } from "../components/MakeQuizForm.js"
import { MathEmpty, MathFrame } from "../components/MathFrame.js"
import { importMathCandidates, listMathCandidatePage } from "../lib/math-candidates-api.js"
import { describeMathError } from "../lib/math-errors.js"
import { validateImportForm } from "../lib/math-patterns.js"
import type { ImportFormValues } from "../lib/math-patterns.js"
import type { MathCandidatePage, MathImportInput } from "../lib/math-types.js"
import { showToast } from "../lib/toast.js"

export function ImportScreen({
  page,
  submit,
}: {
  readonly page: MathCandidatePage
  readonly submit: (input: MathImportInput) => Promise<void>
}): JSX.Element {
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const inflight = useRef(false)

  const onSubmit = async (values: ImportFormValues) => {
    const result = validateImportForm(values)

    if (!result.ok) {
      setError(result.error)

      return
    }

    // One import per press: a second would only fail on the title it just took.
    if (inflight.current) {
      return
    }

    inflight.current = true
    setError("")
    setBusy(true)

    try {
      await submit(result.input)
    } catch (caught) {
      setError(describeMathError(caught))
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }

  return (
    <MathFrame tab="import">
      {page.items.length > 0 ? (
        <MakeQuizForm candidates={page.items} error={error} busy={busy} onSubmit={(values) => { void onSubmit(values) }} />
      ) : (
        <MathEmpty title="No approved questions" text="Approve questions first.">
          <Link className="btn" to="/candidates/review" search={{ status: "in_review" }}>Review questions</Link>
        </MathEmpty>
      )}
    </MathFrame>
  )
}

export const Route = createFileRoute("/_shell/candidates/import")({
  // Approved and not yet in a draft; the first 100 is more than one quiz holds.
  loader: ({ abortController }) =>
    listMathCandidatePage({ status: "approved", unimported: true }, { limit: 100 }, abortController.signal),
  component: ImportRoute,
})

function ImportRoute() {
  const page = Route.useLoaderData()
  const navigate = useNavigate()
  const submit = async (input: MathImportInput) => {
    const { testId } = await importMathCandidates(input)

    showToast("Draft quiz created.")
    await navigate({ to: "/quizzes/$testId", params: { testId } })
  }

  return <ImportScreen page={page} submit={submit} />
}
```

(A 409 `invalid_candidate_selection` reads "One of these questions changed or is already in a quiz. Reload the list." and the list reloads the next time the page loads; the admin reloads it with the Make a quiz tab.)

- [ ] **Step 4: Regenerate the route tree and run everything for the package**

Run: `pnpm --filter @pp/admin exec vite build && git diff --stat packages/admin/src/route.gen.ts`
Expected: only route-tree lines changed (routes `new`, `review`, `import`, `$candidateId`, index).

Run: `pnpm --filter @pp/admin typecheck && pnpm exec oxlint packages/admin && pnpm exec frontend-lint packages/admin/src && pnpm exec prettier --check packages/admin && pnpm --filter @pp/admin exec vitest run src/lib src/components src/pages/candidates-screens.test.tsx`
Expected: PASS. Fix reports (run `pnpm exec oxlint --fix packages/admin && pnpm exec prettier --write packages/admin` first).

- [ ] **Step 5: Commit**

```bash
git add packages/admin/src
git commit -m "feat(admin): make a quiz from approved math candidates"
```

---

### Task 16: Navigation, route wiring and the route test

**Files:**
- Modify (only if the check fails): `packages/admin/src/lib/nav.ts`
- Test: `packages/admin/src/lib/math-nav.test.ts`, `packages/admin/src/pages/candidates-routes.test.ts`

**Interfaces:**
- Consumes: `NAV_ITEMS`, `topBarFor` (A-4), the generated `route.gen.ts`.
- Produces: pinned facts: the Math nav entry opens `/candidates`; every math screen shows "Math" in the top bar with Back to `/candidates`; the five route ids exist in the generated route tree.

- [ ] **Step 1: Write the tests**

`packages/admin/src/lib/math-nav.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import { NAV_ITEMS, topBarFor } from "./nav.js"

describe("Math navigation", () => {
  it("has one Math entry that opens the requests list", () => {
    const math = NAV_ITEMS.filter((item) => item.label === "Math")

    expect(math).toHaveLength(1)
    expect(math[0]?.to).toBe("/candidates")
  })

  it.each(["/candidates", "/candidates/new", "/candidates/review", "/candidates/import", "/candidates/3f2504e0-4f89-41d3-9a0c-0305e82c3301"])("titles %s as Math", (path) => {
    expect(topBarFor(path).title).toBe("Math")
  })

  it("offers Back to the requests list from every math sub-screen, and none from the list", () => {
    expect(topBarFor("/candidates").back).toBeNull()
    expect(topBarFor("/candidates/review").back).toBe("/candidates")
    expect(topBarFor("/candidates/3f2504e0-4f89-41d3-9a0c-0305e82c3301").back).toBe("/candidates")
  })
})
```

`packages/admin/src/pages/candidates-routes.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import tree from "../route.gen.ts?raw"

describe("math routes", () => {
  it.each(["/_shell/candidates/", "/_shell/candidates/new", "/_shell/candidates/review", "/_shell/candidates/import", "/_shell/candidates/$candidateId"])("%s is in the generated route tree", (id) => {
    expect(tree).toContain(id)
  })

  it("keeps the retired learner-app admin routes out of the admin tree", () => {
    expect(tree).not.toContain("/admin/candidates")
  })
})
```

- [ ] **Step 2: Run to verify**

Run: `pnpm --filter @pp/admin exec vitest run src/lib/math-nav.test.ts src/pages/candidates-routes.test.ts`
Expected: PASS if plan 1b part 2 added the Math entry (A-1). If "has one Math entry" fails with `expected 0 to be 1`, add to `NAV_ITEMS` in `lib/nav.ts`, after the Results entry (or last if there is none), the line `{ to: "/candidates", label: "Math", icon: "calc", phone: false },` and rerun. If a `topBarFor` case fails, the `TITLES` map in `nav.ts` lacks `["candidates", "Math"]`; add it.

- [ ] **Step 3: Commit**

```bash
git add packages/admin/src
git commit -m "test(admin): pin the math navigation and routes"
```

---

### Task 17: Final gate, then the rollout section

**Files:** none new; `README.md` only if it already lists the admin screens.

**Interfaces:** none.

- [ ] **Step 1: Run the whole gate** (one command at a time, in this order; stop at the first failure and fix it)

```bash
pnpm build
pnpm typecheck
pnpm lint
pnpm test
```

Expected: every command exits 0. `pnpm test` runs `@pp/common`, `@pp/db`, `@pp/server`, `@pp/app`, `@pp/mcp` and, if plan 1b wired it into the root script, `@pp/admin`; if `@pp/admin` is not in the root `test` script, also run `pnpm --filter @pp/admin test`. The database and server suites each start PostgreSQL 16 once per file (several minutes in total); this is the only place the full suite runs.

- [ ] **Step 2: Check the whole phase against its own claims**

Run: `git log --oneline feature/admin-management -20 | grep -c "math\|geometry"` and `git status --short`
Expected: the phase's commits are there and the tree is clean (the route tree and lockfile are committed). No file outside the lists in the three plan files changed: `git diff --stat main...HEAD -- packages/db/migrations` must show only `1020_geometry_math_families.cjs` for this phase (plans 2 and 3 add 1018 and 1019).

- [ ] **Step 3: Look at it once, against a local provider (manual; this is the end-to-end check from the spec)**

Run the API and the admin app locally (`pnpm dev`; the admin app on port 5174) signed in with a local auth provider and a local `quiz-admin-web` client row, never production with a personal account. Check, in order, and note any difference from `docs/prototype/split/admin.html`:

1. Math > New request: request 3 "Area of a rectangle". Within seconds the list shows "Generating", then "Ready", and the three candidates are in Review.
2. Open one: the figure shows its numbers and "Not drawn to scale"; the right choice is marked; five checks show Passed; "Where it came from" shows the spec with the figure.
3. Ask again: toast "Asked again. A replacement is on its way. Showing the next one."; the original now reads "Asked again"; a one-question request "Area of a rectangle (replacement)" appears and becomes a new candidate.
4. Approve two, then Make a quiz: the title reads "Shape Practice"; Create draft quiz opens the new draft, whose section type is Geometry and whose questions show the figure and are locked.
5. Repeat step 4 with the same title: "A quiz with this title already exists."
6. Request "Angles in a triangle" (3) and approve one; Make a quiz with one rectangle and one triangle question: the section type is Math and both figures are kept.

- [ ] **Step 4: Commit any README line**

If `README.md` lists the admin app's screens, add "Math: requests, review, make a quiz" there. Otherwise change nothing and skip the commit.

## Rollout (owner-run, not part of execution)

A merge to `main` deploys production. Nothing in this phase changes deploy-plane configuration (no new environment variable, setting, host or secret); the steps below are the owner's, in order, and the migration runs by itself when the new image starts.

1. Release phases in order. Migration `1020` assumes `1018` (plan 2) and `1019` (plan 3) already ran; node-pg-migrate refuses an out-of-order run. If phase 4 is released before them, rename the file to the next free number first.
2. Merge `feature/admin-management` once the earlier phases are live. The quiz app image starts and applies `1020` (a `CREATE OR REPLACE FUNCTION`, instant, no table rewrite).
3. Verify by data, not by "the container is up": ask the admin app for one "Area of a rectangle" candidate (Math > New request, 1 question). It reaches Ready with one candidate. Equivalent check in the database: `SELECT math_candidate_content_hash('{"family":"rectangle_area","expression":{"kind":"integer","value":1}}'::jsonb)` returns a 64-character hash (it returned NULL before `1020`).
4. Open that candidate: five checks Passed and a figure. Reject it (or Ask again) so no test data sits in the review queue; each decision writes an audit row with the client ID `quiz-admin-web`.
5. Reconnect the MCP connector (`claude mcp` remove and add, or reopen the connector in claude.ai) so `tools/list` returns the six new tools; ask Claude to list math candidates. `review_math_candidate` appears with the destructive hint, and Claude confirms with the admin before using it.
6. Rolling back: the old image still understands every existing row. Geometry candidates and imported geometry questions stay in the database; with the old image and `1020` still applied they cannot be re-hashed, so Ask again and new geometry requests are unavailable until the next release. Down-migrating `1020` removes the hash for geometry specs, so do it only after clearing in-review geometry candidates.

## Self-review (this file)

- Spec coverage: review queue (Task 14), candidate review with approve, ask again, reject and the failed-check block (14), make a quiz with the inferred Geometry title (15; the section type itself is decided by the server, `-a` Task 5), navigation (16), the phase gate and the owner-run rollout (17, Rollout). Part 3 holds requests and new request; `-a` and `-b` hold generator, verifier, import, API, audit and MCP.
- Placeholder scan: every step has code or an exact command; unknowns are the assumptions table with a check each; Task 16 gives the exact line to add if the nav entry is missing.
- Names: spelled the same as in `-c`'s "Interfaces for `-d`" and in every task here.
