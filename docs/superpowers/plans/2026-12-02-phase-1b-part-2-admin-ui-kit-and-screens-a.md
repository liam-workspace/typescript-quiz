# Phase 1b, Part 2 (file 1 of 3): Admin App UI Kit and Read-Only Screens Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give `packages/admin` its shared UI kit (state components, `ConfirmDialog`, `FormField`, `ConflictBanner`, admin API client) and its read-only screens (overview, quizzes, results, learners, the moved math candidate review), then remove every trace of the admin from the learner app `packages/app`.

**Architecture:** Screens are TanStack file routes under the `/_shell` layout from part 1. Each screen file exports a plain screen component (props in, callbacks out; tested without a router where it can be) and a `loader` function; the `Route` wires them to the address bar (filters live in search params, so a filtered list is a link). The new screens use only the prototype's CSS classes. The two screens that already exist in the learner app (math candidate review, draft question editor) are moved with `cp` and a few exact edits, and keep their Tailwind classes through a layered stylesheet.

**Tech Stack:** React 19, TanStack Router (file routes), Radix (`radix-ui`: Dialog, AlertDialog), Tailwind 4.3.3 utilities only (no reset) for moved code, the prototype's plain CSS for new code, i18next with empty resources (English-only shim), zod 4, vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Decisions "Web apps", Phase 1 "Rollout"). Part 1: `docs/superpowers/plans/2026-12-02-phase-1b-admin-app-split.md` (read its Global Constraints and "What is left"). Server contract: `packages/common/src/admin-contract.ts` and `docs/superpowers/plans/2026-12-02-phase-1-security-and-admin-mcp.md` ("Interfaces for later plans"). Reference UI: `docs/prototype/split/src/{base.css,base.js,admin.css,admin.js}`.

**Three files.** This file (`...-screens-a.md`) holds Tasks 6-11: repairs, styling and i18n, API client, kit, math review move. **File 2** (`...-screens-b.md`) holds Tasks 12-14: quizzes, results, learners. **File 3** (`...-screens-c.md`) holds Tasks 15-16 (overview, learner-app clean-up) and the closing sections: Deferred, Rollout, Interfaces for later plans, Self-review. Task numbers continue part 1's 1-5. Do them in order. Paths in "Files" lists are relative to `packages/admin/` unless they start with `packages/`.

**How this plan was checked.** `pnpm install` is impossible in the environment that wrote it, so part 1's code blocks were extracted into a scratch copy of the repo (symlinked `node_modules` of `packages/app`) and every code block of this plan was run there with `vitest` and `tsc`: 167 admin tests pass, `tsc --noEmit` and `frontend-lint` are clean, and the learner-app clean-up was applied to a copy of `packages/app` (`tsc` clean, the 6 affected test files pass). Not run there, because native binaries are missing: `oxlint`, `vite build` with Tailwind, Docker. Steps that need them say so.

## Global Constraints

Part 1's Global Constraints all apply (OAuth client `quiz-admin-web`, `/api/admin/*`, light theme only, dev port 5174, not a PWA, never show data the API cannot supply, `.js` suffix on relative imports, branch `feature/admin-management` stays checked out, commit after each task, do not push). The ones this part leans on, verbatim:

- Style (enforced by `pnpm lint`): no semicolons, double quotes, trailing commas, 80 columns; oxlint rules in `oxlint.config.ts` (`curly` always, no `++`, `max-params` 3, `init-declarations`, blank lines around `if`/`return`/`export`, comments above the line and capitalised, no nested ternary); strict TS with `erasableSyntaxOnly`; `.js` suffix on relative imports.
- `frontend-lint`: `src/components/*` is stateless (no `useState`/`useEffect`/`useReducer`/`useLayoutEffect`; `useRef` ok) and must not import `pages/`, `hooks/` or a path containing `/api/`. State lives in `src/pages/*` and `src/lib/*`.
- **Code blocks below are written compactly.** After pasting a task's files run `pnpm exec oxlint --fix packages/admin && pnpm exec prettier --write packages/admin`, then the **package gate**: `pnpm --filter @pp/admin typecheck && pnpm exec oxlint packages/admin && pnpm exec frontend-lint packages/admin/src && pnpm exec prettier --check packages/admin`. Fix whatever it reports.
- `src/route.gen.ts` is generated and committed. After adding a file under `src/pages` run `pnpm --filter @pp/admin exec vite build`; `git diff` must then show only route-tree changes. A new typed `<Link to=...>` compiles only once its route file exists and the tree is regenerated, so each task creates routes before the components that link to them.
- Visible copy comes from the prototype; never show data the API cannot supply (such prototype screens are in file 3's "Deferred to plans 3-5").

New in this part:

- **No new dependency version.** Everything added to `packages/admin/package.json` is already resolved in `pnpm-lock.yaml` for `packages/app` at the same version, so `pnpm install` only links it. The admin app stays English only: no locale files, and `lint:i18n` is not extended to it.
- Tailwind is used **only** by code moved from the learner app. New files never use utility classes; they use the prototype classes (`.card`, `.list`, `.item`, `.chip`, `.btn`, ...).
- Every list screen has loading, error (with offline wording), empty and, where it pages, "Load more" with its own failure state. Loading and error states come from router defaults; empty and "not found" states are in the screen.
- Search, filters and tabs live in the address (search params validated by zod with `.catch(undefined)`); a value that is not valid is ignored, never sent to the server.

## Review Focus

Failure modes the spec implies but a happy path misses; each is pinned by a named test.

1. **The admin role is removed while the app is open.** A data call answers 403: the page says "This account is no longer a quiz admin" with a "Check again" that re-asks the server, not a blank page, not a retry loop (Task 9, `route-states.test.tsx`: "explains a role removed mid-session").
2. **Junk in the address.** `?status=nonsense`, `?testId=not-an-id`, `/learners/not-an-id`: ignored or "isn't here", and nothing reaches the server (Tasks 12 and 14, `quizzes.test.tsx` "ignores a filter value the server does not know", `results.test.tsx` "ignores an id that is not an id", `learners.test.tsx` "does not ask the server about something that is not an id").
3. **Names and choices that cannot load.** Result rows carry a learner id and no name; if the learner list fails, or the learner is past the first pages, rows read "Learner 11111111" instead of failing; if the quiz choices fail, the chosen quiz stays selectable (Task 13, `results.test.tsx`).
4. **Zero and bad values.** A rollup with `maxScore` 0 shows 0%, not NaN; a malformed timestamp shows "Unknown date", not "Invalid Date" or a thrown RangeError; an unknown answer `response` shape is "Response unavailable", not "Wrong" (Task 8 `format.test.ts`, Task 13 `results.test.tsx`).
5. **Two taps and a failed page.** "Load more" tapped twice in one frame reads one page; a failed page keeps the rows and offers a retry; an answer arriving after the screen is gone changes nothing (Task 8, `use-paged-list.test.tsx`).

## Deviations from part 1

Where reading the real code disagreed with part 1:

1. **Three defects in part 1's own code, found by running it (Task 6).** (a) `styles.test.ts` imports `*.css?raw`; Vitest returns an empty string for that, so both tests fail. (b) With no `globals`, Testing Library never cleans up between tests, so `shell.test.tsx` fails on leftover DOM (two "More" buttons). (c) `Sheet` has no `Dialog.Trigger`, and Radix returns focus only to its own trigger, so focus is lost on close; Review Focus 5 of part 1 would fail in the browser too, not just in jsdom. Task 6 fixes all three; if part 1 has not been executed yet, fold the Task 6 files into its Tasks 1 and 3 instead.
2. **Tailwind layering is not what "What is left" sketched.** Part 1 said to add the learner app's `@theme` colours. Instead `@theme inline` maps Tailwind's colour names onto the prototype's tokens (`--color-teal: var(--teal)`), so moved and new screens cannot disagree, and the prototype's accessibility-corrected values (`--clay`, `--bad`, `--faint`) win over the learner app's. Two unlayered rules (`.btn.block`, `.item.table`) are added because Tailwind generates its own `.block` and `.table` utilities (`display: block` / `table`), which would beat the prototype's classes of the same names; the layer order alone cannot fix that (Task 7).
3. **Task numbering.** Part 1's stand-in overview comment says "Task 9 replaces it"; here the overview is Task 15.
4. **`topBarFor` gets one more rule** so `/results/summary`, a tab of Results, has no Back button (Task 13; `shell.test.tsx` gains two rows).
5. **Search applies on Enter**, not on every keystroke as the prototype's filter does: each change is a route load, and a half-typed word would reload the list.
6. **The quiz status filter has no "Archived".** No archive state exists in the schema (`TEST_PROJECTION` yields only `draft` or `published`); plan 3 adds it. "Needs your attention" lists only drafts, because the math-review count and overdue assignments need APIs from plans 3-5.
7. **The "Versions" tab is not built**, not just "Who sees it": `AdminTestDetail` carries one `versionId` and the API has no versions list. The header shows the status chips and, for a newer draft, "Showing the draft. Learners still see the published version."
8. **Questions are listed in prompt order** (`GET /admin/questions` orders by prompt and carries no section id), so the detail page shows the section list and the question list side by side, not questions grouped by section.
9. **`RouteError` lives in `src/pages/-route-states.tsx`** (a `-` prefix hides a file from the router generator) because it needs router hooks; its markup is the stateless `components/RouteErrorView.tsx`.
10. **`vitest.config.ts` gets `testTimeout: 30_000`.** The first test that builds the whole route tree takes 5-6 s on a cold cache and the default is 5 s.

## File structure

New (all in `packages/admin/src` unless noted):

| File | Responsibility |
| --- | --- |
| `lib/return-focus.ts` | `useReturnFocus()`: give focus back to the opener when a dialog or sheet closes |
| `i18n.ts` | English-only i18next with empty resources |
| `lib/api-types.ts`, `lib/admin-api.ts` | The admin subset of the API types and the typed client (`getAdminOverview`, ..., `findAdminLearner`, `listAllAdminQuestions`) |
| `lib/format.ts` | `plural`, `percent`, `formatDay`, `greetingFor`, `shortId`, `initialOf` |
| `lib/load.ts` | `settle`, `orNotFound`, `isForbidden` |
| `lib/learner-directory.ts` | Learner id to name, degrading to short ids |
| `lib/use-paged-list.ts` | `usePagedList`: the first page from the loader, later pages on demand |
| `lib/quiz-status.ts` | `quizChips`: status chips from `status` and `currentVersionId` |
| `components/` | `PageHead`, `EmptyState`, `ErrorState`, `LoadingList`, `LoadMore`, `Chip`, `SearchField`, `SegmentedFilter`, `RouteErrorView`, `ConfirmDialog`, `FormField`, `ConflictBanner`, `QuizRow`, `QuizHeader`, `SectionList`, `QuizSelect`, `ResultsTabs`, `AttemptRow`, `LearnerRow`, `StatTile` |
| `pages/-route-states.tsx` | Router defaults `RoutePending`, `RouteError` |
| `pages/_shell.index.tsx`, `_shell.quizzes.index.tsx`, `_shell.quizzes.$testId.tsx`, `_shell.results.index.tsx`, `_shell.results.summary.tsx`, `_shell.results.attempts.$attemptId.tsx`, `_shell.learners.index.tsx`, `_shell.learners.$learnerId.tsx`, `_shell.candidates.index.tsx`, `_shell.candidates.$candidateId.tsx` | The screens |
| `test/visit.tsx` | `visit(path)` and `answer({url: reply})` for tests that run the real route tree |

Moved with `cp` from `packages/app/src`: `lib/math-candidates-api.ts`, `components/MathContent.tsx`, `components/AdminQuestionEditor.tsx` and its test, the two candidate pages and the candidate test, `lib/admin-api.ts` and its test.

## Task Overview

6. Repair three defects in part 1's code
7. Styling layers (Tailwind for moved code), i18n shim and dependencies
8. Admin API client, types and load helpers
9. State and layout components, router defaults
10. `ConfirmDialog`, `FormField`, `ConflictBanner`
11. Move the math candidate review
12. Quizzes: list and read-only detail (file 2)
13. Results: attempts, summaries, attempt detail (file 2)
14. Learners: list and detail (file 2)
15. Overview: counts, needs your attention, recent results (file 3)
16. Remove the admin module from the learner app (file 3)

---

### Task 6: Repair three defects in part 1's code

**Files:**
- Create: `src/lib/return-focus.ts`
- Modify: `src/test/setup.ts`, `src/styles/styles.test.ts`, `src/components/Sheet.tsx`

**Interfaces:**
- Consumes: part 1's `Sheet`, `shell.test.tsx`, `styles.test.ts`.
- Produces: `useReturnFocus(): ReturnFocus` with `{ onOpenAutoFocus: () => void; onCloseAutoFocus: (event: Event) => void }`, spread onto a Radix `Content`. Tasks 10 and later use it.

- [ ] **Step 1: See the failures**

Run: `pnpm --filter @pp/admin test`
Expected: FAIL, `5 failed | 18 passed (23)`: both tests in `styles.test.ts` (`expected '' to contain '.ashell {'`), and in `shell.test.tsx` "offers Back only for a child page..." (`Found multiple elements with the role "button" and name "More"`), "is a named modal dialog and returns focus to its opener on Escape" (focus is on `body`), "leaves focus alone on first load..." (leftover DOM from earlier tests).

- [ ] **Step 2: Clean up after every test**

Replace `src/test/setup.ts`:

```ts
import "@testing-library/jest-dom/vitest"
import { cleanup } from "@testing-library/react"
import { afterEach, vi } from "vitest"

vi.stubEnv("VITE_AUTH_ISSUER", "https://auth.test")

// Testing Library only cleans up on its own when `afterEach` is a global.
afterEach(() => {
  cleanup()
})
```

(That is part 1's file plus the `afterEach(cleanup)`. Task 7 adds one import to it.)

- [ ] **Step 3: Read the CSS files instead of importing them raw**

Replace `src/styles/styles.test.ts` (Task 7 extends it):

```ts
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// Vitest returns an empty string for `?raw` CSS imports, so read the files.
const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8")
const indexCss = read("./index.css")
const prototypeCss = read("./prototype.css")

describe("admin styles", () => {
  it("keeps the shell geometry of the approved prototype", () => {
    for (const rule of [".ashell {", ".atabs {", ".side {", "(min-width: 768px)", "(min-width: 1200px)", "(min-width: 1380px)", "--deep: #0a3d44"]) {
      expect(prototypeCss).toContain(rule)
    }
    expect(prototypeCss).not.toContain("#proto")
  })

  it("loads the fonts, then the ported sheets, then the admin additions", () => {
    const order = ["nunito", "ibm-plex-mono/500", "./prototype.css", "./legacy.css"].map((part) => indexCss.indexOf(part))

    expect(order).not.toContain(-1)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })
})
```

- [ ] **Step 4: Give focus back to what opened the sheet**

Radix returns focus on close to its own `Dialog.Trigger` and prevents its default return otherwise. Sheets and dialogs here are opened by state, with no trigger, so remember the opener. Create `src/lib/return-focus.ts`:

```ts
import { useRef } from "react"

export interface ReturnFocus {
  readonly onOpenAutoFocus: () => void
  readonly onCloseAutoFocus: (event: Event) => void
}

// Radix returns focus to its own `Trigger` and to nothing else. These sheets
// and dialogs are opened by state, with no `Trigger`, so remember what had
// focus when the content opened and hand focus back when it closes.
export function useReturnFocus(): ReturnFocus {
  const opener = useRef<HTMLElement | null>(null)

  return {
    onOpenAutoFocus: () => {
      const active = document.activeElement

      opener.current = active instanceof HTMLElement ? active : null
    },
    onCloseAutoFocus: (event) => {
      event.preventDefault()

      if (opener.current?.isConnected) {
        opener.current.focus()
      }
    },
  }
}
```

Replace `src/components/Sheet.tsx`:

```tsx
import { Dialog } from "radix-ui"
import type { JSX, ReactNode } from "react"
import { useReturnFocus } from "../lib/return-focus.js"
import { Icon } from "./Icon.js"

export interface SheetProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly title: string
  readonly wide?: boolean
  readonly children: ReactNode
}

export function Sheet({ open, onOpenChange, title, wide, children }: SheetProps): JSX.Element {
  const focus = useReturnFocus()

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-overlay" />
        <Dialog.Content className={wide ? "panel sheet wide" : "panel sheet"} aria-describedby={undefined} {...focus}>
          <div className="panel-head">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="iconbtn" aria-label="Close"><Icon name="x" /></Dialog.Close>
          </div>
          <div className="panel-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
```

- [ ] **Step 5: Run the tests**

Run: `pnpm --filter @pp/admin test`
Expected: PASS, 23 tests. Format, run the package gate (0 errors).

- [ ] **Step 6: Commit**

```bash
git add packages/admin
git commit -m "fix(admin): clean up between tests, read CSS files in the styles test, return focus from sheets"
```

---

### Task 7: Styling layers (Tailwind for moved code), i18n shim and dependencies

**Decision: keep Tailwind, for the moved code only.** Part 1 asked to decide "plain CSS vs the Tailwind that exists". The code moved in Tasks 11 and 12 (math candidate review, the draft question editor) is about 1,800 lines plus 770 lines of tests and uses about 90 distinct Tailwind utility classes (`device-card p-4 sm:p-6`, `divide-y`, `min-h-11`, `aria-[current=true]:bg-teal-bg`, ...). Replacing them with plain CSS means restyling that code with nobody able to look at the result in this environment, and the restyle of the candidate review to the prototype is plan 5's job. Tailwind 4.3.3 and `@tailwindcss/vite` are already in the lockfile and in `packages/app/node_modules`, so nothing new is resolved. New screens use no utilities, so the prototype stays the one visual source for them. The two coexist by cascade layers: `@layer theme, base, components, utilities`, Tailwind's `theme.css` and `utilities.css` imported into their layers, and **never** `preflight.css` (its reset would restyle the prototype's elements); the prototype sheets are in `components`, so any utility on a moved element wins over them, which is what the moved code was written for.

**Files:**
- Modify: `package.json`, `vite.config.ts`, `vitest.config.ts`, `src/styles/index.css`, `src/styles/legacy.css`, `src/styles/styles.test.ts`, `src/test/setup.ts`, `src/main.tsx`, `pnpm-lock.yaml`
- Create: `src/i18n.ts`, `src/i18n.test.ts`

**Interfaces:**
- Consumes: Task 6.
- Produces: Tailwind utilities (`text-ink-2`, `bg-teal-bg`, `border-line`, ...) mapped to prototype tokens; the learner-app classes `.device-card`, `.device-button` (`data-variant="secondary"`), `.screen-title`, `.choice`, `.choice-stack`; `src/i18n.ts` (default export the i18next instance, namespace `runner`, English); `@pp/common` resolvable from `packages/admin`.

- [ ] **Step 1: Write the failing tests**

Extend `src/styles/styles.test.ts`: add `const legacyCss = read("./legacy.css")` after the `prototypeCss` line and add these three tests inside the `describe`:

```ts
  it("layers Tailwind's theme and utilities around the prototype, without its reset", () => {
    expect(indexCss.startsWith("@layer theme, base, components, utilities;")).toBe(true)
    expect(indexCss).toContain('@import "tailwindcss/theme.css" layer(theme);')
    expect(indexCss).toContain('@import "tailwindcss/utilities.css" layer(utilities);')
    expect(indexCss).toContain('@import "./prototype.css" layer(components);')
    expect(indexCss).toContain('@import "./legacy.css" layer(components);')
    // Tailwind's reset would restyle every prototype element.
    expect(indexCss).not.toMatch(/@import\s+["']tailwindcss["']/u)
    expect(indexCss).not.toContain("preflight")
  })

  it("keeps the two display guards outside every layer", () => {
    const afterImports = indexCss.slice(indexCss.lastIndexOf("@import"))

    expect(afterImports).toMatch(/\n\.btn\.block \{\s*display: flex;/u)
    expect(afterImports).toMatch(/\n\.item\.table \{\s*display: grid;/u)
  })

  it("carries the learner-app classes the moved screens use", () => {
    for (const rule of [".device-card {", ".device-button {", ".screen-title {", ".choice {", ".choice-stack {"]) {
      expect(legacyCss).toContain(rule)
    }
  })
```

Create `src/i18n.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import i18n from "./i18n.js"

describe("i18n shim", () => {
  it("returns the default value and fills its placeholders", () => {
    expect(i18n.isInitialized).toBe(true)
    expect(i18n.language).toBe("en")
    expect(i18n.t("admin.candidates.unnamed", { defaultValue: "Candidate {{id}}", id: "<7>" })).toBe("Candidate <7>")
  })

  it("does not invent text for a key with no default", () => {
    expect(i18n.t("admin.nothing.here")).toBe("admin.nothing.here")
  })
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @pp/admin exec vitest run src/styles src/i18n.test.ts`
Expected: FAIL: the three new style tests (the sheet still starts with `@import "@fontsource-variable/...`), and `src/i18n.test.ts` cannot resolve `./i18n.js`.

- [ ] **Step 3: Add the dependencies**

In `package.json` add to `dependencies` (alphabetical, versions copied from `packages/app/package.json`):

```json
    "@pp/common": "workspace:*",
    "@tailwindcss/vite": "^4.3.3",
    "i18next": "^26.3.3",
    "katex": "^0.19.1",
    "react-i18next": "^17.0.8",
    "tailwindcss": "^4.3.3",
    "zod": "^4.4.3"
```

Run: `pnpm install` (needs the GitHub Packages token, as in part 1 Task 1; `grep -c npm.pkg.github ~/.npmrc` prints more than 0). Expected: only the `packages/admin` importer changes in `pnpm-lock.yaml`, with versions already present for `packages/app`; `git diff --stat pnpm-lock.yaml` touches no other importer. Then build the types the admin imports: `pnpm --filter @pp/common build`.

- [ ] **Step 4: Write the styles, config and shim**

Replace `src/styles/index.css`:

```css
@layer theme, base, components, utilities;
@import "tailwindcss/theme.css" layer(theme);
@import "tailwindcss/utilities.css" layer(utilities);
@import "@fontsource-variable/nunito/index.css";
@import "@fontsource/ibm-plex-mono/500.css";
@import "@fontsource/ibm-plex-mono/600.css";
@import "./prototype.css" layer(components);
@import "./legacy.css" layer(components);

/* Tailwind's colour names point at the prototype tokens, so the moved screens
   and the new ones can never disagree about a colour. */
@theme inline {
  --font-mono: var(--mono);
  --color-ink: var(--ink);
  --color-ink-2: var(--ink-2);
  --color-faint: var(--faint);
  --color-paper: var(--paper);
  --color-surface: var(--surface);
  --color-line: var(--line);
  --color-teal: var(--teal);
  --color-teal-d: var(--teal-d);
  --color-teal-bg: var(--teal-bg);
  --color-clay: var(--clay);
  --color-clay-bg: var(--clay-bg);
  --color-good: var(--good);
  --color-good-bg: var(--good-bg);
  --color-bad: var(--bad);
  --color-bad-bg: var(--bad-bg);
  --color-amber: var(--amber);
  --color-amber-bg: var(--amber-bg);
}

/* Not in a layer, so they beat the utilities layer. Tailwind generates `.block`
   and `.table` (display: block / table) and the prototype also has classes of
   those names; without these two the button loses its centring and the list
   row loses its grid. */
.btn.block {
  display: flex;
}
.item.table {
  display: grid;
}
```

Append to `src/styles/legacy.css` (the learner app's classes that the moved code uses, rewritten with the prototype's tokens; `h3, h4` undo the browser heading size that Tailwind's reset would have removed):

```css

/* Classes of the learner app that the moved screens (math candidates, the
   draft question editor) still use. Colours are the prototype tokens. */
h3, h4 { font-size: inherit; }
.device-card { border: 1px solid var(--line); border-radius: 11px; padding: 17px 19px; background: var(--paper); }
.device-button { display: inline-flex; min-height: 44px; align-items: center; justify-content: center; border: 1px solid transparent; border-radius: 9px; padding: 10px 20px; background: var(--teal); color: #fff; cursor: pointer; font-size: 15px; font-weight: 700; touch-action: manipulation; }
.device-button:hover { filter: brightness(1.07); }
.device-button[data-variant="secondary"], .device-button[data-variant="ghost"] { border-color: var(--line); background: var(--paper); color: var(--ink); }
.device-button[data-variant="secondary"]:hover, .device-button[data-variant="ghost"]:hover { background: var(--surface); filter: none; }
.device-button:disabled { cursor: not-allowed; opacity: 0.55; }
.screen-title { margin: 0 0 4px; font-size: clamp(1.25rem, 3vw, 1.3125rem); font-weight: 800; letter-spacing: -0.015em; text-wrap: balance; }
.choice { position: relative; display: flex; width: 100%; min-height: 60px; align-items: center; gap: 12px; border: 2px solid var(--line); border-radius: 16px; background: var(--paper); padding: 10px 14px; color: var(--ink); font: inherit; font-size: 17px; font-weight: 700; text-align: left; }
.choice:hover { border-color: var(--teal); }
.choice-stack { display: flex; flex-direction: column; gap: 9px; margin-top: 15px; }

/* The percentage at the end of a result row. */
.item .score { font-size: 19px; font-weight: 800; }
```

Create `src/i18n.ts`:

```ts
import i18n from "i18next"
import { initReactI18next } from "react-i18next"

// The admin app is English only. The moved screens still call
// `t(key, { defaultValue })` in the learner app's "runner" namespace, so keep
// that namespace with no entries: i18next then returns the default and fills
// in its {{placeholders}}.
void i18n.use(initReactI18next).init({
  lng: "en",
  fallbackLng: "en",
  defaultNS: "runner",
  ns: ["runner"],
  resources: { en: { runner: {} } },
  interpolation: { escapeValue: false },
  initAsync: false,
})

export default i18n
```

Replace `vite.config.ts` with part 1's plus the Tailwind plugin and the `@pp/common` alias (the learner app's `vite.config.ts` does the same):

```ts
import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [
    tanstackRouter({
      target: "react",
      routesDirectory: "./src/pages",
      generatedRouteTree: "./src/route.gen.ts",
      routeFileIgnorePattern: "\\.test\\.tsx?$",
    }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@pp/common": fileURLToPath(new URL("../common/src", import.meta.url)),
    },
  },
  server: {
    // The redirect URI http://localhost:5174/auth/callback is registered
    // exactly, so a busy port must fail instead of moving to 5175.
    port: 5174,
    strictPort: true,
    host: "0.0.0.0",
    // The API runs on 3001 here (the learner dev server holds 3000).
    proxy: { "/api": { target: "http://localhost:3001" } },
  },
  preview: { port: 4174, host: "0.0.0.0" },
  build: { chunkSizeWarningLimit: 2000 },
})
```

In `vitest.config.ts` replace the `test` line with:

```ts
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    // The first test that builds the whole route tree is slow on a cold cache.
    testTimeout: 30_000,
  },
```

In `src/test/setup.ts` add `import "../i18n.js"` after the `afterEach` import line. In `src/main.tsx` add `import "./i18n.js"` as the first line.

- [ ] **Step 5: Run the tests and the real build**

Run: `pnpm --filter @pp/admin exec vitest run src/styles src/i18n.test.ts`
Expected: PASS (5 + 2 tests).

Run: `pnpm --filter @pp/admin build && grep -o '@layer theme,base,components,utilities' packages/admin/dist/assets/*.css | head -1 && grep -c 'webkit-text-size-adjust' packages/admin/dist/assets/*.css`
Expected: the build succeeds, the layer statement is printed, and the last count is `0` (that property is in Tailwind's reset, which must not be there). This is the one check of the Tailwind output (the environment that wrote this plan could not run `vite build`: its `lightningcss` binary is for macOS only). If the layer statement is missing, `@import "tailwindcss/..."` was resolved by another plugin before Tailwind saw it; keep `tailwindcss()` after `react()` in the plugin list.

Run: `pnpm --filter @pp/admin test`
Expected: PASS, 28 tests. Format and run the package gate.

- [ ] **Step 6: Commit**

```bash
git add packages/admin pnpm-lock.yaml
git commit -m "feat(admin): Tailwind utilities for moved code under the prototype, English i18n shim"
```

---

### Task 8: Admin API client, types and load helpers

**Files:**
- Create: `src/lib/{api-types.ts,admin-api.ts,admin-api.test.ts,admin-api.walk.test.ts,format.ts,format.test.ts,load.ts,load.test.ts,learner-directory.ts,learner-directory.test.ts,use-paged-list.ts,use-paged-list.test.tsx}`

**Interfaces:**
- Consumes: part 1's `apiFetch`, `ApiError` (`lib/api-client.ts`); `@pp/common` types (`packages/common/src/admin-contract.ts`).
- Produces (exact):
  - `admin-api.ts`: `getAdminOverview(): Promise<AdminOverview>`, `listAdminTests(query?: AdminTestQuery): Promise<AdminTestPage>`, `getAdminTest(testId): Promise<AdminTestDetail>`, `listAdminQuestions(query?): Promise<AdminQuestionPage>`, `patchDraftQuestion(versionId, questionId, patch): Promise<AdminQuestion>`, `listAdminResults(query?): Promise<AdminResultPage>`, `getAdminResultRollups(query?): Promise<AdminResultRollups>`, `getAdminAttempt(attemptId): Promise<AdminAttemptDetail>` (`cache: "no-store"`), `listAdminLearners(query?): Promise<AdminLearnerPage>`; new: `Walked<T> { items: T[]; complete: boolean }`, `listAllAdminLearners(maxPages: number): Promise<Walked<AdminLearnerSummary>>`, `findAdminLearner(learnerId, maxPages = 10): Promise<AdminLearnerSummary | null>`, `listAllAdminQuestions(testId, maxPages = 50): Promise<Walked<AdminQuestion>>`, `LEARNER_PAGE_LIMIT = 100`, `QUESTION_PAGE_LIMIT = 20`.
  - `api-types.ts`: the types above plus `AdminPageQuery`, `AdminTestQuery`, `AdminQuestionQuery`, `AdminResultQuery`, `AdminResultRollupQuery`, `AdminLearnerQuery`.
  - `format.ts`: `plural(count, one, many = one + "s")`, `percent(score, max): number` (0 when `max <= 0` or not finite, clamped 0-100), `formatDay(value: string, timeZone?: string): string` (`"Tue 1 Dec"`, `"Unknown date"` for a bad value), `greetingFor(hour: number)`, `shortId(id)` (first 8), `initialOf(name)`.
  - `load.ts`: `Loaded<T>`, `settle(promise): Promise<Loaded<T>>`, `orNotFound(promise): Promise<T | null>` (only a 404 `ApiError` becomes `null`), `isForbidden(error): boolean`.
  - `learner-directory.ts`: `LearnerDirectory { nameOf(id): string }`, `directoryOf(learners)`, `loadLearnerDirectory(): Promise<LearnerDirectory>` (never rejects; reads at most 5 pages of 100).
  - `use-paged-list.ts`: `Page<T>`, `PagedList<T> { items; hasMore; loading; failed; loadMore() }`, `usePagedList(first, readPage)`.

- [ ] **Step 1: Write the failing tests**

The learner app's client test is reused as is (it stubs `fetch` and asserts the URLs). Copy it, then write the new tests:

```bash
cp packages/app/src/lib/admin-api.test.ts packages/admin/src/lib/admin-api.test.ts
```

`src/lib/admin-api.walk.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  findAdminLearner,
  listAllAdminLearners,
  listAllAdminQuestions,
} from "./admin-api.js"

const learner = (id: string) => ({
  id,
  displayName: `Learner ${id}`,
  email: `${id}@example.test`,
  attemptCount: 0,
  lastAttemptAt: null,
})

// Serves `pages` in order, one per request, and records the URLs asked for.
function serve(pages: Array<{ ids: string[]; next: string | null }>) {
  const urls: string[] = []
  const fetch = vi.fn((input: RequestInfo | URL) => {
    const page = pages[urls.length]

    urls.push(String(input))

    if (!page) {
      throw new Error(`Unexpected request ${String(input)}`)
    }

    return Promise.resolve(
      Response.json({ items: page.ids.map(learner), nextCursor: page.next }),
    )
  })

  vi.stubGlobal("fetch", fetch)

  return urls
}

describe("walking cursor pages", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("finds a learner on the second page and stops reading there", async () => {
    const urls = serve([
      { ids: ["a"], next: "c1" },
      { ids: ["b"], next: "c2" },
    ])

    await expect(findAdminLearner("b")).resolves.toMatchObject({ id: "b" })
    expect(urls).toEqual([
      "/api/admin/learners?limit=100",
      "/api/admin/learners?limit=100&cursor=c1",
    ])
  })

  it("returns null for an unknown id once the last page is read", async () => {
    serve([{ ids: ["a"], next: null }])

    await expect(findAdminLearner("zzz")).resolves.toBeNull()
  })

  it("stops after the page limit when the cursor never ends", async () => {
    const urls = serve(
      Array.from({ length: 12 }, () => ({ ids: ["a"], next: "again" })),
    )

    await expect(findAdminLearner("zzz", 3)).resolves.toBeNull()
    expect(urls).toHaveLength(3)
  })

  it("says whether a walk read everything", async () => {
    serve([
      { ids: ["a"], next: "c1" },
      { ids: ["b"], next: null },
    ])
    await expect(listAllAdminLearners(5)).resolves.toMatchObject({
      items: [{ id: "a" }, { id: "b" }],
      complete: true,
    })

    serve([{ ids: ["a"], next: "c1" }, { ids: ["b"], next: "c2" }])
    await expect(listAllAdminLearners(2)).resolves.toMatchObject({
      items: [{ id: "a" }, { id: "b" }],
      complete: false,
    })
  })

  it("reads a quiz's questions with the same URL the detail screen has always used", async () => {
    const urls: string[] = []

    vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
      urls.push(String(input))

      return Promise.resolve(Response.json({ items: [], nextCursor: null }))
    })
    await listAllAdminQuestions("quiz-1")

    expect(urls).toEqual(["/api/admin/questions?limit=20&testId=quiz-1"])
  })
})
```

`src/lib/format.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import { formatDay, greetingFor, initialOf, percent, plural, shortId } from "./format.js"

describe("format", () => {
  it("pluralises", () => {
    expect(plural(1, "quiz", "quizzes")).toBe("1 quiz")
    expect(plural(0, "quiz", "quizzes")).toBe("0 quizzes")
    expect(plural(2, "attempt")).toBe("2 attempts")
  })

  it.each([
    [3, 4, 75],
    [0, 4, 0],
    [4, 4, 100],
    [1, 3, 33],
    [5, 0, 0],
    [0, 0, 0],
    [-1, 4, 0],
    [9, 4, 100],
    [Number.NaN, 4, 0],
  ])("percent(%s, %s) is %s", (score, max, expected) => {
    expect(percent(score, max)).toBe(expected)
  })

  it("formats a day and survives a bad value", () => {
    // Browsers and Node disagree on the comma, so accept both.
    expect(formatDay("2026-12-01T09:30:00.000Z", "UTC")).toMatch(/^Tue,? 1 Dec$/u)
    expect(formatDay("not a date")).toBe("Unknown date")
    expect(formatDay("")).toBe("Unknown date")
  })

  it("greets by the hour", () => {
    expect([0, 11, 12, 17, 18, 23].map(greetingFor)).toEqual([
      "Good morning",
      "Good morning",
      "Good afternoon",
      "Good afternoon",
      "Good evening",
      "Good evening",
    ])
  })

  it("shortens ids and initials", () => {
    expect(shortId("3f1c2a9e-0000-4000-8000-000000000000")).toBe("3f1c2a9e")
    expect(initialOf("  mia tran")).toBe("M")
    expect(initialOf("")).toBe("?")
  })
})
```

`src/lib/load.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import { ApiError } from "./api-client.js"
import { orNotFound, settle } from "./load.js"

const problem = (status: number) => new ApiError({ type: "x", title: "x", status })

describe("load helpers", () => {
  it("settles a failure into ok: false", async () => {
    await expect(settle(Promise.resolve(3))).resolves.toEqual({ ok: true, value: 3 })
    await expect(settle(Promise.reject(new Error("no")))).resolves.toEqual({ ok: false })
  })

  it("turns only a 404 into null", async () => {
    await expect(orNotFound(Promise.reject(problem(404)))).resolves.toBeNull()
    await expect(orNotFound(Promise.reject(problem(500)))).rejects.toBeInstanceOf(ApiError)
    await expect(orNotFound(Promise.reject(new TypeError("offline")))).rejects.toThrow("offline")
    await expect(orNotFound(Promise.resolve("here"))).resolves.toBe("here")
  })
})
```

`src/lib/learner-directory.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from "vitest"
import { directoryOf, loadLearnerDirectory } from "./learner-directory.js"

const mia = { id: "11111111-aaaa-4000-8000-000000000001", displayName: "Mia Tran", email: "mia@example.test", attemptCount: 1, lastAttemptAt: null }

describe("learner directory", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("names known learners and labels unknown ones by a short id", () => {
    const directory = directoryOf([mia])

    expect(directory.nameOf(mia.id)).toBe("Mia Tran")
    expect(directory.nameOf("99999999-bbbb-4000-8000-000000000009")).toBe("Learner 99999999")
  })

  it("loads names from the learner list", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ items: [mia], nextCursor: null })))

    expect((await loadLearnerDirectory()).nameOf(mia.id)).toBe("Mia Tran")
  })

  it("falls back to short ids when the list cannot be read", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ type: "boom", title: "No", status: 500 }, { status: 500 })))

    expect((await loadLearnerDirectory()).nameOf(mia.id)).toBe("Learner 11111111")
  })
})
```

`src/lib/use-paged-list.test.tsx`:

```tsx
import { act, renderHook, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { usePagedList } from "./use-paged-list.js"

const first = { items: ["a"], nextCursor: "c1" }

describe("usePagedList", () => {
  it("appends the next page and stops when the cursor ends", async () => {
    const readPage = vi.fn(() => Promise.resolve({ items: ["b"], nextCursor: null }))
    const { result } = renderHook(() => usePagedList(first, readPage))

    expect(result.current.hasMore).toBe(true)
    act(() => {
      result.current.loadMore()
    })
    await waitFor(() => {
      expect(result.current.items).toEqual(["a", "b"])
    })

    expect(readPage).toHaveBeenCalledWith("c1")
    expect(result.current.hasMore).toBe(false)
    expect(result.current.loading).toBe(false)
  })

  it("reads once when asked twice in the same frame", async () => {
    const readPage = vi.fn(() => Promise.resolve({ items: ["b"], nextCursor: null }))
    const { result } = renderHook(() => usePagedList(first, readPage))

    act(() => {
      result.current.loadMore()
      result.current.loadMore()
    })
    await waitFor(() => {
      expect(result.current.items).toEqual(["a", "b"])
    })

    expect(readPage).toHaveBeenCalledTimes(1)
  })

  it("keeps the rows and allows a retry after a failure", async () => {
    const readPage = vi
      .fn<(cursor: string) => Promise<{ items: string[]; nextCursor: string | null }>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ items: ["b"], nextCursor: null })
    const { result } = renderHook(() => usePagedList(first, readPage))

    act(() => {
      result.current.loadMore()
    })
    await waitFor(() => {
      expect(result.current.failed).toBe(true)
    })

    expect(result.current.items).toEqual(["a"])
    expect(result.current.hasMore).toBe(true)
    act(() => {
      result.current.loadMore()
    })
    await waitFor(() => {
      expect(result.current.items).toEqual(["a", "b"])
    })

    expect(result.current.failed).toBe(false)
  })

  it("does nothing without a next page", () => {
    const readPage = vi.fn()
    const { result } = renderHook(() => usePagedList({ items: ["a"], nextCursor: null }, readPage))

    act(() => {
      result.current.loadMore()
    })

    expect(readPage).not.toHaveBeenCalled()
  })

  it("ignores a page that arrives after the screen is gone", async () => {
    let finish: (page: { items: string[]; nextCursor: null }) => void = () => undefined
    const readPage = vi.fn(() => new Promise<{ items: string[]; nextCursor: null }>((resolve) => { finish = resolve }))
    const { result, unmount } = renderHook(() => usePagedList(first, readPage))

    act(() => {
      result.current.loadMore()
    })
    unmount()
    finish({ items: ["b"], nextCursor: null })

    await expect(Promise.resolve()).resolves.toBeUndefined()
    expect(result.current.items).toEqual(["a"])
  })
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @pp/admin exec vitest run src/lib`
Expected: FAIL, unresolved `./admin-api.js`, `./format.js`, `./load.js`, `./learner-directory.js`, `./use-paged-list.js`.

- [ ] **Step 3: Implement**

Copy the client and add the walkers:

```bash
cp packages/app/src/lib/admin-api.ts packages/admin/src/lib/admin-api.ts
```

In the copied `src/lib/admin-api.ts` add `AdminLearnerSummary,` to the `import type { ... } from "./api-types.js"` list (after `AdminLearnerQuery,`), and append:

```ts

interface CursorPage<T> {
  readonly items: T[]
  readonly nextCursor: string | null
}

export interface Walked<T> {
  readonly items: T[]
  // False when the walk stopped at its page limit with more still to read.
  readonly complete: boolean
}

// Cursors depend on the page before them, so the pages are read in sequence.
// The page limit keeps one screen from reading an unbounded table.
async function walkPages<T>(
  readPage: (cursor: string | null) => Promise<CursorPage<T>>,
  maxPages: number,
  cursor: string | null = null,
  seen: T[] = [],
): Promise<Walked<T>> {
  const page = await readPage(cursor)
  const items = [...seen, ...page.items]

  if (page.nextCursor === null) {
    return { items, complete: true }
  }

  if (maxPages <= 1) {
    return { items, complete: false }
  }

  return walkPages(readPage, maxPages - 1, page.nextCursor, items)
}

export const LEARNER_PAGE_LIMIT = 100
export const QUESTION_PAGE_LIMIT = 20

export function listAllAdminLearners(
  maxPages: number,
): Promise<Walked<AdminLearnerSummary>> {
  return walkPages(
    (cursor) => listAdminLearners({ limit: LEARNER_PAGE_LIMIT, cursor }),
    maxPages,
  )
}

// There is no `GET /admin/learners/:id` yet (plan 4 adds it), so look for the
// learner page by page and stop at the first hit.
export async function findAdminLearner(
  learnerId: string,
  maxPages = 10,
  cursor: string | null = null,
): Promise<AdminLearnerSummary | null> {
  const page = await listAdminLearners({ limit: LEARNER_PAGE_LIMIT, cursor })
  const hit = page.items.find((item) => item.id === learnerId)

  if (hit) {
    return hit
  }

  if (page.nextCursor === null || maxPages <= 1) {
    return null
  }

  return findAdminLearner(learnerId, maxPages - 1, page.nextCursor)
}

export function listAllAdminQuestions(
  testId: string,
  maxPages = 50,
): Promise<Walked<AdminQuestion>> {
  return walkPages(
    (cursor) =>
      listAdminQuestions({
        limit: QUESTION_PAGE_LIMIT,
        testId,
        ...(cursor ? { cursor } : {}),
      }),
    maxPages,
  )
}
```

`src/lib/api-types.ts` (the admin subset of the learner app's file, minus the math types it never used):

```ts
import type {
  AdminAttemptDetail,
  AdminLearnerPage,
  AdminLearnerSummary,
  AdminOverview,
  AdminPagination,
  AdminQuestion,
  AdminQuestionPage,
  AdminResultPage,
  AdminResultRollups,
  AdminResultSummary,
  AdminTestDetail,
  AdminTestFilter,
  AdminTestPage,
  AdminTestSummary,
  DraftQuestionPatch,
} from "@pp/common"

// Use the server's shared admin contracts, including authoritative answer data.
export type {
  AdminAttemptDetail,
  AdminLearnerPage,
  AdminLearnerSummary,
  AdminOverview,
  AdminQuestion,
  AdminQuestionPage,
  AdminResultPage,
  AdminResultRollups,
  AdminResultSummary,
  AdminTestDetail,
  AdminTestPage,
  AdminTestSummary,
  DraftQuestionPatch,
}

export type AdminPageQuery = Partial<AdminPagination>

export type AdminTestQuery = AdminPageQuery & AdminTestFilter

export type AdminQuestionQuery = AdminPageQuery &
  Pick<AdminTestFilter, "search"> & { testId?: string }

export type AdminResultQuery = AdminPageQuery & {
  testId?: string
  learnerId?: string
}

export interface AdminResultRollupQuery {
  testId?: string
  limit?: number
}

export type AdminLearnerQuery = AdminPageQuery & Pick<AdminTestFilter, "search">
```

`src/lib/format.ts`:

```ts
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${String(count)} ${count === 1 ? one : many}`
}

// Whole percent of `max`, 0 when there is nothing to score against.
export function percent(score: number, max: number): number {
  if (!Number.isFinite(score) || !Number.isFinite(max) || max <= 0) {
    return 0
  }

  return Math.min(100, Math.max(0, Math.round((score / max) * 100)))
}

// "Tue 1 Dec" (a comma after the weekday in some browsers), as the prototype shows days. A value that is not a date reads
// as "Unknown date" instead of "Invalid Date".
export function formatDay(value: string, timeZone?: string): string {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return "Unknown date"
  }

  return date.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone,
  })
}

export function greetingFor(hour: number): string {
  if (hour < 12) {
    return "Good morning"
  }

  return hour < 18 ? "Good afternoon" : "Good evening"
}

export function shortId(id: string): string {
  return id.slice(0, 8)
}

export function initialOf(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?"
}
```

`src/lib/load.ts`:

```ts
import { ApiError } from "./api-client.js"

export type Loaded<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false }

// One section of a screen failing must not take the whole screen with it.
export async function settle<T>(promise: Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, value: await promise }
  } catch {
    return { ok: false }
  }
}

// A 404 is an answer ("that quiz is not here"), not a failure to load.
export async function orNotFound<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise
  } catch (error) {
    if (error instanceof ApiError && error.problem.status === 404) {
      return null
    }

    throw error
  }
}

// The role was removed (or the token no longer carries it) while the admin
// was using the app.
export function isForbidden(error: unknown): boolean {
  return error instanceof ApiError && error.problem.status === 403
}
```

`src/lib/learner-directory.ts`:

```ts
import { listAllAdminLearners } from "./admin-api.js"
import type { AdminLearnerSummary } from "./api-types.js"
import { shortId } from "./format.js"

export interface LearnerDirectory {
  readonly nameOf: (learnerId: string) => string
}

const NAME_PAGES = 5

// The result rows carry a learner id and no name, so names come from the
// learner list. An id that is not in it still gets a stable label.
export function directoryOf(learners: readonly AdminLearnerSummary[]): LearnerDirectory {
  const names = new Map(learners.map((learner) => [learner.id, learner.displayName]))

  return { nameOf: (id) => names.get(id) ?? `Learner ${shortId(id)}` }
}

// A failed or partial read degrades to short ids; it never fails the screen.
export async function loadLearnerDirectory(): Promise<LearnerDirectory> {
  try {
    const { items } = await listAllAdminLearners(NAME_PAGES)

    return directoryOf(items)
  } catch {
    return directoryOf([])
  }
}
```

`src/lib/use-paged-list.ts`:

```ts
import { useEffect, useRef, useState } from "react"

export interface Page<T> {
  readonly items: readonly T[]
  readonly nextCursor: string | null
}

export interface PagedList<T> {
  readonly items: readonly T[]
  readonly hasMore: boolean
  readonly loading: boolean
  // The last "load more" failed. The rows already shown stay.
  readonly failed: boolean
  readonly loadMore: () => void
}

// The first page comes from the route loader; later pages are read on demand.
// Give the component using it a `key` that changes with the filters, so a new
// filter starts from its own first page.
export function usePagedList<T>(
  first: Page<T>,
  readPage: (cursor: string) => Promise<Page<T>>,
): PagedList<T> {
  const [items, setItems] = useState<readonly T[]>(first.items)
  const [cursor, setCursor] = useState<string | null>(first.nextCursor)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  // A ref, not state: two taps in one frame must not start two reads.
  const reading = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  function loadMore(): void {
    if (cursor === null || reading.current) {
      return
    }

    reading.current = true
    setLoading(true)
    setFailed(false)
    readPage(cursor)
      .then((page) => {
        if (mounted.current) {
          setItems((current) => [...current, ...page.items])
          setCursor(page.nextCursor)
        }
      })
      .catch(() => {
        if (mounted.current) {
          setFailed(true)
        }
      })
      .finally(() => {
        reading.current = false

        if (mounted.current) {
          setLoading(false)
        }
      })
  }

  return { items, hasMore: cursor !== null, loading, failed, loadMore }
}
```

- [ ] **Step 4: Run the tests**

Run: `pnpm --filter @pp/admin exec vitest run src/lib`
Expected: PASS (adds 19 + 5 + 13 + 2 + 3 + 5 tests). Then `pnpm --filter @pp/admin test`: PASS, 75 tests. Format and run the package gate.

- [ ] **Step 5: Commit**

```bash
git add packages/admin
git commit -m "feat(admin): admin API client, format and load helpers, paged lists"
```

---

### Task 9: State and layout components, router defaults

**Files:**
- Create: `src/components/{PageHead,EmptyState,ErrorState,LoadingList,LoadMore,Chip,SearchField,SegmentedFilter,RouteErrorView}.tsx`, `src/components/states.test.tsx`, `src/pages/-route-states.tsx`, `src/pages/route-states.test.tsx`
- Modify: `src/components/Icon.tsx` (add `list`), `src/main.tsx`

**Interfaces:**
- Consumes: Task 8 (`isForbidden`), part 1 (`Icon`, `useOnline`, `resetAdminAccess`).
- Produces (exact props):
  - `PageHead({ title: ReactNode; sub?: ReactNode; actions?: ReactNode })`: the page's `<h1 data-title>`; `actions` is the slot for page buttons.
  - `EmptyState({ icon: IconName; title: string; text?: string; action?: ReactNode })`.
  - `ErrorState({ noun: string; offline: boolean; onRetry: () => void })`, an alert "Could not load {noun}".
  - `LoadingList({ noun: string })`: busy status "Loading {noun}".
  - `LoadMore({ noun; hasMore; loading; failed; onLoadMore })`: renders `null` when there is nothing to show.
  - `Chip({ tone?: "teal" | "clay" | "good" | "bad" | "warn"; children })`, `ChipTone`.
  - `SearchField({ id; label; value; onSearch(value: string) })` (searches on Enter; change `key` when `value` changes), `SegmentedFilter<V extends string>({ label; options: {value: V; label}[]; value: V; onChange(value: V) })`.
  - `RouteErrorView({ forbidden; offline; onRetry; onRecheck })`; `RoutePending()`, `RouteError({ error })` in `pages/-route-states.tsx`, set as router defaults.

- [ ] **Step 1: Write the failing tests**

`src/components/states.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { Chip } from "./Chip.js"
import { EmptyState } from "./EmptyState.js"
import { ErrorState } from "./ErrorState.js"
import { LoadMore } from "./LoadMore.js"
import { LoadingList } from "./LoadingList.js"
import { PageHead } from "./PageHead.js"
import { SearchField } from "./SearchField.js"
import { SegmentedFilter } from "./SegmentedFilter.js"

describe("PageHead", () => {
  it("has a focusable title and an optional actions slot", () => {
    const view = render(<PageHead title="Quizzes" sub="Published versions never change." actions={<button type="button">New quiz</button>} />)
    const title = screen.getByRole("heading", { level: 1, name: "Quizzes" })

    expect(title).toHaveAttribute("tabindex", "-1")
    expect(title).toHaveAttribute("data-title")
    expect(screen.getByRole("button", { name: "New quiz" })).toBeInTheDocument()
    view.rerender(<PageHead title="Quizzes" />)
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
    expect(document.querySelector(".actions")).toBeNull()
  })
})

describe("EmptyState and LoadingList", () => {
  it("says what is missing and offers an action", () => {
    render(<EmptyState icon="book" title="No quizzes yet" text="Create one." action={<a href="/x">Open</a>} />)

    expect(screen.getByText("No quizzes yet")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Open" })).toBeInTheDocument()
  })

  it("announces loading as a busy status", () => {
    render(<LoadingList noun="quizzes" />)

    expect(screen.getByRole("status", { name: "Loading quizzes" })).toHaveAttribute("aria-busy", "true")
  })
})

describe("ErrorState", () => {
  it("is an alert with a retry", async () => {
    const onRetry = vi.fn()

    render(<ErrorState noun="quizzes" offline={false} onRetry={onRetry} />)
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load quizzes")
    expect(screen.queryByText(/offline/u)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it("says so when the admin is offline", () => {
    render(<ErrorState noun="results" offline onRetry={vi.fn()} />)

    expect(screen.getByText("You're offline. Reconnect, then try again.")).toBeInTheDocument()
  })
})

describe("LoadMore", () => {
  it("renders nothing when there is nothing more and no failure", () => {
    const view = render(<LoadMore noun="quizzes" hasMore={false} loading={false} failed={false} onLoadMore={vi.fn()} />)

    expect(view.container).toBeEmptyDOMElement()
  })

  it("loads more, shows busy, and announces a failure while keeping the button", async () => {
    const onLoadMore = vi.fn()
    const view = render(<LoadMore noun="quizzes" hasMore loading={false} failed={false} onLoadMore={onLoadMore} />)

    await userEvent.click(screen.getByRole("button", { name: "Load more quizzes" }))
    expect(onLoadMore).toHaveBeenCalledTimes(1)

    view.rerender(<LoadMore noun="quizzes" hasMore loading failed={false} onLoadMore={onLoadMore} />)
    expect(screen.getByRole("button", { name: "Loading more quizzes…" })).toBeDisabled()

    view.rerender(<LoadMore noun="quizzes" hasMore loading={false} failed onLoadMore={onLoadMore} />)
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load more quizzes. Try again.")
    expect(screen.getByRole("button", { name: "Load more quizzes" })).toBeEnabled()
  })
})

describe("SearchField and SegmentedFilter", () => {
  it("searches on Enter with the trimmed text, and shows the search in force", async () => {
    const onSearch = vi.fn()

    render(<SearchField id="q" label="Search quizzes" value="frac" onSearch={onSearch} />)
    const box = screen.getByRole("searchbox", { name: "Search quizzes" })

    expect(box).toHaveValue("frac")
    await userEvent.clear(box)
    await userEvent.type(box, "  area {Enter}")
    expect(onSearch).toHaveBeenCalledWith("area")
  })

  it("marks the chosen option and reports a change", async () => {
    const onChange = vi.fn()

    render(
      <SegmentedFilter
        label="Filter"
        value="all"
        onChange={onChange}
        options={[
          { value: "all", label: "All" },
          { value: "draft", label: "Drafts" },
        ]}
      />,
    )

    expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByRole("button", { name: "Drafts" })).toHaveAttribute("aria-pressed", "false")
    await userEvent.click(screen.getByRole("button", { name: "Drafts" }))
    expect(onChange).toHaveBeenCalledWith("draft")
  })
})

describe("Chip", () => {
  it("adds the tone class", () => {
    render(<Chip tone="good">Published</Chip>)

    expect(screen.getByText("Published")).toHaveClass("chip", "good")
  })
})
```

`src/pages/route-states.test.tsx`:

```tsx
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { RouteErrorView } from "../components/RouteErrorView.js"
import { ApiError } from "../lib/api-client.js"
import { isForbidden } from "../lib/load.js"
import { RoutePending } from "./-route-states.js"

const view = (over: Partial<Parameters<typeof RouteErrorView>[0]> = {}) => (
  <RouteErrorView forbidden={false} offline={false} onRetry={vi.fn()} onRecheck={vi.fn()} {...over} />
)

describe("route states", () => {
  it("shows a loading state while a page loads", () => {
    render(<RoutePending />)

    expect(screen.getByRole("status", { name: "Loading the page" })).toBeInTheDocument()
  })

  it("offers a retry for an ordinary failure", async () => {
    const onRetry = vi.fn()

    render(view({ onRetry }))
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))

    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it("says the admin is offline instead of blaming the server", () => {
    render(view({ offline: true }))

    expect(screen.getByText("You're offline. Reconnect, then try again.")).toBeInTheDocument()
  })

  it("explains a role removed mid-session and offers to check again, not to retry", async () => {
    const onRecheck = vi.fn()

    render(view({ forbidden: true, onRecheck }))
    expect(screen.getByText("This account is no longer a quiz admin")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Check again" }))
    expect(onRecheck).toHaveBeenCalledTimes(1)
  })

  it("treats only a 403 problem as forbidden", () => {
    expect(isForbidden(new ApiError({ type: "x", title: "x", status: 403 }))).toBe(true)
    expect(isForbidden(new ApiError({ type: "x", title: "x", status: 500 }))).toBe(false)
    expect(isForbidden(new Error("403"))).toBe(false)
  })
})
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm --filter @pp/admin exec vitest run src/components/states.test.tsx src/pages/route-states.test.tsx`
Expected: FAIL, unresolved component imports.

- [ ] **Step 3: Implement the components**

In `src/components/Icon.tsx` add this entry to `PATHS` (before `shield`):

```ts
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
```

`src/components/PageHead.tsx`:

```tsx
import type { JSX, ReactNode } from "react"

export interface PageHeadProps {
  readonly title: ReactNode
  readonly sub?: ReactNode
  // Buttons and links for this page, such as "New quiz". Later plans fill it.
  readonly actions?: ReactNode
}

// The title is what the shell focuses after a navigation (`data-title`).
export function PageHead({ title, sub, actions }: PageHeadProps): JSX.Element {
  return (
    <div className="pagehead">
      <div className="grow">
        <h1 className="title break" tabIndex={-1} data-title>
          {title}
        </h1>
        {sub ? <p className="sub">{sub}</p> : null}
      </div>
      {actions ? <div className="actions">{actions}</div> : null}
    </div>
  )
}
```

`src/components/EmptyState.tsx`:

```tsx
import type { JSX, ReactNode } from "react"
import { Icon, type IconName } from "./Icon.js"

export interface EmptyStateProps {
  readonly icon: IconName
  readonly title: string
  readonly text?: string
  readonly action?: ReactNode
}

export function EmptyState({ icon, title, text, action }: EmptyStateProps): JSX.Element {
  return (
    <div className="card empty">
      <span className="ticon">
        <Icon name={icon} size="lg" />
      </span>
      <p className="h2">{title}</p>
      {text ? <p className="sub">{text}</p> : null}
      {action}
    </div>
  )
}
```

`src/components/ErrorState.tsx`:

```tsx
import type { JSX } from "react"
import { Icon } from "./Icon.js"

export interface ErrorStateProps {
  // What could not be loaded: "quizzes", "this attempt".
  readonly noun: string
  readonly offline: boolean
  readonly onRetry: () => void
}

export function ErrorState({ noun, offline, onRetry }: ErrorStateProps): JSX.Element {
  return (
    <div className="card empty" role="alert">
      <span className="ticon clay">
        <Icon name={offline ? "wifioff" : "alert"} size="lg" />
      </span>
      <p className="h2">Could not load {noun}</p>
      {offline ? <p className="sub">You're offline. Reconnect, then try again.</p> : null}
      <button type="button" className="btn" onClick={onRetry}>
        Try again
      </button>
    </div>
  )
}
```

`src/components/LoadingList.tsx`:

```tsx
import type { JSX } from "react"

export function LoadingList({ noun }: { readonly noun: string }): JSX.Element {
  return (
    <div className="stack" role="status" aria-busy="true" aria-label={`Loading ${noun}`}>
      <div className="skel" />
      <div className="skel" />
      <div className="skel" />
    </div>
  )
}
```

`src/components/LoadMore.tsx`:

```tsx
import type { JSX } from "react"

export interface LoadMoreProps {
  readonly noun: string
  readonly hasMore: boolean
  readonly loading: boolean
  readonly failed: boolean
  readonly onLoadMore: () => void
}

export function LoadMore({ noun, hasMore, loading, failed, onLoadMore }: LoadMoreProps): JSX.Element | null {
  if (!hasMore && !failed) {
    return null
  }

  return (
    <div className="stack">
      {failed ? (
        <p role="alert" className="err">
          Could not load more {noun}. Try again.
        </p>
      ) : null}
      {hasMore ? (
        <button type="button" className="btn sec" disabled={loading} aria-busy={loading} onClick={onLoadMore}>
          {loading ? `Loading more ${noun}…` : `Load more ${noun}`}
        </button>
      ) : null}
    </div>
  )
}
```

`src/components/Chip.tsx`:

```tsx
import type { JSX, ReactNode } from "react"

export type ChipTone = "teal" | "clay" | "good" | "bad" | "warn"

export function Chip({ tone, children }: { readonly tone?: ChipTone; readonly children: ReactNode }): JSX.Element {
  return <span className={tone ? `chip ${tone}` : "chip"}>{children}</span>
}
```

`src/components/SearchField.tsx`:

```tsx
import type { JSX } from "react"

export interface SearchFieldProps {
  readonly id: string
  readonly label: string
  // The search now in force. Change the component's `key` when it changes.
  readonly value: string
  readonly onSearch: (value: string) => void
}

// Searches when the admin presses Enter or the phone's search key, so a half
// typed word never reloads the list.
export function SearchField({ id, label, value, onSearch }: SearchFieldProps): JSX.Element {
  return (
    <form
      className="search"
      role="search"
      onSubmit={(event) => {
        event.preventDefault()

        const typed = new FormData(event.currentTarget).get("q")

        onSearch(typeof typed === "string" ? typed.trim() : "")
      }}
    >
      <label className="sr" htmlFor={id}>
        {label}
      </label>
      <input className="input" type="search" id={id} name="q" placeholder={label} defaultValue={value} maxLength={200} />
    </form>
  )
}
```

`src/components/SegmentedFilter.tsx`:

```tsx
import type { JSX } from "react"

export interface SegmentOption<V extends string> {
  readonly value: V
  readonly label: string
}

export interface SegmentedFilterProps<V extends string> {
  readonly label: string
  readonly options: readonly SegmentOption<V>[]
  readonly value: V
  readonly onChange: (value: V) => void
}

export function SegmentedFilter<V extends string>({ label, options, value, onChange }: SegmentedFilterProps<V>): JSX.Element {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => {
            onChange(option.value)
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
```

`src/components/RouteErrorView.tsx`:

```tsx
import type { JSX } from "react"
import { EmptyState } from "./EmptyState.js"
import { ErrorState } from "./ErrorState.js"

export interface RouteErrorViewProps {
  readonly forbidden: boolean
  readonly offline: boolean
  readonly onRetry: () => void
  // Ask the server again whether this account is still an admin.
  readonly onRecheck: () => void
}

export function RouteErrorView({ forbidden, offline, onRetry, onRecheck }: RouteErrorViewProps): JSX.Element {
  return (
    <div className="wrap stack lg">
      {forbidden ? (
        <EmptyState
          icon="lock"
          title="This account is no longer a quiz admin"
          text="The admin role may have been removed. Check again, or sign in with another account."
          action={
            <button type="button" className="btn" onClick={onRecheck}>
              Check again
            </button>
          }
        />
      ) : (
        <ErrorState noun="this page" offline={offline} onRetry={onRetry} />
      )}
    </div>
  )
}
```

`src/pages/-route-states.tsx` (the `-` prefix keeps it out of the route tree):

```tsx
import { useRouter } from "@tanstack/react-router"
import { LoadingList } from "../components/LoadingList.js"
import { RouteErrorView } from "../components/RouteErrorView.js"
import { resetAdminAccess } from "../lib/admin-access.js"
import { isForbidden } from "../lib/load.js"
import { useOnline } from "../lib/network.js"

// Router defaults (see main.tsx): every screen that loads data gets a
// loading state and an error state without declaring them.
export function RoutePending() {
  return (
    <div className="wrap stack lg">
      <LoadingList noun="the page" />
    </div>
  )
}

export function RouteError({ error }: { readonly error: unknown }) {
  const router = useRouter()
  const online = useOnline()

  return (
    <RouteErrorView
      forbidden={isForbidden(error)}
      offline={!online}
      onRetry={() => {
        void router.invalidate()
      }}
      onRecheck={() => {
        resetAdminAccess()
        void router.invalidate()
      }}
    />
  )
}
```

In `src/main.tsx` import `RouteError`, `RoutePending` from `./pages/-route-states.js` (after the `react-dom/client` import) and replace `const router = createRouter({ routeTree })` with:

```tsx
const router = createRouter({
  routeTree,
  defaultPendingComponent: RoutePending,
  defaultErrorComponent: RouteError,
  // A fast page never flashes the skeleton.
  defaultPendingMs: 200,
})
```

- [ ] **Step 4: Run the tests**

Run: `pnpm --filter @pp/admin exec vitest run src/components src/pages`
Expected: PASS (adds 10 + 5). `pnpm --filter @pp/admin test`: 90 tests. Format and run the package gate (`frontend-lint` must report 0 violations: every file in `src/components` is stateless).

- [ ] **Step 5: Commit**

```bash
git add packages/admin
git commit -m "feat(admin): state and layout components and router defaults"
```

---

### Task 10: `ConfirmDialog`, `FormField`, `ConflictBanner`

**Files:**
- Create: `src/components/{ConfirmDialog,FormField,ConflictBanner}.tsx`, `src/components/dialogs.test.tsx`

**Interfaces:**
- Consumes: Task 6 `useReturnFocus`, part 1 `Icon`, the sheet CSS (`.sheet-overlay`, `.panel.sheet`).
- Produces (exact):
  - `ConfirmDialog({ open: boolean; onOpenChange: (open: boolean) => void; title: string; text: ReactNode; confirmLabel: string; cancelLabel?: string; danger?: boolean; busy?: boolean; onConfirm: () => void })`, a Radix `AlertDialog`. Focus starts on Cancel; Escape and outside tap call `onOpenChange(false)` and return focus to the opener; **confirming does not close it**: the caller calls `onOpenChange(false)` when the work succeeded, so a failure can be shown inside; while `busy` both buttons are disabled and Escape is ignored.
  - `FormField({ label: string; hint?: string; error?: string | null; children: (control: FieldControl) => ReactNode })` and `FieldControl { id; "aria-describedby"; "aria-invalid": true | undefined }`; the control spreads `{...control}`. The `role="alert"` error region is always mounted and empty until there is an error.
  - `ConflictBanner({ savedRevision: number | null; onLoadLatest: () => void })`, an alert for `409 draft_changed`: "This draft changed while you were editing. Claude saved revision N. Your change was not saved." and a "Load latest" button.

- [ ] **Step 1: Write the failing test**

`src/components/dialogs.test.tsx`:

```tsx
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"
import { ConfirmDialog, type ConfirmDialogProps } from "./ConfirmDialog.js"
import { ConflictBanner } from "./ConflictBanner.js"
import { FormField } from "./FormField.js"

function Harness(props: Partial<ConfirmDialogProps>) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button type="button" onClick={() => { setOpen(true) }}>Archive</button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Archive “Warm-up”?"
        text="Learners no longer see it."
        confirmLabel="Archive quiz"
        onConfirm={() => { setOpen(false) }}
        {...props}
      />
    </>
  )
}

describe("ConfirmDialog", () => {
  it("is a named alert dialog that starts on Cancel", async () => {
    const user = userEvent.setup()

    render(<Harness />)
    await user.click(screen.getByRole("button", { name: "Archive" }))

    const dialog = await screen.findByRole("alertdialog", { name: "Archive “Warm-up”?" })

    expect(dialog).toHaveAccessibleDescription("Learners no longer see it.")
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus()
  })

  it("returns focus to its opener on Escape and on Cancel", async () => {
    const user = userEvent.setup()

    render(<Harness />)
    const opener = screen.getByRole("button", { name: "Archive" })

    await user.click(opener)
    await screen.findByRole("alertdialog")
    await user.keyboard("{Escape}")
    await waitFor(() => { expect(opener).toHaveFocus() })

    await user.click(opener)
    await user.click(await screen.findByRole("button", { name: "Cancel" }))
    await waitFor(() => { expect(opener).toHaveFocus() })
  })

  it("confirms without closing itself, so the caller can show a failure", async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()

    render(<Harness onConfirm={onConfirm} danger />)
    await user.click(screen.getByRole("button", { name: "Archive" }))

    const confirm = await screen.findByRole("button", { name: "Archive quiz" })

    expect(confirm).toHaveClass("danger")
    await user.click(confirm)

    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("alertdialog")).toBeInTheDocument()
  })

  it("while busy, disables both buttons and ignores Escape", async () => {
    const user = userEvent.setup()

    render(<Harness busy />)
    await user.click(screen.getByRole("button", { name: "Archive" }))
    await screen.findByRole("alertdialog")

    expect(screen.getByRole("button", { name: "Archive quiz" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled()
    await user.keyboard("{Escape}")
    expect(screen.getByRole("alertdialog")).toBeInTheDocument()
  })
})

describe("FormField", () => {
  it("ties the label, hint and error to the control", () => {
    const view = render(
      <FormField label="Title" hint="Shown to learners.">
        {(control) => <input className="input" {...control} />}
      </FormField>,
    )
    const input = screen.getByLabelText("Title")

    expect(input).not.toHaveAttribute("aria-invalid")
    // The empty error region adds a trailing space to the description.
    expect(input).toHaveAccessibleDescription(/^Shown to learners\.\s*$/u)
    expect(screen.getByRole("alert")).toBeEmptyDOMElement()

    view.rerender(
      <FormField label="Title" hint="Shown to learners." error="Enter a title.">
        {(control) => <input className="input" {...control} />}
      </FormField>,
    )

    expect(screen.getByLabelText("Title")).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a title.")
    expect(screen.getByLabelText("Title")).toHaveAccessibleDescription("Shown to learners. Enter a title.")
  })

  it("keeps the error region mounted when there is no error or hint", () => {
    render(<FormField label="Name">{(control) => <input {...control} />}</FormField>)

    expect(screen.getByRole("alert")).toBeEmptyDOMElement()
    expect(screen.getByLabelText("Name")).toHaveAttribute("aria-describedby", screen.getByRole("alert").id)
  })

  it("gives two fields on one page different ids", () => {
    render(
      <>
        <FormField label="One">{(control) => <input {...control} />}</FormField>
        <FormField label="Two">{(control) => <input {...control} />}</FormField>
      </>,
    )

    expect(screen.getByLabelText("One").id).not.toBe(screen.getByLabelText("Two").id)
  })
})

describe("ConflictBanner", () => {
  it("names the saved revision and loads the latest", async () => {
    const onLoadLatest = vi.fn()
    const view = render(<ConflictBanner savedRevision={8} onLoadLatest={onLoadLatest} />)

    expect(screen.getByRole("alert")).toHaveTextContent("This draft changed while you were editing.")
    expect(screen.getByRole("alert")).toHaveTextContent("Claude saved revision 8. Your change was not saved.")
    await userEvent.click(screen.getByRole("button", { name: "Load latest" }))
    expect(onLoadLatest).toHaveBeenCalledTimes(1)

    view.rerender(<ConflictBanner savedRevision={null} onLoadLatest={onLoadLatest} />)
    expect(screen.getByRole("alert")).toHaveTextContent("A newer revision was saved. Your change was not saved.")
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/admin exec vitest run src/components/dialogs.test.tsx`
Expected: FAIL, unresolved `./ConfirmDialog.js`, `./ConflictBanner.js`, `./FormField.js`.

- [ ] **Step 3: Implement**

`src/components/ConfirmDialog.tsx`:

```tsx
import { AlertDialog } from "radix-ui"
import type { JSX, ReactNode } from "react"
import { useReturnFocus } from "../lib/return-focus.js"

export interface ConfirmDialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly title: string
  readonly text: ReactNode
  readonly confirmLabel: string
  readonly cancelLabel?: string
  // A destructive action: the confirm button is red.
  readonly danger?: boolean
  // The confirmed work is running: nothing can be cancelled or repeated.
  readonly busy?: boolean
  // Does not close the dialog. The caller closes it with `onOpenChange(false)`
  // when the work succeeded, and can keep it open to show a failure.
  readonly onConfirm: () => void
}

// Prototype `App.confirm`. Focus starts on Cancel, so Enter never confirms by
// accident, and Escape or a tap outside cancels (unless busy).
export function ConfirmDialog({ open, onOpenChange, title, text, confirmLabel, cancelLabel = "Cancel", danger, busy, onConfirm }: ConfirmDialogProps): JSX.Element {
  const focus = useReturnFocus()

  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="sheet-overlay" />
        <AlertDialog.Content
          className="panel sheet"
          {...focus}
          onEscapeKeyDown={(event) => {
            if (busy) {
              event.preventDefault()
            }
          }}
        >
          <div className="panel-head">
            <AlertDialog.Title>{title}</AlertDialog.Title>
          </div>
          <div className="panel-body">
            <AlertDialog.Description asChild>
              <div>{text}</div>
            </AlertDialog.Description>
            <div className="actions">
              <AlertDialog.Cancel className="btn sec" disabled={busy}>
                {cancelLabel}
              </AlertDialog.Cancel>
              <button type="button" className={danger ? "btn danger" : "btn"} disabled={busy} aria-busy={busy} onClick={onConfirm}>
                {confirmLabel}
              </button>
            </div>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
```

`src/components/FormField.tsx`:

```tsx
import { useId, type JSX, type ReactNode } from "react"

// What the control inside a field must spread onto itself.
export interface FieldControl {
  readonly id: string
  readonly "aria-describedby": string
  readonly "aria-invalid": true | undefined
}

export interface FormFieldProps {
  readonly label: string
  readonly hint?: string
  // Empty or missing means "valid".
  readonly error?: string | null
  readonly children: (control: FieldControl) => ReactNode
}

// Prototype `.field`: label, control, hint, error. The error region is always
// in the page and starts empty, because a live region that appears together
// with its text is not reliably announced.
export function FormField({ label, hint, error, children }: FormFieldProps): JSX.Element {
  const id = useId()
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const message = error ?? ""

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        "aria-describedby": hint ? `${hintId} ${errorId}` : errorId,
        "aria-invalid": message === "" ? undefined : true,
      })}
      {hint ? (
        <p className="hint" id={hintId}>
          {hint}
        </p>
      ) : null}
      <p className="err" id={errorId} role="alert">
        {message}
      </p>
    </div>
  )
}
```

`src/components/ConflictBanner.tsx`:

```tsx
import type { JSX } from "react"
import { Icon } from "./Icon.js"

export interface ConflictBannerProps {
  // The revision now saved (`409 draft_changed` carries it), when known.
  readonly savedRevision: number | null
  readonly onLoadLatest: () => void
}

// Prototype `conflictNotice`: shown in place of a save that the server
// refused because the draft changed underneath the admin.
export function ConflictBanner({ savedRevision, onLoadLatest }: ConflictBannerProps): JSX.Element {
  return (
    <div className="notice bad" role="alert">
      <Icon name="alert" />
      <span className="grow">
        <strong>This draft changed while you were editing.</strong>
        <br />
        {savedRevision === null ? "A newer revision was saved." : `Claude saved revision ${String(savedRevision)}.`} Your change was not saved.
      </span>
      <button type="button" className="btn sec" onClick={onLoadLatest}>
        Load latest
      </button>
    </div>
  )
}
```

- [ ] **Step 4: Run the tests and the gate**

Run: `pnpm --filter @pp/admin exec vitest run src/components/dialogs.test.tsx`
Expected: PASS, 8 tests. `pnpm --filter @pp/admin test`: 98 tests. Format and run the package gate.

- [ ] **Step 5: Commit**

```bash
git add packages/admin
git commit -m "feat(admin): ConfirmDialog, FormField and ConflictBanner"
```

---

### Task 11: Move the math candidate review

The review of AI math candidates exists in the learner app (`/admin/candidates`, approve or reject with a reason). It moves as it is, with its Tailwind classes, to the admin app's "Math" item in the More sheet.

**Files:**
- Create (by `cp`): `src/lib/math-candidates-api.ts`, `src/components/MathContent.tsx`, `src/pages/_shell.candidates.index.tsx`, `src/pages/_shell.candidates.$candidateId.tsx`, `src/pages/_shell.candidates.$candidateId.test.tsx`
- Modify: `src/lib/nav.ts`, generated `src/route.gen.ts`

**Interfaces:**
- Consumes: part 1's `apiFetch`, `ApiError`, `requireAdminAccess`; Task 7 (Tailwind layers, i18n shim, `@pp/common`).
- Produces: routes `/candidates` and `/candidates/$candidateId` (ids `/_shell/candidates/`, `/_shell/candidates/$candidateId`), the "Math" nav item (More sheet), `MathContent`, `canRenderMathContent`, `lib/math-candidates-api.ts` (`listMathGenerationRequests`, `listMathCandidates`, `getMathCandidate`, `getMathCandidateRawOutput`, `reviewMathCandidate`).

- [ ] **Step 1: Copy the files and re-root the routes**

```bash
A=packages/app/src; B=packages/admin/src
cp $A/lib/math-candidates-api.ts $B/lib/
cp $A/components/MathContent.tsx $B/components/
cp $A/pages/admin.candidates.index.tsx $B/pages/_shell.candidates.index.tsx
cp "$A/pages/admin.candidates.\$candidateId.tsx" "$B/pages/_shell.candidates.\$candidateId.tsx"
cp "$A/pages/admin.candidates.\$candidateId.test.tsx" "$B/pages/_shell.candidates.\$candidateId.test.tsx"
perl -pi -e 's#createFileRoute\("/admin/candidates#createFileRoute("/_shell/candidates#; s#/admin/candidates#/candidates#g' \
  $B/pages/_shell.candidates.index.tsx "$B/pages/_shell.candidates.\$candidateId.tsx" "$B/pages/_shell.candidates.\$candidateId.test.tsx"
```

The API paths (`/api/admin/math/...`) are untouched: the pattern matches `/admin/candidates`, not `/admin/math/candidates`.

- [ ] **Step 2: Adapt the test to the admin app's guard**

The learner app's test mocked its sign-in guard and stubbed `/api/me`; the admin shell has `requireAdminAccess` instead (covered by `admin-access.test.ts`), and the "redirects a learner away" cases have no meaning here. Save as `edit-candidates-test.mjs` outside the repo (for example in `/tmp`) and run it from the repo root with `node /tmp/edit-candidates-test.mjs`:

```js
import { readFileSync, writeFileSync } from "node:fs"

const file = "packages/admin/src/pages/_shell.candidates.$candidateId.test.tsx"
let text = readFileSync(file, "utf8")

function replace(from, to) {
  if (!text.includes(from)) {
    throw new Error(`Not found: ${from.slice(0, 70)}`)
  }

  text = text.replace(from, () => to)
}

function cut(start, end) {
  const a = text.indexOf(start)
  const b = text.indexOf(end)

  if (a === -1 || b === -1 || b < a) {
    throw new Error(`Cannot cut from ${start.slice(0, 50)}`)
  }

  text = text.slice(0, a) + text.slice(b)
}

// The sign-in guard now lives in the shell route, and is a different module.
replace(
  'vi.mock("../lib/auth-guard.js", () => ({ requireAuth: vi.fn() }))',
  'vi.mock("../lib/admin-access.js", () => ({\n  requireAdminAccess: vi.fn(() => Promise.resolve()),\n  resetAdminAccess: vi.fn(),\n}))',
)
// The admin app never asks /api/me who the account is.
cut("const profile = {", "function respondTo(")
replace('    "/api/me": profile,\n', "")
// "A learner is redirected away" is covered by admin-access.test.ts now.
cut('  it.each(["/candidates", `/candidates/${candidateId}`])(', '  it("renders learner presentation and canonical math with HTML and MathML"')
replace("  screen,\n  waitFor,\n  within,", "  screen,\n  within,")
writeFileSync(file, text)
```

- [ ] **Step 3: Add the nav item and regenerate the routes**

In `src/lib/nav.ts` add to `NAV_ITEMS` after the Overview item:

```ts
  { to: "/candidates", label: "Math", icon: "calc", phone: false },
```

Run: `pnpm --filter @pp/admin exec vite build`
Expected: `src/route.gen.ts` now has `/_shell/candidates/` and `/_shell/candidates/$candidateId`; `git diff` shows only route-tree changes plus the files above.

- [ ] **Step 4: Run the tests and the gate**

Run: `pnpm --filter @pp/admin typecheck && pnpm --filter @pp/admin exec vitest run src/pages/_shell.candidates`
Expected: no type errors; PASS, 10 tests (the moved cases minus the two "redirects a learner away"). `pnpm --filter @pp/admin test`: 108 tests. Format and run the package gate.

- [ ] **Step 5: Commit**

```bash
git add packages/admin
git commit -m "feat(admin): move the math candidate review into the admin app"
```

---

File 1 ends here. Continue with Tasks 12-14 in `2026-12-02-phase-1b-part-2-admin-ui-kit-and-screens-b.md`; Tasks 15-16 and the closing sections are in `...-screens-c.md`.
