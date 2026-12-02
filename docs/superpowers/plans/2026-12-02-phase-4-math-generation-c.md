# Phase 4: Math Generation, Part 3 of 4 (Admin Foundations and Requests) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The admin app's math screens from the approved prototype: requests, new request (four patterns), review queue, candidate review (approve, ask again, reject, failed-check block), and make a quiz from approved candidates.

**Architecture:** Each screen is a small stateful `Screen` component in `src/pages/` (state, busy guard, error text) wired to its route by a thin route component (loader, toast, navigation); everything visual is a stateless component in `src/components/` and everything decidable (form validation, labels, error text) is a pure function in `src/lib/`. The screens (this file: requests and new request; `-d`: review, candidate, make a quiz) replace the candidate screens that plan 1b part 2 moved into the admin app, and call only the endpoints of `-b`.

**Tech Stack:** React 19, Vite 8, TanStack Router (file routes), Zod 4, KaTeX through the moved `MathContent`, the prototype's plain CSS, Vitest + Testing Library. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 4, Surfaces, Testing). Reference UI: `docs/prototype/split/src/admin.js` ("Math generation" block, `CSTATUS`, `mathFrame`, `candidate`, `math-import`) and `admin.css`.

**Continuation:** Part 3 of 4. Parts 1 and 2 are `2026-12-02-phase-4-math-generation-a.md` (Tasks 1-5) and `-b.md` (Tasks 6-10); both must be committed first. This file is Tasks 11-13 (the `lib/` rules and API client, the candidate review components, and the requests list and new request screens). Part 4, `2026-12-02-phase-4-math-generation-d.md` (Tasks 14-17), adds the review queue, candidate review, make a quiz, the final gate and the rollout. Task numbers continue across files.

## Environment notes

- `@pp/admin` tests run in jsdom with Testing Library; no database. Per-task commands run only touched files. The full gate is Task 17.
- `pnpm install` cannot run here. No dependency is added; every import below is already a dependency of the admin app after plan 1b part 2.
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

## Review Focus

1. A candidate with a failed check (tampered spec, lost angles in the wording) shows the failed block, the reason and a disabled Approve; Ask again and Reject stay available. Task 12 (`ReviewActions`, `CandidateChecks`), Task 14 (`CandidateScreen`).
2. A double click on Ask again, Approve or Reject sends one request; a 409 (already decided) shows a plain message and re-enables the buttons. Task 14.
3. A new request with a count of 0, 21, 2.5 or empty, or with learning goals that break the tag rule, is refused before any request is sent, with the prototype's wording. Tasks 11, 13.
4. A quiz title that is taken (409 `quiz_exists`) or turns into an empty slug, and a selection of zero questions, show a message and send nothing (or nothing more). Tasks 11, 15.
5. A request that is still generating refreshes itself and stops polling when nothing is pending; a request whose candidates all failed reads "Failed", not "Ready". Tasks 11, 13.

## File structure

All under `packages/admin/src`:

- `lib/`: create `math-types.ts`, `math-patterns.ts`, `math-errors.ts`, `figure-adapter.ts`; replace `math-candidates-api.ts`; tests `math-candidates-api.test.ts`, `math-patterns.test.ts`, `math-errors.test.ts`, `math-nav.test.ts`.
- `components/`: create `GeometryFigureView.tsx`, `CandidateView.tsx`, `CandidateChecks.tsx`, `ReviewActions.tsx`, `MathFrame.tsx` (also exports `MathEmpty`), `MathField.tsx`, `MathRequestList.tsx`, `NewRequestForm.tsx`, `CandidateList.tsx`, `MakeQuizForm.tsx`; tests `candidate-review.test.tsx`, `math-requests.test.tsx`, `math-make-quiz.test.tsx`.
- `pages/`: replace `_shell.candidates.index.tsx` and `_shell.candidates.$candidateId.tsx`; create `_shell.candidates.new.tsx`, `_shell.candidates.review.tsx`, `_shell.candidates.import.tsx`; tests `candidates-screens.test.tsx`, `candidates-routes.test.ts`; delete the moved `_shell.candidates.$candidateId.test.tsx`.
- `test/renderWithRouter.tsx`: add paths. Generated `route.gen.ts` changes.

## Decisions

- The moved screen's "raw provider output" button is not in the prototype and the offline template provider has nothing worth auditing; it is dropped from the screens. The endpoint (`?includeAudit=true`) and its audit row stay, and no MCP tool exposes it.
- Routes: `/candidates` (Requests), `/candidates/new`, `/candidates/review`, `/candidates/import`, `/candidates/$candidateId`, under the existing Math nav item; the prototype's tabs "Requests / Review / Make a quiz" are links between them.

## Task overview

11. API client, labels, form rules and error text (`lib/`)
12. Candidate review components: figure view, learner preview, checks, actions
13. Requests list and New request (frame, list, form, two screens)
14. Review queue and candidate review (list, two screens, old test removed) (in `-d`)
15. Make a quiz from approved candidates (in `-d`)
16. Navigation, route wiring and the route test (in `-d`)
17. Final gate, then the rollout section (in `-d`)

---

### Task 11: API client, labels, form rules and error text

**Files:**
- Create: `packages/admin/src/lib/math-types.ts`, `math-patterns.ts`, `math-errors.ts`
- Replace: `packages/admin/src/lib/math-candidates-api.ts`
- Test: `packages/admin/src/lib/math-candidates-api.test.ts`, `math-patterns.test.ts`, `math-errors.test.ts`

**Interfaces:**
- Consumes: `apiFetch`, `ApiError` (A-3); `@pp/common` types `ContentBlock`, `GeometryFigure`, `MathProblemSpec`, `ValidationResult`.
- Produces:
  - `math-types.ts`: `MathTemplateCode`, `MathLevel`, `MathSolutionPolicy`, `MathCandidateStatus`, `MathReviewDecision`, `MathRequestInput`, `MathImportInput`, `MathGenerationRequest`, `MathRequestPage`, `MathCandidateSummary`, `MathCandidateCheck`, `MathCandidateDetail`, `MathCandidatePage` (shapes mirror `-b`'s "Interfaces for the next file"; the pages and components import types from here, not from the api file).
  - `math-candidates-api.ts`: `listMathGenerationRequests(cursor?, signal?)`, `createMathGenerationRequest(input)`, `listMathCandidatePage(filter, page?, signal?)`, `getMathCandidate(id, signal?)`, `reviewMathCandidate(id, decision, reason?)`, `importMathCandidates(input)`; the types are re-exported.
  - `math-patterns.ts`: `MATH_PATTERNS`, `MATH_LEVELS`, `tagFor(code)`, `patternLabel(code?)`, `levelLabel(level?)`, `questionCount(n)`, `parseTags(text)`, `validateRequestForm(raw)`, `validateImportForm(raw)`, `defaultQuizTitle(items)`, `requestOutcome(request)`, `REQUEST_CHIP`, `candidateChip(candidate)`, `hasPending(items)`, `slugify(title)`; types `RequestFormValues`, `RequestFormErrors`, `ImportFormValues`.
  - `math-errors.ts`: `describeMathError(error: unknown): string`.

- [ ] **Step 1: Write the failing tests**

`packages/admin/src/lib/math-patterns.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import {
  candidateChip,
  defaultQuizTitle,
  hasPending,
  parseTags,
  questionCount,
  requestOutcome,
  slugify,
  validateImportForm,
  validateRequestForm,
} from "./math-patterns.js"
import type { MathGenerationRequest } from "./math-types.js"

const valid = { templateCode: "rectangle-area-v1", count: "5", level: "primary-step-1", tags: "area, shapes", solutionPolicy: "after_test" }
const request = (over: Partial<MathGenerationRequest>): MathGenerationRequest => ({
  id: "r1", templateId: null, parameters: {}, provider: "local", model: "template-v1",
  promptTemplateVersion: "1", seed: "s", createdAt: "2026-12-02T08:00:00Z", status: "completed",
  candidateCount: 3, validCount: 3, inReviewCount: 3, ...over,
})

describe("validateRequestForm", () => {
  it("builds the request from a valid form, normalising the goals", () => {
    expect(validateRequestForm(valid)).toEqual({
      ok: true,
      input: { templateCode: "rectangle-area-v1", count: 5, level: "primary-step-1", objectiveTags: ["area", "shapes"], solutionPolicy: "after_test" },
    })
    expect(validateRequestForm({ ...valid, tags: " Shapes:Triangles ,  Right Angles ", solutionPolicy: "hidden" })).toMatchObject({
      ok: true,
      input: { objectiveTags: ["shapes:triangles", "right-angles"], solutionPolicy: "hidden" },
    })
  })

  it.each(["", "0", "21", "2.5", "abc", "-1"])("refuses a count of %j with the prototype wording", (count) => {
    expect(validateRequestForm({ ...valid, count })).toEqual({ ok: false, errors: { count: "Choose a number from 1 to 20." } })
  })

  it.each([
    ["", "Add at least one learning goal."],
    [" , ,", "Add at least one learning goal."],
    ["a b!", "Use letters, numbers, colons and dashes, separated by commas."],
    ["x".repeat(81), "Use letters, numbers, colons and dashes, separated by commas."],
    ["a,b,c,d,e,f,g,h,i,j,k", "Use at most 10 learning goals."],
  ])("refuses the goals %j", (tags, tagsError) => {
    expect(validateRequestForm({ ...valid, tags })).toEqual({ ok: false, errors: { tags: tagsError } })
  })

  it("refuses an unknown pattern or level", () => {
    expect(validateRequestForm({ ...valid, templateCode: "circle-area-v1" })).toMatchObject({ ok: false, errors: { form: "Choose a pattern and a level." } })
    expect(validateRequestForm({ ...valid, level: "primary-step-9" })).toMatchObject({ ok: false })
  })

  it("parses goals one by one", () => {
    expect(parseTags("a,, b ")).toEqual(["a", "b"])
  })
})

describe("validateImportForm", () => {
  const ok = { candidateIds: ["c1", "c2"], title: "Shape Practice", minutes: "10", level: "primary-step-1" }

  it("turns the form into the import body", () => {
    expect(validateImportForm(ok)).toEqual({
      ok: true,
      input: { candidateIds: ["c1", "c2"], title: "Shape Practice", slug: "shape-practice", durationSeconds: 600, level: "primary-step-1" },
    })
  })

  it.each([
    [{ candidateIds: [] }, "Choose at least one question."],
    [{ title: "   " }, "Enter a quiz title."],
    [{ title: "!!!" }, "Use letters or numbers in the title."],
    [{ title: "x".repeat(121) }, "Keep the title under 120 characters."],
    [{ minutes: "0" }, "The time limit must be at least 1 minute."],
    [{ minutes: "" }, "The time limit must be at least 1 minute."],
    [{ minutes: "1.5" }, "The time limit must be at least 1 minute."],
    [{ minutes: "601" }, "The time limit can be at most 600 minutes."],
  ])("refuses %j", (over, error) => {
    expect(validateImportForm({ ...ok, ...over })).toEqual({ ok: false, error })
  })

  it("derives the same slug the MCP tool does", () => {
    expect(slugify("  Shape   Practice! ")).toBe("shape-practice")
    expect(slugify("Ünïcode & 3 more")).toBe("n-code-3-more")
    expect(slugify("x".repeat(200))).toHaveLength(80)
    expect(slugify("!!!")).toBe("")
  })

  it("suggests a title from what was picked", () => {
    expect(defaultQuizTitle([{ figure: { kind: "rect", w: 1, h: 2 } }, { figure: { kind: "triangle", a: 1, b: 2 } }])).toBe("Shape Practice")
    expect(defaultQuizTitle([{ figure: null }, { figure: { kind: "rect", w: 1, h: 2 } }])).toBe("Math Practice")
    expect(defaultQuizTitle([])).toBe("Math Practice")
  })
})

describe("request and candidate labels", () => {
  it("reads a request as generating, ready or failed", () => {
    expect(requestOutcome(request({ status: "queued", candidateCount: 0, validCount: 0 }))).toBe("generating")
    expect(requestOutcome(request({ status: "processing" }))).toBe("generating")
    expect(requestOutcome(request({}))).toBe("ready")
    expect(requestOutcome(request({ validCount: 0 }))).toBe("failed")
    expect(requestOutcome(request({ candidateCount: 0, validCount: 0 }))).toBe("failed")
  })

  it("polls only while something is pending", () => {
    expect(hasPending([request({}), request({ status: "queued" })])).toBe(true)
    expect(hasPending([request({}), request({ validCount: 0 })])).toBe(false)
    expect(hasPending([])).toBe(false)
  })

  it.each([
    [{ status: "in_review", testVersionId: null }, ["warn", "To review"]],
    [{ status: "approved", testVersionId: null }, ["good", "Approved"]],
    [{ status: "approved", testVersionId: "v1" }, ["teal", "In a quiz"]],
    [{ status: "rejected", testVersionId: null }, ["bad", "Rejected"]],
    [{ status: "regeneration_requested", testVersionId: null }, ["", "Asked again"]],
    [{ status: "draft", testVersionId: null }, ["", "Draft"]],
  ] as const)("labels %j", (candidate, chip) => {
    expect(candidateChip(candidate)).toEqual(chip)
  })

  it("counts questions", () => {
    expect([questionCount(1), questionCount(5)]).toEqual(["1 question", "5 questions"])
  })
})
```

`packages/admin/src/lib/math-errors.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import { ApiError } from "./api-client.js"
import { describeMathError } from "./math-errors.js"

const problem = (type: string, title = "Server title", status = 409) => new ApiError({ type, title, status })

describe("describeMathError", () => {
  it.each([
    ["invalid_candidate_transition", "This question was already decided. Reload the list."],
    ["quiz_exists", "A quiz with this title already exists."],
    ["invalid_candidate_selection", "One of these questions changed or is already in a quiz. Reload the list."],
    ["math_candidate_not_found", "That question isn't here any more."],
  ])("explains %s", (type, text) => {
    expect(describeMathError(problem(type))).toBe(text)
  })

  it("falls back to the server's title, then to a plain sentence", () => {
    expect(describeMathError(problem("invalid_math_request", "The math request failed validation.", 400))).toBe("The math request failed validation.")
    expect(describeMathError(new Error("boom"))).toBe("Something went wrong. Try again.")
    expect(describeMathError("x")).toBe("Something went wrong. Try again.")
  })
})
```

`packages/admin/src/lib/math-candidates-api.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  createMathGenerationRequest,
  getMathCandidate,
  importMathCandidates,
  listMathCandidatePage,
  listMathGenerationRequests,
  reviewMathCandidate,
} from "./math-candidates-api.js"

function stubFetch(body: unknown = {}, status = 200) {
  const fetch = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
    Promise.resolve(Response.json(body, { status })),
  )

  vi.stubGlobal("fetch", fetch)

  return fetch
}
const call = (fetch: ReturnType<typeof stubFetch>) => ({
  url: fetch.mock.calls[0]?.[0],
  init: fetch.mock.calls[0]?.[1],
})
const ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("math candidates api", () => {
  it("posts a generation request with the fixed brief fields", async () => {
    const fetch = stubFetch({ requestId: ID, status: "queued", candidatesUrl: "/x" })

    await createMathGenerationRequest({ templateCode: "triangle-third-angle-v1", count: 3, level: "primary-step-2", objectiveTags: ["angles"], solutionPolicy: "hidden" })

    const { url, init } = call(fetch)

    expect(url).toBe("/api/admin/math/generation-requests")
    expect(init?.method).toBe("POST")
    expect(JSON.parse(String(init?.body))).toEqual({
      templateCode: "triangle-third-angle-v1",
      count: 3,
      curriculumBrief: { level: "primary-step-2", objectiveTags: ["angles"], language: "en", difficulty: "introductory", solutionPolicy: "hidden" },
    })
  })

  it("lists requests and candidates with their filters in a fixed order", async () => {
    let fetch = stubFetch({ items: [], nextCursor: null })

    await listMathGenerationRequests(ID)
    expect(call(fetch).url).toBe(`/api/admin/math/generation-requests?limit=25&cursor=${ID}`)

    fetch = stubFetch({ items: [], nextCursor: null })
    await listMathCandidatePage({ status: "approved", unimported: true }, { limit: 100 })
    expect(call(fetch).url).toBe("/api/admin/math/candidates?status=approved&unimported=true&limit=100")

    fetch = stubFetch({ items: [], nextCursor: null })
    await listMathCandidatePage({ status: "in_review", requestId: ID }, { cursor: ID })
    expect(call(fetch).url).toBe(`/api/admin/math/candidates?status=in_review&requestId=${ID}&cursor=${ID}`)

    fetch = stubFetch({ items: [], nextCursor: null })
    await listMathCandidatePage({})
    expect(call(fetch).url).toBe("/api/admin/math/candidates")
  })

  it("reads a candidate without caching and never asks for the raw output", async () => {
    const fetch = stubFetch({})

    await getMathCandidate(ID)

    expect(call(fetch).url).toBe(`/api/admin/math/candidates/${ID}`)
    expect(call(fetch).init?.cache).toBe("no-store")
  })

  it("sends a decision, leaving out an empty note", async () => {
    let fetch = stubFetch({})

    await reviewMathCandidate(ID, "regeneration_requested", "Too easy")
    expect(call(fetch).url).toBe(`/api/admin/math/candidates/${ID}/review`)
    expect(call(fetch).init?.method).toBe("PATCH")
    expect(JSON.parse(String(call(fetch).init?.body))).toEqual({ decision: "regeneration_requested", reason: "Too easy" })

    fetch = stubFetch({})
    await reviewMathCandidate(ID, "approved")
    expect(JSON.parse(String(call(fetch).init?.body))).toEqual({ decision: "approved" })
  })

  it("imports with the quiz fields", async () => {
    const fetch = stubFetch({ testId: "t", versionId: "v", version: 1 })

    await importMathCandidates({ candidateIds: [ID], title: "Shapes", slug: "shapes", durationSeconds: 600, level: "primary-step-1" })

    expect(call(fetch).url).toBe("/api/admin/math/imports")
    expect(JSON.parse(String(call(fetch).init?.body))).toEqual({ candidateIds: [ID], title: "Shapes", slug: "shapes", durationSeconds: 600, level: "primary-step-1" })
  })
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @pp/admin exec vitest run src/lib/math-patterns.test.ts src/lib/math-errors.test.ts src/lib/math-candidates-api.test.ts`
Expected: FAIL: unresolved imports (`./math-patterns.js`, `./math-errors.js`, `./math-types.js`) and missing exports.

- [ ] **Step 3: Implement the types and the api**

`packages/admin/src/lib/math-types.ts`:

```ts
import type {
  ContentBlock,
  GeometryFigure,
  MathProblemSpec,
  ValidationResult,
} from "@pp/common"

export type MathTemplateCode =
  | "fraction-addition-v1"
  | "percentage-of-quantity-v1"
  | "rectangle-area-v1"
  | "triangle-third-angle-v1"
export type MathLevel = "primary-step-1" | "primary-step-2"
export type MathSolutionPolicy = "after_test" | "hidden"
export type MathCandidateStatus =
  | "draft"
  | "in_review"
  | "approved"
  | "rejected"
  | "regeneration_requested"
export type MathReviewDecision = "approved" | "rejected" | "regeneration_requested"

export interface MathRequestInput {
  readonly templateCode: MathTemplateCode
  readonly count: number
  readonly level: MathLevel
  readonly objectiveTags: string[]
  readonly solutionPolicy: MathSolutionPolicy
}

export interface MathImportInput {
  readonly candidateIds: string[]
  readonly title: string
  readonly slug: string
  readonly durationSeconds: number
  readonly level: MathLevel
}

export interface MathGenerationRequest {
  readonly id: string
  readonly templateId: string | null
  readonly parameters: {
    readonly templateCode?: string
    readonly count?: number
    readonly curriculumBrief?: { readonly level?: string }
    readonly replacesCandidateId?: string
  }
  readonly provider: string
  readonly model: string
  readonly promptTemplateVersion: string
  readonly seed: string
  readonly createdAt: string
  readonly status: "queued" | "processing" | "completed"
  readonly candidateCount: number
  readonly validCount: number
  readonly inReviewCount: number
}

export interface MathRequestPage {
  readonly items: MathGenerationRequest[]
  readonly nextCursor: string | null
}

export interface MathCandidateChoice {
  readonly label: string
  readonly labelBlocks: ContentBlock[]
  readonly isCorrect: boolean
}

export interface MathCandidateSummary {
  readonly id: string
  readonly requestId: string
  readonly status: MathCandidateStatus
  readonly promptBlocks: ContentBlock[] | null
  readonly choices: MathCandidateChoice[] | null
  readonly solutionBlocks: ContentBlock[] | null
  readonly contentHash: string
  readonly validation:
    | (ValidationResult & {
        readonly source: "provider" | "math" | "presentation" | "duplicate"
      })
    | null
  readonly reviewReason: string | null
  readonly reviewerSubject: string | null
  readonly reviewedAt: string | null
  readonly testVersionId: string | null
  readonly createdAt: string
  readonly family: string | null
  readonly figure: GeometryFigure | null
}

export interface MathCandidateCheck {
  readonly id: "answer" | "choices" | "wording" | "formulas" | "figure"
  readonly label: string
  readonly passed: boolean
}

export interface MathCandidateDetail extends MathCandidateSummary {
  readonly canonicalSpec: MathProblemSpec | null
  readonly provenance: {
    readonly templateId: string | null
    readonly provider: string
    readonly model: string
    readonly promptTemplateVersion: string
    readonly seed: string
  }
  readonly checks: MathCandidateCheck[]
}

export interface MathCandidatePage {
  readonly items: MathCandidateSummary[]
  readonly nextCursor: string | null
}
```

`packages/admin/src/lib/math-candidates-api.ts` (replaces the moved file):

```ts
import { apiFetch } from "./api-client.js"
import type {
  MathCandidateDetail,
  MathCandidatePage,
  MathCandidateStatus,
  MathImportInput,
  MathRequestInput,
  MathRequestPage,
  MathReviewDecision,
} from "./math-types.js"

export type * from "./math-types.js"

const base = "/admin/math"

function withQuery(path: string, params: Record<string, string | number | undefined>) {
  const query = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      query.set(key, String(value))
    }
  }

  return query.size > 0 ? `${path}?${query}` : path
}

const candidatePath = (id: string) => `${base}/candidates/${encodeURIComponent(id)}`

export function listMathGenerationRequests(cursor?: string, signal?: AbortSignal) {
  return apiFetch<MathRequestPage>(
    withQuery(`${base}/generation-requests`, { limit: 25, cursor }),
    { signal },
  )
}

export function createMathGenerationRequest(input: MathRequestInput) {
  return apiFetch<{ requestId: string; status: "queued"; candidatesUrl: string }>(
    `${base}/generation-requests`,
    {
      method: "POST",
      body: JSON.stringify({
        templateCode: input.templateCode,
        count: input.count,
        curriculumBrief: {
          level: input.level,
          objectiveTags: input.objectiveTags,
          language: "en",
          difficulty: "introductory",
          solutionPolicy: input.solutionPolicy,
        },
      }),
    },
  )
}

export function listMathCandidatePage(
  filter: { status?: MathCandidateStatus; requestId?: string; unimported?: boolean },
  page: { cursor?: string; limit?: number } = {},
  signal?: AbortSignal,
) {
  return apiFetch<MathCandidatePage>(
    withQuery(`${base}/candidates`, {
      status: filter.status,
      requestId: filter.requestId,
      unimported: filter.unimported ? "true" : undefined,
      limit: page.limit,
      cursor: page.cursor,
    }),
    { cache: "no-store", signal },
  )
}

export function getMathCandidate(id: string, signal?: AbortSignal) {
  return apiFetch<MathCandidateDetail>(candidatePath(id), { cache: "no-store", signal })
}

export function reviewMathCandidate(id: string, decision: MathReviewDecision, reason?: string) {
  return apiFetch<MathCandidateDetail>(`${candidatePath(id)}/review`, {
    method: "PATCH",
    body: JSON.stringify({ decision, reason }),
  })
}

export function importMathCandidates(input: MathImportInput) {
  return apiFetch<{ testId: string; versionId: string; version: number }>(
    `${base}/imports`,
    { method: "POST", body: JSON.stringify(input) },
  )
}
```

(`JSON.stringify` drops an `undefined` `reason`, which is what the test expects.)

- [ ] **Step 4: Implement the pure rules**

`packages/admin/src/lib/math-patterns.ts`:

```ts
import type { GeometryFigure } from "@pp/common"
import type {
  MathCandidateStatus,
  MathGenerationRequest,
  MathImportInput,
  MathLevel,
  MathRequestInput,
  MathTemplateCode,
} from "./math-types.js"

export const MATH_PATTERNS = [
  { code: "fraction-addition-v1", label: "Adding fractions", tag: "fractions" },
  { code: "percentage-of-quantity-v1", label: "Percentage of a quantity", tag: "percentages" },
  { code: "rectangle-area-v1", label: "Area of a rectangle", tag: "area" },
  { code: "triangle-third-angle-v1", label: "Angles in a triangle", tag: "angles" },
] as const satisfies readonly { code: MathTemplateCode; label: string; tag: string }[]

export const MATH_LEVELS = [
  { value: "primary-step-1", label: "Step 1" },
  { value: "primary-step-2", label: "Step 2" },
] as const satisfies readonly { value: MathLevel; label: string }[]

const TAG = /^[a-z0-9][a-z0-9:-]{0,79}$/u

export const tagFor = (code: string) =>
  MATH_PATTERNS.find((pattern) => pattern.code === code)?.tag ?? ""
export const patternLabel = (code?: string) =>
  MATH_PATTERNS.find((pattern) => pattern.code === code)?.label ?? "Math questions"
export const levelLabel = (level?: string) =>
  MATH_LEVELS.find((entry) => entry.value === level)?.label ?? ""
export const questionCount = (n: number) => (n === 1 ? "1 question" : `${n} questions`)

/** Lower-case words joined by single dashes; empty when no letter or digit is left. */
export function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 80)
    .replace(/-+$/u, "")
}

export function parseTags(text: string): string[] {
  return text
    .split(",")
    .map((tag) => tag.trim().toLowerCase().replace(/\s+/gu, "-"))
    .filter((tag) => tag !== "")
}

export interface RequestFormValues {
  readonly templateCode: string
  readonly count: string
  readonly level: string
  readonly tags: string
  readonly solutionPolicy: string
}
export interface RequestFormErrors {
  count?: string
  tags?: string
  form?: string
}

export function validateRequestForm(
  raw: RequestFormValues,
): { ok: true; input: MathRequestInput } | { ok: false; errors: RequestFormErrors } {
  const errors: RequestFormErrors = {}
  const pattern = MATH_PATTERNS.find((entry) => entry.code === raw.templateCode)
  const level = MATH_LEVELS.find((entry) => entry.value === raw.level)
  const count = Number(raw.count)
  const tags = parseTags(raw.tags)

  if (!pattern || !level) {
    errors.form = "Choose a pattern and a level."
  }

  if (raw.count.trim() === "" || !Number.isInteger(count) || count < 1 || count > 20) {
    errors.count = "Choose a number from 1 to 20."
  }

  if (tags.length === 0) {
    errors.tags = "Add at least one learning goal."
  } else if (tags.length > 10) {
    errors.tags = "Use at most 10 learning goals."
  } else if (!tags.every((tag) => TAG.test(tag))) {
    errors.tags = "Use letters, numbers, colons and dashes, separated by commas."
  }

  if (!pattern || !level || errors.count || errors.tags) {
    return { ok: false, errors }
  }

  return {
    ok: true,
    input: {
      templateCode: pattern.code,
      count,
      level: level.value,
      objectiveTags: tags,
      solutionPolicy: raw.solutionPolicy === "hidden" ? "hidden" : "after_test",
    },
  }
}

export interface ImportFormValues {
  readonly candidateIds: string[]
  readonly title: string
  readonly minutes: string
  readonly level: string
}

export function validateImportForm(
  raw: ImportFormValues,
): { ok: true; input: MathImportInput } | { ok: false; error: string } {
  const title = raw.title.trim()
  const minutes = Number(raw.minutes)
  const slug = slugify(title)
  const level = MATH_LEVELS.find((entry) => entry.value === raw.level)
  const fail = (error: string) => ({ ok: false as const, error })

  if (raw.candidateIds.length === 0) {
    return fail("Choose at least one question.")
  }

  if (title === "") {
    return fail("Enter a quiz title.")
  }

  if (title.length > 120) {
    return fail("Keep the title under 120 characters.")
  }

  if (slug === "") {
    return fail("Use letters or numbers in the title.")
  }

  if (raw.minutes.trim() === "" || !Number.isInteger(minutes) || minutes < 1) {
    return fail("The time limit must be at least 1 minute.")
  }

  if (minutes > 600) {
    return fail("The time limit can be at most 600 minutes.")
  }

  return {
    ok: true,
    input: {
      candidateIds: raw.candidateIds,
      title,
      slug,
      durationSeconds: minutes * 60,
      level: level?.value ?? "primary-step-1",
    },
  }
}

export function defaultQuizTitle(items: ReadonlyArray<{ figure: GeometryFigure | null }>): string {
  return items.length > 0 && items.every((item) => item.figure) ? "Shape Practice" : "Math Practice"
}

export type RequestOutcome = "generating" | "ready" | "failed"

export function requestOutcome(request: MathGenerationRequest): RequestOutcome {
  if (request.status !== "completed") {
    return "generating"
  }

  return request.validCount === 0 ? "failed" : "ready"
}

export const REQUEST_CHIP: Record<RequestOutcome, readonly [string, string]> = {
  generating: ["warn", "Generating"],
  ready: ["good", "Ready"],
  failed: ["bad", "Failed"],
}

export const hasPending = (items: readonly MathGenerationRequest[]) =>
  items.some((request) => requestOutcome(request) === "generating")

const CANDIDATE_CHIP: Record<MathCandidateStatus, readonly [string, string]> = {
  in_review: ["warn", "To review"],
  approved: ["good", "Approved"],
  rejected: ["bad", "Rejected"],
  regeneration_requested: ["", "Asked again"],
  draft: ["", "Draft"],
}

/** The prototype's "In a quiz" is an approved candidate that has a draft. */
export function candidateChip(candidate: {
  status: MathCandidateStatus
  testVersionId: string | null
}): readonly [string, string] {
  return candidate.status === "approved" && candidate.testVersionId
    ? ["teal", "In a quiz"]
    : CANDIDATE_CHIP[candidate.status]
}
```

`packages/admin/src/lib/math-errors.ts`:

```ts
import { ApiError } from "./api-client.js"

const TEXT: Record<string, string> = {
  invalid_candidate_transition: "This question was already decided. Reload the list.",
  quiz_exists: "A quiz with this title already exists.",
  invalid_candidate_selection: "One of these questions changed or is already in a quiz. Reload the list.",
  math_candidate_not_found: "That question isn't here any more.",
}

/** Plain words for an admin; the server's title when there is no special text. */
export function describeMathError(error: unknown): string {
  if (error instanceof ApiError) {
    return TEXT[error.problem.type] ?? error.problem.title
  }

  return "Something went wrong. Try again."
}
```

- [ ] **Step 5: Run to verify they pass, then the package gate**

Run: `pnpm --filter @pp/admin exec vitest run src/lib/math-patterns.test.ts src/lib/math-errors.test.ts src/lib/math-candidates-api.test.ts`
Expected: PASS. The package typecheck fails until Task 15 (the moved pages still import functions that no longer exist, `listMathCandidates` and `getMathCandidateRawOutput`, and `MathFrame` links to a route Task 15 adds). Do not run the typecheck gate before Task 15.

- [ ] **Step 6: Commit**

```bash
git add packages/admin/src/lib
git commit -m "feat(admin): math api client, labels, form rules and error text"
```

---

### Task 12: Candidate review components: figure view, learner preview, checks, actions

**Files:**
- Create: `packages/admin/src/lib/figure-adapter.ts`, `components/GeometryFigureView.tsx`, `CandidateView.tsx`, `CandidateChecks.tsx`, `ReviewActions.tsx`
- Modify: `packages/admin/src/test/renderWithRouter.tsx` (paths)
- Test: `packages/admin/src/components/candidate-review.test.tsx`

**Interfaces:**
- Consumes: Task 11 types (`MathCandidateChoice`, `MathCandidateCheck`, `MathReviewDecision`), `MathContent` (A-1), `Icon` (A-4), `renderFigure` (A-5).
- Produces:
  - `figureMarkup(figure: GeometryFigure): { svg: string; alt: string; caption: string }` (the only file that knows the renderer).
  - `GeometryFigureView({ figure })`, `CandidateView({ prompt, figure, choices, solution })`, `CandidateChecks({ checks, errors })`, `ReviewActions({ busy, canApprove, onDecide(decision, reason) })`.
  - `PATHS` in `renderWithRouter.tsx` gains `/candidates/new`, `/candidates/review`, `/candidates/import`, `/candidates/$candidateId`, `/quizzes/$testId` (the last only if it is missing).

- [ ] **Step 1: Add the paths to the router test helper**

In `packages/admin/src/test/renderWithRouter.tsx`, add to the `PATHS` array (leave existing entries): `"/candidates/new", "/candidates/review", "/candidates/import", "/candidates/$candidateId"`, and `"/quizzes/$testId"` if it is not already listed.

- [ ] **Step 2: Write the failing test** (`packages/admin/src/components/candidate-review.test.tsx`)

```tsx
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import "../i18n.js"
import type { MathCandidateChoice } from "../lib/math-types.js"
import { CandidateChecks } from "./CandidateChecks.js"
import { CandidateView } from "./CandidateView.js"
import { GeometryFigureView } from "./GeometryFigureView.js"
import { ReviewActions } from "./ReviewActions.js"

const text = (value: string) => ({ kind: "text" as const, value })
const choice = (label: string, isCorrect = false): MathCandidateChoice => ({
  label,
  labelBlocks: [text(label)],
  isCorrect,
})

describe("GeometryFigureView", () => {
  it("draws the figure from its numbers, describes it and says it is not to scale", () => {
    render(<GeometryFigureView figure={{ kind: "rect", w: 8, h: 5 }} />)

    expect(screen.getByRole("img", { name: /8.*5|5.*8/u })).toBeInTheDocument()
    expect(screen.getByText(/not drawn to scale/iu)).toBeInTheDocument()
  })
})

describe("CandidateView", () => {
  it("shows what learners see: prompt, figure, lettered choices, the right one marked, and the solution", () => {
    render(
      <CandidateView
        prompt={[text("What is the area of this rectangle?")]}
        figure={{ kind: "rect", w: 8, h: 5 }}
        choices={[choice("13 cm²"), choice("40 cm²", true)]}
        solution={[text("Area is length times width.")]}
      />,
    )

    expect(screen.getByText("What learners see")).toBeInTheDocument()
    expect(screen.getByText("What is the area of this rectangle?")).toBeInTheDocument()
    expect(screen.getByRole("img")).toBeInTheDocument()
    expect(screen.getByText("A")).toBeInTheDocument()
    expect(screen.getByText("40 cm²").closest(".lchoice")).toHaveClass("ok")
    expect(screen.getByText("13 cm²").closest(".lchoice")).not.toHaveClass("ok")
    expect(screen.getAllByText("Correct")).toHaveLength(1)
    expect(screen.getByText("Worked solution")).toBeInTheDocument()
    expect(screen.getByText("Area is length times width.")).toBeInTheDocument()
  })

  it("says so when there is no presentation or solution, and draws no figure", () => {
    render(<CandidateView prompt={null} figure={null} choices={null} solution={null} />)

    expect(screen.getByText("No learner presentation is available.")).toBeInTheDocument()
    expect(screen.getByText("No worked solution is available.")).toBeInTheDocument()
    expect(screen.queryByRole("img")).not.toBeInTheDocument()
  })
})

describe("CandidateChecks", () => {
  it("lists every check as Passed or Failed and explains why a candidate was held back", () => {
    render(
      <CandidateChecks
        checks={[
          { id: "answer", label: "Answer recomputed", passed: true },
          { id: "wording", label: "Wording matches the pattern", passed: false },
        ]}
        errors={["The angles in the question text do not match the figure."]}
      />,
    )

    expect(screen.getByText("Answer recomputed").parentElement).toHaveTextContent("Passed")
    expect(screen.getByText("Wording matches the pattern").parentElement).toHaveTextContent("Failed")
    expect(screen.getByText("The angles in the question text do not match the figure.")).toBeInTheDocument()
  })

  it("shows no explanation block when nothing failed", () => {
    render(<CandidateChecks checks={[{ id: "answer", label: "Answer recomputed", passed: true }]} errors={[]} />)

    expect(screen.queryByText("Why it was held back")).not.toBeInTheDocument()
  })
})

describe("ReviewActions", () => {
  it("passes the decision and the trimmed note", async () => {
    const onDecide = vi.fn()

    render(<ReviewActions busy={false} canApprove onDecide={onDecide} />)
    await userEvent.type(screen.getByLabelText("Note (optional)"), "  Too easy  ")
    await userEvent.click(screen.getByRole("button", { name: "Ask again" }))
    await userEvent.click(screen.getByRole("button", { name: "Approve" }))
    await userEvent.click(screen.getByRole("button", { name: "Reject" }))

    expect(onDecide.mock.calls).toEqual([
      ["regeneration_requested", "Too easy"],
      ["approved", "Too easy"],
      ["rejected", "Too easy"],
    ])
  })

  it("blocks Approve with the reason while a check failed, but not the other two", async () => {
    const onDecide = vi.fn()

    render(<ReviewActions busy={false} canApprove={false} onDecide={onDecide} />)

    const approve = screen.getByRole("button", { name: "Approve" })

    expect(approve).toBeDisabled()
    expect(approve).toHaveAccessibleDescription("A failed check blocks approval.")
    expect(screen.getByRole("button", { name: "Ask again" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Reject" })).toBeEnabled()
    await userEvent.click(approve)
    expect(onDecide).not.toHaveBeenCalled()
  })

  it("disables all three while a decision is being saved", () => {
    render(<ReviewActions busy canApprove onDecide={vi.fn()} />)

    for (const name of ["Approve", "Ask again", "Reject"]) {
      expect(screen.getByRole("button", { name })).toBeDisabled()
    }
  })
})
```

- [ ] **Step 3: Run to verify it fails**

Run: `pnpm --filter @pp/admin exec vitest run src/components/candidate-review.test.tsx`
Expected: FAIL: unresolved component imports.

- [ ] **Step 4: Implement**

`packages/admin/src/lib/figure-adapter.ts`:

```ts
import { renderFigure, type GeometryFigure } from "@pp/common"

export interface FigureMarkup {
  readonly svg: string
  readonly alt: string
  readonly caption: string
}

/** The only file that knows the shared renderer's names (A-5). */
export function figureMarkup(figure: GeometryFigure): FigureMarkup {
  return renderFigure(figure)
}
```

`packages/admin/src/components/GeometryFigureView.tsx`:

```tsx
import type { GeometryFigure } from "@pp/common"
import type { JSX } from "react"
import { figureMarkup } from "../lib/figure-adapter.js"

export function GeometryFigureView({ figure }: { readonly figure: GeometryFigure }): JSX.Element {
  const { svg, alt, caption } = figureMarkup(figure)

  return (
    <figure className="fig" role="img" aria-label={alt}>
      {/* Drawn from whole numbers by the shared renderer, never from free text. */}
      <div aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />
      <figcaption>{caption}</figcaption>
    </figure>
  )
}
```

`packages/admin/src/components/CandidateView.tsx`:

```tsx
import type { ContentBlock, GeometryFigure } from "@pp/common"
import type { JSX } from "react"
import type { MathCandidateChoice } from "../lib/math-types.js"
import { GeometryFigureView } from "./GeometryFigureView.js"
import { MathContent } from "./MathContent.js"

export interface CandidateViewProps {
  readonly prompt: readonly ContentBlock[] | null
  readonly figure: GeometryFigure | null
  readonly choices: readonly MathCandidateChoice[] | null
  readonly solution: readonly ContentBlock[] | null
}

export function CandidateView({ prompt, figure, choices, solution }: CandidateViewProps): JSX.Element {
  return (
    <div className="stack lg">
      <div className="card learner">
        <p className="eyebrow">What learners see</p>
        <p className="lprompt">
          {prompt?.length ? <MathContent blocks={prompt} /> : "No learner presentation is available."}
        </p>
        {figure ? <GeometryFigureView figure={figure} /> : null}
        {choices?.map((choice, index) => (
          <div key={index} className={choice.isCorrect ? "lchoice ok" : "lchoice"}>
            <b>{"ABCDEFGH"[index] ?? index + 1}</b>
            <span className="break">
              <MathContent blocks={choice.labelBlocks.length > 0 ? choice.labelBlocks : [{ kind: "text", value: choice.label }]} />
            </span>
            {choice.isCorrect ? <span className="chip good" style={{ marginLeft: "auto" }}>Correct</span> : null}
          </div>
        ))}
      </div>
      <div className="card">
        <p className="eyebrow">Worked solution</p>
        {solution?.length ? <MathContent blocks={solution} /> : <p className="hint">No worked solution is available.</p>}
      </div>
    </div>
  )
}
```

`packages/admin/src/components/CandidateChecks.tsx`:

```tsx
import type { JSX } from "react"
import type { MathCandidateCheck } from "../lib/math-types.js"
import { Icon } from "./Icon.js"

export function CandidateChecks({
  checks,
  errors,
}: {
  readonly checks: readonly MathCandidateCheck[]
  readonly errors: readonly string[]
}): JSX.Element {
  return (
    <div className="card stack">
      <h2 className="h2">Checks</h2>
      {checks.map((check) => (
        <div className="row" key={check.id}>
          <span className={`chip ${check.passed ? "good" : "bad"}`}>
            <Icon name={check.passed ? "check" : "x"} size="sm" />
            {check.passed ? "Passed" : "Failed"}
          </span>
          <span>{check.label}</span>
        </div>
      ))}
      {errors.length > 0 ? (
        <div className="stack">
          <p className="eyebrow">Why it was held back</p>
          <ul>
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
```

`packages/admin/src/components/ReviewActions.tsx`:

```tsx
import type { JSX, MouseEvent } from "react"
import type { MathReviewDecision } from "../lib/math-types.js"

export interface ReviewActionsProps {
  readonly busy: boolean
  readonly canApprove: boolean
  readonly onDecide: (decision: MathReviewDecision, reason: string) => void
}

export function ReviewActions({ busy, canApprove, onDecide }: ReviewActionsProps): JSX.Element {
  // The note is read from the form at click time, so no state is kept here.
  const decide = (decision: MathReviewDecision) => (event: MouseEvent<HTMLButtonElement>) => {
    const note = new FormData(event.currentTarget.form ?? undefined).get("reason")

    onDecide(decision, typeof note === "string" ? note.trim() : "")
  }

  return (
    <form className="card stack" noValidate onSubmit={(event) => { event.preventDefault() }}>
      <div className="field">
        <label htmlFor="reason">Note (optional)</label>
        <textarea className="input" id="reason" name="reason" rows={2} maxLength={2000} />
      </div>
      <div className="actions">
        <button type="button" className="btn" disabled={busy || !canApprove} aria-describedby={canApprove ? undefined : "whyno"} onClick={decide("approved")}>Approve</button>
        <button type="button" className="btn sec" disabled={busy} onClick={decide("regeneration_requested")}>Ask again</button>
        <button type="button" className="btn danger sec" disabled={busy} onClick={decide("rejected")}>Reject</button>
      </div>
      {canApprove ? null : <p className="reason" id="whyno">A failed check blocks approval.</p>}
    </form>
  )
}
```

- [ ] **Step 5: Run to verify it passes**

Run: `pnpm --filter @pp/admin exec vitest run src/components/candidate-review.test.tsx`
Expected: PASS. If the figure test fails because the renderer names differ (A-5), fix `figure-adapter.ts` only. Mutation check, once, then revert: remove `disabled={busy || !canApprove}`'s `!canApprove`; the failed-check test must fail.

- [ ] **Step 6: Commit**

```bash
git add packages/admin/src/lib/figure-adapter.ts packages/admin/src/components packages/admin/src/test
git commit -m "feat(admin): candidate review components with figure, checks and actions"
```

---

### Task 13: Requests list and New request

**Files:**
- Create: `packages/admin/src/components/MathFrame.tsx`, `MathField.tsx`, `MathRequestList.tsx`, `NewRequestForm.tsx`
- Replace: `packages/admin/src/pages/_shell.candidates.index.tsx`
- Create: `packages/admin/src/pages/_shell.candidates.new.tsx`
- Test: `packages/admin/src/components/math-requests.test.tsx`, `packages/admin/src/pages/candidates-screens.test.tsx` (created here, extended in Tasks 14 and 15)

**Interfaces:**
- Consumes: Tasks 11, 12; `renderWithRouter` (A-4), `showToast`, `Route` helpers from TanStack.
- Produces:
  - `MathFrame({ tab: "requests" | "review" | "import", children })` (page head "Math questions", the **New request** link, the three tab links; the `<h1>` has `tabIndex={-1} data-title`), `MathEmpty({ title, text?, children? })`.
  - `MathField({ id, label, hint?, error?, children: (props: { id; "aria-describedby"; "aria-invalid" }) => JSX })` (the error region stays mounted and is a live alert).
  - `MathRequestList({ items, dayOf })`, `NewRequestForm({ pattern, onPatternChange, errors, busy, onSubmit })`.
  - `RequestsScreen({ page, cursor, refresh })` (polls `refresh` every 3 s only while a request is pending) and `NewRequestScreen({ send })` exported from their page files; routes `/candidates/` and `/candidates/new`.

- [ ] **Step 1: Write the failing component test** (`packages/admin/src/components/math-requests.test.tsx`)

```tsx
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import "../i18n.js"
import type { MathGenerationRequest } from "../lib/math-types.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { MathField } from "./MathField.js"
import { MathFrame } from "./MathFrame.js"
import { MathRequestList } from "./MathRequestList.js"
import { NewRequestForm } from "./NewRequestForm.js"

const request = (over: Partial<MathGenerationRequest>): MathGenerationRequest => ({
  id: "r1", templateId: null, parameters: { templateCode: "rectangle-area-v1", count: 5, curriculumBrief: { level: "primary-step-1" } },
  provider: "local", model: "template-v1", promptTemplateVersion: "1", seed: "s", createdAt: "2026-12-02T08:00:00Z",
  status: "completed", candidateCount: 5, validCount: 5, inReviewCount: 4, ...over,
})

describe("MathFrame", () => {
  it("names the page, offers New request and marks the current tab", () => {
    renderWithRouter(<MathFrame tab="review"><p>Body</p></MathFrame>, "/candidates/review")

    expect(screen.getByRole("heading", { level: 1, name: "Math questions" })).toHaveAttribute("data-title")
    expect(screen.getByText("Generated, checked, then approved by you.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "New request" })).toHaveAttribute("href", "/candidates/new")
    expect(screen.getByRole("link", { name: "Review" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "Requests" })).not.toHaveAttribute("aria-current")
    expect(screen.getByText("Body")).toBeInTheDocument()
  })
})

describe("MathRequestList", () => {
  it("shows pattern, size, level, day and a status chip; only a ready request links to its queue", () => {
    renderWithRouter(
      <MathRequestList
        dayOf={() => "2 Dec"}
        items={[
          request({ id: "ready" }),
          request({ id: "gen", status: "queued", candidateCount: 0, validCount: 0, inReviewCount: 0 }),
          request({ id: "bad", validCount: 0, inReviewCount: 0 }),
          request({ id: "again", parameters: { templateCode: "triangle-third-angle-v1", count: 1, replacesCandidateId: "c9" }, candidateCount: 1, validCount: 1, inReviewCount: 1 }),
        ]}
      />,
    )

    const rows = screen.getAllByText("Area of a rectangle").map((node) => node.closest(".item")!)

    expect(within(rows[0]).getByText("Ready")).toBeInTheDocument()
    expect(rows[0]).toHaveTextContent("5 questions · Step 1 · 2 Dec · 4 to review")
    expect(rows[0].tagName).toBe("A")
    expect(rows[0]).toHaveAttribute("href", expect.stringContaining("/candidates/review?"))
    expect(rows[0]).toHaveAttribute("href", expect.stringContaining("requestId=ready"))
    expect(within(rows[1]).getByText("Generating")).toBeInTheDocument()
    expect(rows[1].tagName).toBe("DIV")
    expect(within(rows[2]).getByText("Failed")).toBeInTheDocument()
    expect(rows[2].tagName).toBe("DIV")
    expect(screen.getByText("Angles in a triangle (replacement)")).toBeInTheDocument()
  })
})

describe("MathField", () => {
  it("keeps the error region mounted and ties it to the control", () => {
    const view = render(
      <MathField id="n" label="How many (1 to 20)" error={undefined}>
        {(props) => <input {...props} />}
      </MathField>,
    )

    expect(screen.getByRole("alert")).toBeEmptyDOMElement()
    expect(screen.getByLabelText("How many (1 to 20)")).not.toHaveAttribute("aria-invalid")
    view.rerender(
      <MathField id="n" label="How many (1 to 20)" error="Choose a number from 1 to 20.">
        {(props) => <input {...props} />}
      </MathField>,
    )
    expect(screen.getByRole("alert")).toHaveTextContent("Choose a number from 1 to 20.")
    expect(screen.getByLabelText("How many (1 to 20)")).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByLabelText("How many (1 to 20)")).toHaveAccessibleDescription("Choose a number from 1 to 20.")
  })
})

describe("NewRequestForm", () => {
  it("offers the four patterns, two levels and both solution choices, then submits what was typed", async () => {
    const onSubmit = vi.fn()

    render(<NewRequestForm pattern="rectangle-area-v1" onPatternChange={vi.fn()} errors={{}} busy={false} onSubmit={onSubmit} />)

    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Adding fractions", "Percentage of a quantity", "Area of a rectangle", "Angles in a triangle", "Step 1", "Step 2",
    ])
    expect(screen.getByLabelText("Learning goals")).toHaveValue("area")
    expect(screen.getByLabelText("Show after the test")).toBeChecked()
    await userEvent.clear(screen.getByLabelText("How many (1 to 20)"))
    await userEvent.type(screen.getByLabelText("How many (1 to 20)"), "7")
    await userEvent.click(screen.getByLabelText("Keep hidden"))
    await userEvent.click(screen.getByRole("button", { name: "Generate" }))

    expect(onSubmit).toHaveBeenCalledWith({ templateCode: "rectangle-area-v1", count: "7", level: "primary-step-1", tags: "area", solutionPolicy: "hidden" })
  })

  it("reports a change of pattern, shows errors and disables the button while sending", async () => {
    const onPatternChange = vi.fn()
    const view = render(<NewRequestForm pattern="rectangle-area-v1" onPatternChange={onPatternChange} errors={{ count: "Choose a number from 1 to 20.", form: "Something went wrong. Try again." }} busy={false} onSubmit={vi.fn()} />)

    await userEvent.selectOptions(screen.getByLabelText("Pattern"), "triangle-third-angle-v1")
    expect(onPatternChange).toHaveBeenCalledWith("triangle-third-angle-v1")
    expect(screen.getByText("Choose a number from 1 to 20.")).toBeInTheDocument()
    expect(screen.getByText("Something went wrong. Try again.")).toBeInTheDocument()
    view.rerender(<NewRequestForm pattern="triangle-third-angle-v1" onPatternChange={onPatternChange} errors={{}} busy onSubmit={vi.fn()} />)
    expect(screen.getByRole("button", { name: "Generate" })).toBeDisabled()
    expect(screen.getByLabelText("Learning goals")).toHaveValue("angles")
  })
})
```

- [ ] **Step 2: Write the failing screen test** (`packages/admin/src/pages/candidates-screens.test.tsx`; Tasks 14 and 15 append)

```tsx
import { act, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import "../i18n.js"
import { ApiError } from "../lib/api-client.js"
import type { MathGenerationRequest, MathRequestInput } from "../lib/math-types.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { NewRequestScreen } from "./_shell.candidates.new.js"
import { RequestsScreen } from "./_shell.candidates.index.js"

const request = (over: Partial<MathGenerationRequest> = {}): MathGenerationRequest => ({
  id: "r1", templateId: null, parameters: { templateCode: "rectangle-area-v1", count: 2, curriculumBrief: { level: "primary-step-1" } },
  provider: "local", model: "template-v1", promptTemplateVersion: "1", seed: "s", createdAt: "2026-12-02T08:00:00Z",
  status: "completed", candidateCount: 2, validCount: 2, inReviewCount: 2, ...over,
})

afterEach(() => {
  vi.useRealTimers()
})

describe("NewRequestScreen", () => {
  it("refuses a bad count before sending, then sends the request", async () => {
    const send = vi.fn((_input: MathRequestInput) => Promise.resolve())

    renderWithRouter(<NewRequestScreen send={send} />, "/candidates/new")
    await userEvent.clear(screen.getByLabelText("How many (1 to 20)"))
    await userEvent.type(screen.getByLabelText("How many (1 to 20)"), "21")
    await userEvent.click(screen.getByRole("button", { name: "Generate" }))

    expect(screen.getByText("Choose a number from 1 to 20.")).toBeInTheDocument()
    expect(send).not.toHaveBeenCalled()

    await userEvent.clear(screen.getByLabelText("How many (1 to 20)"))
    await userEvent.type(screen.getByLabelText("How many (1 to 20)"), "3")
    await userEvent.selectOptions(screen.getByLabelText("Pattern"), "triangle-third-angle-v1")
    await userEvent.click(screen.getByRole("button", { name: "Generate" }))

    expect(send).toHaveBeenCalledWith({ templateCode: "triangle-third-angle-v1", count: 3, level: "primary-step-1", objectiveTags: ["angles"], solutionPolicy: "after_test" })
  })

  it("shows the server's problem and lets the admin try again", async () => {
    const send = vi.fn().mockRejectedValueOnce(new ApiError({ type: "invalid_math_request", title: "The math request failed validation.", status: 400 })).mockResolvedValue(undefined)

    renderWithRouter(<NewRequestScreen send={send} />, "/candidates/new")
    await userEvent.click(screen.getByRole("button", { name: "Generate" }))

    expect(await screen.findByText("The math request failed validation.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Generate" })).toBeEnabled()
    await userEvent.click(screen.getByRole("button", { name: "Generate" }))
    expect(send).toHaveBeenCalledTimes(2)
  })

  it("sends once when the button is pressed twice while sending", async () => {
    let finish: () => void = () => {}
    const send = vi.fn(() => new Promise<void>((resolve) => { finish = resolve }))

    renderWithRouter(<NewRequestScreen send={send} />, "/candidates/new")
    await userEvent.dblClick(screen.getByRole("button", { name: "Generate" }))

    expect(send).toHaveBeenCalledTimes(1)
    await act(async () => { finish() })
  })
})

describe("RequestsScreen", () => {
  it("lists requests, or invites the first one", () => {
    const view = renderWithRouter(<RequestsScreen page={{ items: [request()], nextCursor: "r0" }} cursor={undefined} refresh={vi.fn()} />, "/candidates")

    expect(screen.getByText("Area of a rectangle")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Older requests" })).toHaveAttribute("href", expect.stringContaining("cursor=r0"))
    view.unmount()
    renderWithRouter(<RequestsScreen page={{ items: [], nextCursor: null }} cursor={undefined} refresh={vi.fn()} />, "/candidates")
    expect(screen.getByText("No requests yet")).toBeInTheDocument()
    expect(screen.getByText("Ask for a first set of questions.")).toBeInTheDocument()
  })

  it("refreshes every three seconds while a request is generating, and stops when none is", () => {
    vi.useFakeTimers()
    const refresh = vi.fn()
    const view = renderWithRouter(<RequestsScreen page={{ items: [request({ status: "queued", validCount: 0, candidateCount: 0 })], nextCursor: null }} cursor={undefined} refresh={refresh} />, "/candidates")

    act(() => { vi.advanceTimersByTime(6100) })
    expect(refresh).toHaveBeenCalledTimes(2)
    view.unmount()
    refresh.mockClear()
    renderWithRouter(<RequestsScreen page={{ items: [request()], nextCursor: null }} cursor={undefined} refresh={refresh} />, "/candidates")
    act(() => { vi.advanceTimersByTime(10_000) })
    expect(refresh).not.toHaveBeenCalled()
  })
})
```

(`waitFor` is imported for Tasks 14 and 15; leave it.)

- [ ] **Step 3: Run to verify they fail**

Run: `pnpm --filter @pp/admin exec vitest run src/components/math-requests.test.tsx src/pages/candidates-screens.test.tsx`
Expected: FAIL: unresolved imports.

- [ ] **Step 4: Implement the components**

`packages/admin/src/components/MathFrame.tsx`:

```tsx
import { Link } from "@tanstack/react-router"
import type { JSX, ReactNode } from "react"

const TABS = [
  { key: "requests", to: "/candidates", label: "Requests" },
  { key: "review", to: "/candidates/review", label: "Review" },
  { key: "import", to: "/candidates/import", label: "Make a quiz" },
] as const

export function MathFrame({
  tab,
  children,
}: {
  readonly tab: (typeof TABS)[number]["key"]
  readonly children: ReactNode
}): JSX.Element {
  return (
    <div className="wrap stack lg">
      <div className="pagehead">
        <div className="grow">
          <h1 className="title break" tabIndex={-1} data-title>Math questions</h1>
          <p className="sub">Generated, checked, then approved by you.</p>
        </div>
        <div className="actions">
          <Link className="btn" to="/candidates/new">New request</Link>
        </div>
      </div>
      <nav className="seg" aria-label="Math views">
        {TABS.map((entry) => (
          <Link key={entry.key} to={entry.to} activeOptions={{ exact: true }} aria-current={tab === entry.key ? "page" : undefined}>{entry.label}</Link>
        ))}
      </nav>
      {children}
    </div>
  )
}

export function MathEmpty({
  title,
  text,
  children,
}: {
  readonly title: string
  readonly text?: string
  readonly children?: ReactNode
}): JSX.Element {
  return (
    <div className="card empty">
      <p className="h2">{title}</p>
      {text ? <p className="sub">{text}</p> : null}
      {children}
    </div>
  )
}
```

`packages/admin/src/components/MathField.tsx`:

```tsx
import type { JSX, ReactNode } from "react"

export interface FieldProps {
  readonly id: string
  readonly "aria-describedby": string
  readonly "aria-invalid"?: true
}

export function MathField({
  id,
  label,
  hint,
  error,
  children,
}: {
  readonly id: string
  readonly label: string
  readonly hint?: string
  readonly error?: string
  readonly children: (props: FieldProps) => ReactNode
}): JSX.Element {
  const describedBy = [hint ? `${id}-hint` : "", `${id}-err`].filter(Boolean).join(" ")

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, "aria-describedby": describedBy, ...(error ? { "aria-invalid": true as const } : {}) })}
      {hint ? <p className="hint" id={`${id}-hint`}>{hint}</p> : null}
      {/* Always mounted, so a message that appears later is announced. */}
      <p className="err" id={`${id}-err`} role="alert">{error ?? ""}</p>
    </div>
  )
}
```

`packages/admin/src/components/MathRequestList.tsx`:

```tsx
import { Link } from "@tanstack/react-router"
import type { JSX } from "react"
import {
  REQUEST_CHIP,
  levelLabel,
  patternLabel,
  questionCount,
  requestOutcome,
} from "../lib/math-patterns.js"
import type { MathGenerationRequest } from "../lib/math-types.js"

export function MathRequestList({
  items,
  dayOf,
}: {
  readonly items: readonly MathGenerationRequest[]
  readonly dayOf: (iso: string) => string
}): JSX.Element {
  return (
    <div className="list">
      {items.map((request) => {
        const outcome = requestOutcome(request)
        const [tone, label] = REQUEST_CHIP[outcome]
        const replacement = request.parameters.replacesCandidateId ? " (replacement)" : ""
        const body = (
          <>
            <span>
              <strong>{`${patternLabel(request.parameters.templateCode)}${replacement}`}</strong>
              <br />
              <span className="meta">
                {`${questionCount(request.parameters.count ?? request.candidateCount)} · ${levelLabel(request.parameters.curriculumBrief?.level)} · ${dayOf(request.createdAt)} · ${request.inReviewCount} to review`}
              </span>
            </span>
            <span className={`chip ${tone}`}>{label}</span>
          </>
        )

        return outcome === "ready" ? (
          <Link key={request.id} className="item noicon" to="/candidates/review" search={{ status: "in_review", requestId: request.id }}>{body}</Link>
        ) : (
          <div key={request.id} className="item noicon">{body}</div>
        )
      })}
    </div>
  )
}
```

`packages/admin/src/components/NewRequestForm.tsx`:

```tsx
import type { FormEvent, JSX } from "react"
import { MATH_LEVELS, MATH_PATTERNS, tagFor } from "../lib/math-patterns.js"
import type { RequestFormErrors, RequestFormValues } from "../lib/math-patterns.js"
import { MathField } from "./MathField.js"

const read = (data: FormData, key: string): string => {
  const value = data.get(key)

  return typeof value === "string" ? value : ""
}

export interface NewRequestFormProps {
  readonly pattern: string
  readonly onPatternChange: (code: string) => void
  readonly errors: RequestFormErrors
  readonly busy: boolean
  readonly onSubmit: (values: RequestFormValues) => void
}

export function NewRequestForm({ pattern, onPatternChange, errors, busy, onSubmit }: NewRequestFormProps): JSX.Element {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)

    onSubmit({
      templateCode: read(data, "templateCode"),
      count: read(data, "count"),
      level: read(data, "level"),
      tags: read(data, "tags"),
      solutionPolicy: read(data, "solutionPolicy"),
    })
  }

  return (
    <form className="card stack lg" noValidate onSubmit={submit}>
      <MathField id="t" label="Pattern">
        {(props) => (
          <select className="input" name="templateCode" value={pattern} onChange={(event) => { onPatternChange(event.target.value) }} {...props}>
            {MATH_PATTERNS.map((entry) => <option key={entry.code} value={entry.code}>{entry.label}</option>)}
          </select>
        )}
      </MathField>
      <div className="grid two">
        <MathField id="n" label="How many (1 to 20)" error={errors.count}>
          {(props) => <input className="input" name="count" type="number" min={1} max={20} defaultValue={5} inputMode="numeric" {...props} />}
        </MathField>
        <MathField id="lv" label="Level">
          {(props) => (
            <select className="input" name="level" defaultValue="primary-step-1" {...props}>
              {MATH_LEVELS.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}
            </select>
          )}
        </MathField>
      </div>
      <MathField id="tags" label="Learning goals" hint="Separate with commas. Difficulty is introductory. Language is English." error={errors.tags}>
        {(props) => <input key={pattern} className="input" name="tags" defaultValue={tagFor(pattern)} {...props} />}
      </MathField>
      <fieldset>
        <legend className="h2">Worked solutions</legend>
        <label className="check"><input type="radio" name="solutionPolicy" value="after_test" defaultChecked />Show after the test</label>
        <label className="check"><input type="radio" name="solutionPolicy" value="hidden" />Keep hidden</label>
      </fieldset>
      {errors.form ? <p className="err" role="alert">{errors.form}</p> : null}
      <div className="actions">
        <button className="btn" type="submit" disabled={busy} aria-busy={busy || undefined}>Generate</button>
      </div>
    </form>
  )
}
```

(The `key={pattern}` on the tags input remounts it when the pattern changes, which restores the pattern's default goal; a goal the admin typed is replaced only when they change the pattern.)

- [ ] **Step 5: Implement the two screens**

`packages/admin/src/pages/_shell.candidates.index.tsx` (replaces the moved file):

```tsx
import { Link, createFileRoute, useRouter } from "@tanstack/react-router"
import { useEffect, type JSX } from "react"
import { z } from "zod"
import { MathEmpty, MathFrame } from "../components/MathFrame.js"
import { MathRequestList } from "../components/MathRequestList.js"
import { listMathGenerationRequests } from "../lib/math-candidates-api.js"
import { hasPending } from "../lib/math-patterns.js"
import type { MathRequestPage } from "../lib/math-types.js"

const searchSchema = z.object({ cursor: z.uuid().optional().catch(undefined) })
const REFRESH_MS = 3000
const day = new Intl.DateTimeFormat("en", { day: "numeric", month: "short" })
const dayOf = (iso: string) => day.format(new Date(iso))

export function RequestsScreen({
  page,
  cursor,
  refresh,
}: {
  readonly page: MathRequestPage
  readonly cursor: string | undefined
  readonly refresh: () => void
}): JSX.Element {
  const pending = hasPending(page.items)

  // A generating request finishes within seconds; poll until none is pending.
  useEffect(() => {
    if (!pending) {
      return undefined
    }

    const timer = setInterval(refresh, REFRESH_MS)

    return () => { clearInterval(timer) }
  }, [pending, refresh])

  return (
    <MathFrame tab="requests">
      {page.items.length > 0 ? (
        <MathRequestList items={page.items} dayOf={dayOf} />
      ) : (
        <MathEmpty title="No requests yet" text="Ask for a first set of questions." />
      )}
      <div className="actions">
        {cursor ? <Link className="btn sec" to="/candidates" search={{}}>Newest requests</Link> : null}
        {page.nextCursor ? <Link className="btn sec" to="/candidates" search={{ cursor: page.nextCursor }}>Older requests</Link> : null}
      </div>
    </MathFrame>
  )
}

export const Route = createFileRoute("/_shell/candidates/")({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => ({ cursor: search.cursor }),
  loader: ({ deps, abortController }) => listMathGenerationRequests(deps.cursor, abortController.signal),
  component: RequestsRoute,
})

function RequestsRoute() {
  const page = Route.useLoaderData()
  const { cursor } = Route.useSearch()
  const router = useRouter()

  return <RequestsScreen page={page} cursor={cursor} refresh={() => void router.invalidate()} />
}
```

(`refresh` is a new function every render, so the effect re-subscribes on each render; the data changes only when the loader reruns, so the timer is not reset more often than the poll.)

`packages/admin/src/pages/_shell.candidates.new.tsx`:

```tsx
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useRef, useState, type JSX } from "react"
import { MathFrame } from "../components/MathFrame.js"
import { NewRequestForm } from "../components/NewRequestForm.js"
import { createMathGenerationRequest } from "../lib/math-candidates-api.js"
import { describeMathError } from "../lib/math-errors.js"
import { MATH_PATTERNS, validateRequestForm } from "../lib/math-patterns.js"
import type { RequestFormErrors, RequestFormValues } from "../lib/math-patterns.js"
import type { MathRequestInput } from "../lib/math-types.js"
import { showToast } from "../lib/toast.js"

export function NewRequestScreen({
  send,
}: {
  readonly send: (input: MathRequestInput) => Promise<void>
}): JSX.Element {
  const [pattern, setPattern] = useState<string>(MATH_PATTERNS[0].code)
  const [errors, setErrors] = useState<RequestFormErrors>({})
  const [busy, setBusy] = useState(false)
  const inflight = useRef(false)

  const submit = async (values: RequestFormValues) => {
    const result = validateRequestForm(values)

    if (!result.ok) {
      setErrors(result.errors)

      return
    }

    // A second press while the first is in flight must not queue a second batch.
    if (inflight.current) {
      return
    }

    inflight.current = true
    setErrors({})
    setBusy(true)

    try {
      await send(result.input)
    } catch (error) {
      setErrors({ form: describeMathError(error) })
    } finally {
      inflight.current = false
      setBusy(false)
    }
  }

  return (
    <MathFrame tab="requests">
      <h2 className="h2">New request</h2>
      <p className="sub">Four question patterns are available today.</p>
      <NewRequestForm pattern={pattern} onPatternChange={setPattern} errors={errors} busy={busy} onSubmit={(values) => { void submit(values) }} />
    </MathFrame>
  )
}

export const Route = createFileRoute("/_shell/candidates/new")({ component: NewRequestRoute })

function NewRequestRoute() {
  const navigate = useNavigate()
  const send = async (input: MathRequestInput) => {
    await createMathGenerationRequest(input)
    showToast("Request sent.")
    await navigate({ to: "/candidates" })
  }

  return <NewRequestScreen send={send} />
}
```

- [ ] **Step 6: Run to verify they pass**

Run: `pnpm --filter @pp/admin exec vitest run src/components/math-requests.test.tsx src/pages/candidates-screens.test.tsx`
Expected: PASS. (Typecheck waits for Task 15.)

- [ ] **Step 7: Commit**

```bash
git add packages/admin/src/components packages/admin/src/pages
git commit -m "feat(admin): math requests list and new request screens"
```

---

Part 3 ends here. Continue with `docs/superpowers/plans/2026-12-02-phase-4-math-generation-d.md` (Task 14 onward). The package typecheck gate stays red until Task 15 in `-d` (the moved pages still import functions this file removed); do not treat that as a defect of Tasks 11 to 13.

## Interfaces for `-d`

- `lib/math-types.ts`, `lib/math-candidates-api.ts` (`listMathGenerationRequests`, `createMathGenerationRequest`, `listMathCandidatePage`, `getMathCandidate`, `reviewMathCandidate`, `importMathCandidates`), `lib/math-patterns.ts` (`MATH_PATTERNS`, `MATH_LEVELS`, `validateRequestForm`, `validateImportForm`, `defaultQuizTitle`, `candidateChip`, `requestOutcome`, `hasPending`, `slugify`, types `RequestFormValues`, `RequestFormErrors`, `ImportFormValues`), `lib/math-errors.ts` (`describeMathError`), `lib/figure-adapter.ts` (`figureMarkup`).
- Components: `GeometryFigureView`, `CandidateView({ prompt, figure, choices, solution })`, `CandidateChecks({ checks, errors })`, `ReviewActions({ busy, canApprove, onDecide })`, `MathFrame({ tab, children })`, `MathEmpty({ title, text?, children? })`, `MathField({ id, label, hint?, error?, children })`, `MathRequestList({ items, dayOf })`, `NewRequestForm`.
- Pages: `RequestsScreen`, `NewRequestScreen`; routes `/candidates/` and `/candidates/new`. `src/test/renderWithRouter.tsx` has the five math paths. `src/pages/candidates-screens.test.tsx` exists with the imports `act, screen, waitFor`, `userEvent`, `vi`, `ApiError`, `renderWithRouter` that `-d` appends to.

## Self-review (this file)

- Spec coverage: new request form with the four patterns, 1 to 20, level, goals, solution choice (Tasks 11, 13); requests list with Generating, Ready, Failed (11, 13); the review-side components with the failed-check block (12). The remaining screens are in `-d`.
- Placeholder scan: every step has code or an exact command; unknowns are the assumptions table with a check each.
- Names: spelled the same in every task and in the interface list above.
