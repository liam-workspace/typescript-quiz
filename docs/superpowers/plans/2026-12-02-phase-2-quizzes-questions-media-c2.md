# Phase 2 (c2): Quizzes, Questions and Media, the Admin App: the Editor Shell, Quiz Lifecycle and Quiz Page

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the admin app's draft editor shell (outline, reorder, conflict banner, unsaved-changes prompt), the create, import and export screens, the revise/archive/delete actions, and the quiz page with versions, the problems notice and publish with a violations panel.

**Architecture:** Every change goes through `useDraftEditor.apply`, which runs it at the current revision, refetches the draft, and turns a 409 `draft_changed` into the `ConflictBanner`. State lives in hooks (`useDraftEditor`, `useUnsavedPrompt`, `useQuizActions`) and route pages, as `frontend-lint` requires; components stay stateless.

**Tech Stack:** React 19, TanStack Router (file routes, `useBlocker`), Part 2's `Sheet` and `ConfirmDialog`, `@pp/common`, Vitest 4 with Testing Library and user-event. No Docker needed.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 2: Lifecycle, Draft editing, Concurrency, Publication checks, API, Media upload, Surfaces, Geometry figures, Data; Errors and audit; Testing). Earlier plans, executed before this one: `2026-12-02-phase-1-security-and-admin-mcp.md` (token policy, guards, `AuditActor`/`insertAdminAudit`, `GET /api/admin/me`, MCP read tools and `defineTool`), `2026-12-02-phase-1b-admin-app-split.md` (`packages/admin` shell and API client) and `2026-12-02-phase-1b-part-2-admin-ui-kit-and-screens.md` (UI kit, quizzes/results/learners screens; read its "Interfaces" section first).

**This plan is split by layer into ordered files** (task numbers are continuous, execute in this order):
  - `2026-12-02-phase-2-quizzes-questions-media-a.md`: Tasks 1-3, the shared figure renderer, interchange schema and draft contract in `@pp/common`
  - `2026-12-02-phase-2-quizzes-questions-media-a2.md`: Tasks 4-8, migration 1018 and the database core: lock and revision, version read, create, archive, delete, revise
  - `2026-12-02-phase-2-quizzes-questions-media-a3.md`: Tasks 9-11, draft editing in the database: settings, sections, groups, questions, reorder
  - `2026-12-02-phase-2-quizzes-questions-media-a4.md`: Tasks 12-15, validation and publish by revision, admin reads, media upload tickets, archived-quiz rules
  - `2026-12-02-phase-2-quizzes-questions-media-a5.md`: Tasks 16-18, the HTTP API: lifecycle, draft content, media library and upload tickets
  - `2026-12-02-phase-2-quizzes-questions-media-a6.md`: Tasks 19-21, audit completeness, OpenAPI and the learner app (geometry and figures)
  - `2026-12-02-phase-2-quizzes-questions-media-b.md`: Tasks 22-26, the MCP write tools
  - `2026-12-02-phase-2-quizzes-questions-media-c.md`: Tasks 27-30, the admin app foundations: API clients, form model, previews, figure editor
  - `2026-12-02-phase-2-quizzes-questions-media-c2.md`: Tasks 31-33, the admin app: editor shell, create/import/export, quiz page and publish (this file)
  - `2026-12-02-phase-2-quizzes-questions-media-c3.md`: Tasks 34-36, the admin app: section, group and question forms, questions list
  - `2026-12-02-phase-2-quizzes-questions-media-c4.md`: Tasks 37-39, the admin app: media, the browser upload page, nav and the final gate

**Earlier file:** `2026-12-02-phase-2-quizzes-questions-media-c.md` (must be executed first; its "Interfaces for later plans" lists what this file consumes). **This file is continued by `2026-12-02-phase-2-quizzes-questions-media-c3.md`.**

## Global Constraints

Copied from the spec (`Phase 2`, `Geometry figures`, `Errors and audit`, `Testing`), one line each. Every task's requirements include this section.

- Lifecycle: **Create** a new quiz with an empty draft. **Revise** clones the published version into a draft, one draft per quiz. **Delete draft** only when a published version also exists. **Delete quiz** only if never published; it removes its draft. **Archive / unarchive**: archived is hidden from the library and takes no new attempts; past results stay visible; attempts in progress can finish. **Publish** must name the draft revision and is refused while violations exist.
- Revise copies, in one transaction: sections, instructions, stimuli, groups, questions with the same `question_key`, choices, tags and `question_math` rows (plus the new `figure` column). It must clone in the database; export then import would lose worked solutions. Deleting a draft or a never-published quiz releases math candidates (`ai_generation_candidate.test_version_id`) that point at the removed draft. Import into a quiz that already has a draft returns 409 `draft_exists`.
- Draft editing: quiz title and level; sections (instructions, playback rules); question groups (with their stimulus); questions (prompt, formula blocks, type, points, tags, choices) can each be added, changed, removed and reordered. A question update replaces its whole choice list. `question_key` is generated when omitted and never changes. Validation reuses the `@pp/common` schemas, including the SVG allowlist and the rule that a stimulus may only tighten playback limits. The draft's duration is the sum of its sections, maintained by the server. Reordering renumbers inside the transaction through a temporary offset because ordinals are unique. A question with a verified solution (`question_math`) cannot be edited (409 `math_question_locked`); it can be moved, or removed and replaced.
- Concurrency: `test_version.revision` starts at 1. Every draft change and publish sends the revision it read. The server increments it in the same transaction or returns 409 `draft_changed` with the current revision.
- Publication checks: existing violations plus `no_sections`, `empty_section`, `empty_group`, `invalid_formula` (every math block must render with the renderer used by math import). `GET .../validation` returns them without publishing.
- Geometry: section type `geometry`. `figure` on a question is `{kind:"rect",w,h}`, `{kind:"triangle",a,b}`, `{kind:"circle",r}` or `{kind:"angle",deg}` (`deg` may be `"?"`). Numbers are above zero; triangle `a + b < 180`; angle `0 < deg < 180`. Units are cm. The renderer lives in `@pp/common`, draws the figure and its screen-reader description from the numbers, with "Not drawn to scale" under it. Violations `figure_mismatch` (for the recognised prompts: area and perimeter of a rectangle, third angle of a triangle, diameter of a circle, the marked answer must equal the computed value) and `invalid_figure` (bad numbers). Saving or publishing is refused while either exists. Figures are in export and import, in the MCP question tools (`figure` argument) and in the learner and admin previews.
- Media upload: MP3, WAV, PNG, JPEG or WebP, up to 20 MB. Tickets: 32 random bytes, only the SHA-256 stored, expire after 10 minutes, work once, bound to kind and MIME type. `POST /api/media-uploads` checks the token in a guard before the body is read; the ticket is marked used in the same transaction as the media row so a failed upload can be retried; identical bytes resolve the ticket to the existing asset; the token can only add one media file.
- Audit: every admin change inserts an `admin_audit_log` row **in the same transaction**, with the admin subject and the client id (`insertAdminAudit` from `@pp/db/admin`, Phase 1). This includes the existing question patch.
- MCP tools declare `readOnlyHint` or `destructiveHint` (publish, delete, remove, archive are destructive). The MCP keeps its response size guard and 256 KB request limit, never imports `@pp/db`, and only calls `/api/admin/` paths. API errors keep the problem format and the MCP shows the problem type, title and violations (never tokens or stack traces).
- `docs/api/openapi.yaml` is updated with every API change. Every phase passes `pnpm typecheck`, `pnpm test` and `pnpm lint`.
- Style (enforced by `pnpm lint` / Prettier): TypeScript ESM, no semicolons, double quotes, trailing commas, 80 columns, `.js` suffix on relative imports. Code blocks in this plan are written compactly: before each commit run `pnpm exec prettier --write <touched files>` and `pnpm exec oxlint <touched dirs>` and fix what they report.
- Environment: do not add dependencies (`pnpm install` needs a registry token that is not available; use what `node_modules` has). `@pp/db` and `@pp/server` read `@pp/common` / `@pp/db` from `dist`: after changing `packages/common` or `packages/db` run `pnpm --filter @pp/common build` (and `pnpm --filter @pp/db build`) before running tests in a package that depends on it. Each `packages/db` and `packages/server` test file starts PostgreSQL 16 through Testcontainers (about 70 s per file, Docker must run): run only the files a task names; the full suite runs once, in the last task of the last file.
- Branch `feature/admin-management` stays checked out. Commit after each task. Never push, merge, tag or switch branches (a push to `main` deploys production).

## Review Focus

Inputs and conditions the spec implies but a happy path would miss, each pinned by a named test in the task that owns it:

1. A conflicting save (another writer got there first) keeps what the author typed, shows the banner with the newer revision, and `Load latest` shows the other writer's version. Task 31.
2. Leaving the editor with unsaved changes asks first; Stay keeps the page and the typing; Leave goes ahead. Task 31.
3. Import refuses non-JSON, a document without title, slug and sections, and a file over 256 KB before sending, and shows the server's refusal (`draft_exists`) in words. Task 32.
4. Delete, archive and revise each confirm in the prototype's words, say what stays live, and a server refusal is shown, not swallowed. Task 32.
5. Publish sends the revision that was checked; a draft that changed in between is a conflict message, not a silent publish; blocked while violations exist. Task 33.

## File structure

- `packages/admin/src/lib`: create `node-ref.ts`, `draft-order.ts`, `use-draft-editor.ts`, `use-unsaved-prompt.ts`, `use-quiz-actions.ts` (+ tests).
- `packages/admin/src/components`: create `OutlineTree`, `SettingsForm`, `QuizActions`, `QuizActionDialogs`, `PublishPanel`, `ViolationList`, `VersionsList` (+ tests).
- `packages/admin/src/pages`: create `_shell.quizzes.new.tsx`, `_shell.quizzes.import.tsx`, `_shell.quizzes.$testId.{edit,check,export}.tsx`; overwrite `_shell.quizzes.$testId.tsx`; modify the quizzes list page; generated `src/route.gen.ts`.

---

### Task 31: The draft editor shell: route, outline, reorder, conflict banner, unsaved-changes prompt

**Files:**
- Create: `packages/admin/src/lib/{node-ref,draft-order,use-draft-editor,use-unsaved-prompt}.ts`, `packages/admin/src/components/{OutlineTree,SettingsForm}.tsx`, `packages/admin/src/pages/_shell.quizzes.$testId.edit.tsx`
- Modify: generated `packages/admin/src/route.gen.ts` (by `pnpm --filter @pp/admin exec vite build`)
- Test: `packages/admin/src/lib/{draft-order,use-draft-editor,use-unsaved-prompt}.test.ts(x)`, `packages/admin/src/components/OutlineTree.test.tsx`, `packages/admin/src/pages/quiz-editor.test.tsx`

**Interfaces:**
- Consumes: Tasks 27 to 30; Part 2: `ConflictBanner({ savedRevision, onLoadLatest })`, `ConfirmDialog`, `showToast`; Phase 1b shell. Read Part 2's "Interfaces" section first and adapt prop names at the call sites if they differ.
- Produces:
  - `node-ref.ts`: `type NodeRef = { kind: "settings" } | { kind: "s" | "g" | "q"; id: string }`, `parseNode(text: string | undefined): NodeRef | null`, `nodeText(ref): string` (`settings`, `s:<id>`, `g:<id>`, `q:<id>`).
  - `draft-order.ts`: `moveInOrder(detail, kind: "s" | "g" | "q", id, direction: -1 | 1): DraftOrder | null` (the request that moves one item; null at an end), `findNode(detail, ref)`, `outlineLabel`.
  - `useDraftEditor(initial: VersionDetail)`: `{ detail, busy, error, conflict: number | null, apply(change), reload() }` where `apply(change: (revision: number) => Promise<unknown>)` runs a change at the current revision, refetches, and returns `true`; on `draft_changed` it sets `conflict` and returns `false`.
  - `useUnsavedPrompt(dirty: boolean): { blocked: boolean; stay(): void; leave(): void }` (blocks in-app navigation away while dirty; no `beforeunload`).
  - `OutlineTree` (stateless), `SettingsForm` (title and level), the route `/quizzes/$testId/edit` (search `node=<settings|s:id|g:id|q:id>`) and exported `DraftEditorScreen({ test, initial, node, onNode })`.

- [ ] **Step 1: Write the failing tests**

`packages/admin/src/lib/draft-order.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import { IDS, questionOf, versionDetail } from "../test/fixtures.js"
import { findNode, moveInOrder } from "./draft-order.js"
import { nodeText, parseNode } from "./node-ref.js"

const two = () => {
  const d = versionDetail()

  d.sections.push({ ...d.sections[0], id: "00000000-0000-4000-8000-0000000000b2", ordinal: 2, title: "Second", groups: [] })

  return d
}

describe("moveInOrder", () => {
  it("moves a section, a group inside its section and a question inside its group", () => {
    const d = two()

    expect(moveInOrder(d, "s", d.sections[1].id, -1)).toEqual({ sections: [d.sections[1].id, IDS.section] })
    expect(moveInOrder(d, "q", IDS.q1, 1)).toEqual({ questions: { [IDS.group]: [IDS.q2, IDS.q1] } })
    expect(moveInOrder({ ...d, sections: [{ ...d.sections[0], groups: [d.sections[0].groups[0], { ...d.sections[0].groups[0], id: "g2" }] }] }, "g", "g2", -1)).toEqual({ groups: { [IDS.section]: ["g2", IDS.group] } })
  })

  it("is null at either end and for an id it does not know", () => {
    const d = two()

    expect(moveInOrder(d, "s", IDS.section, -1)).toBeNull()
    expect(moveInOrder(d, "q", IDS.q2, 1)).toBeNull()
    expect(moveInOrder(d, "q", "nope", 1)).toBeNull()
  })
})

describe("node references", () => {
  it("round-trips and refuses nonsense", () => {
    expect(parseNode("settings")).toEqual({ kind: "settings" })
    expect(parseNode(`q:${IDS.q1}`)).toEqual({ kind: "q", id: IDS.q1 })
    expect(nodeText({ kind: "g", id: "x" })).toBe("g:x")
    for (const bad of [undefined, "", "q:", "x:1", "q", "q:a b"]) {
      expect(parseNode(bad)).toBeNull()
    }
  })

  it("finds a node in the detail", () => {
    const d = versionDetail()

    expect(findNode(d, { kind: "q", id: IDS.q2 })).toMatchObject({ question: { id: IDS.q2 }, group: { id: IDS.group }, section: { id: IDS.section } })
    expect(findNode(d, { kind: "s", id: IDS.section })).toMatchObject({ section: { id: IDS.section } })
    expect(findNode(d, { kind: "q", id: "gone" })).toBeNull()
    expect(findNode(d, { kind: "settings" })).toEqual({})
  })
})
```

`packages/admin/src/lib/use-draft-editor.test.tsx`:

```tsx
import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "./api-client.js"
import { useDraftEditor } from "./use-draft-editor.js"
import { versionDetail } from "../test/fixtures.js"
import * as quizApi from "./quiz-api.js"

vi.mock("./quiz-api.js", () => ({ getVersion: vi.fn() }))

const conflict = (revision: number) =>
  Object.assign(Object.create(ApiError.prototype) as ApiError, { problem: { type: "draft_changed", title: "The draft changed since you read it.", status: 409, revision } })

describe("useDraftEditor", () => {
  beforeEach(() => vi.mocked(quizApi.getVersion).mockReset())

  it("runs a change at the current revision, then shows the refetched draft", async () => {
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 4, title: "Saved" }))
    const { result } = renderHook(() => useDraftEditor(versionDetail()))
    const change = vi.fn().mockResolvedValue({ revision: 4 })
    let ok = false

    await act(async () => { ok = await result.current.apply(change) })

    expect(ok).toBe(true)
    expect(change).toHaveBeenCalledWith(3)
    expect(result.current.detail).toMatchObject({ revision: 4, title: "Saved" })
    expect(result.current.conflict).toBeNull()
    expect(result.current.busy).toBe(false)
  })

  it("a draft_changed answer keeps the screen, remembers the newer revision and does not refetch", async () => {
    const { result } = renderHook(() => useDraftEditor(versionDetail()))
    let ok = true

    await act(async () => { ok = await result.current.apply(vi.fn().mockRejectedValue(conflict(5))) })

    expect(ok).toBe(false)
    expect(result.current.conflict).toBe(5)
    expect(result.current.detail.revision).toBe(3)
    expect(quizApi.getVersion).not.toHaveBeenCalled()
  })

  it("loading the latest clears the conflict", async () => {
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 5 }))
    const { result } = renderHook(() => useDraftEditor(versionDetail()))

    await act(async () => { await result.current.apply(vi.fn().mockRejectedValue(conflict(5))) })
    await act(async () => { await result.current.reload() })

    expect(result.current.conflict).toBeNull()
    expect(result.current.detail.revision).toBe(5)
  })

  it("any other failure becomes a readable message", async () => {
    const { result } = renderHook(() => useDraftEditor(versionDetail()))
    const refused = Object.assign(Object.create(ApiError.prototype) as ApiError, { problem: { type: "validation_failed", title: "Refused", status: 422, violations: [{ rule: "figure_mismatch", detail: "It should be 40 cm²." }] } })

    await act(async () => { await result.current.apply(vi.fn().mockRejectedValue(refused)) })

    expect(result.current.error).toBe("It should be 40 cm².")
    expect(result.current.conflict).toBeNull()
  })
})
```

`packages/admin/src/lib/use-unsaved-prompt.test.tsx`:

```tsx
import { act, cleanup, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { useUnsavedPrompt } from "./use-unsaved-prompt.js"

afterEach(cleanup)

function Probe({ dirty }: { readonly dirty: boolean }) {
  const prompt = useUnsavedPrompt(dirty)

  return (
    <div>
      <p data-testid="state">{prompt.blocked ? "blocked" : "free"}</p>
      <button onClick={prompt.stay}>stay</button>
      <button onClick={prompt.leave}>leave</button>
    </div>
  )
}

describe("useUnsavedPrompt", () => {
  it("lets navigation through while nothing is unsaved", async () => {
    const { router } = renderWithRouter(<Probe dirty={false} />, "/quizzes")

    await act(() => router.navigate({ to: "/learners" }))

    expect(router.state.location.pathname).toBe("/learners")
  })

  it("holds in-app navigation while dirty, and stay keeps the page", async () => {
    const { router } = renderWithRouter(<Probe dirty />, "/quizzes")

    await act(() => router.navigate({ to: "/learners" }))
    expect(screen.getByTestId("state")).toHaveTextContent("blocked")
    expect(router.state.location.pathname).toBe("/quizzes")

    await act(async () => screen.getByText("stay").click())
    expect(screen.getByTestId("state")).toHaveTextContent("free")
    expect(router.state.location.pathname).toBe("/quizzes")
  })

  it("leave lets the held navigation go ahead", async () => {
    const { router } = renderWithRouter(<Probe dirty />, "/quizzes")

    await act(() => router.navigate({ to: "/learners" }))
    await act(async () => screen.getByText("leave").click())

    expect(router.state.location.pathname).toBe("/learners")
  })
})
```

`packages/admin/src/components/OutlineTree.test.tsx`:

```tsx
import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { IDS, questionOf, versionDetail } from "../test/fixtures.js"
import { OutlineTree } from "./OutlineTree.js"

afterEach(cleanup)

const props = () => ({ detail: versionDetail(), selected: null, onSelect: vi.fn(), onMove: vi.fn(), onAdd: vi.fn(), hrefFor: (node: string) => `#${node}` })

describe("OutlineTree", () => {
  it("lists sections, groups and numbered questions, and marks the selected one", () => {
    render(<OutlineTree {...props()} selected={{ kind: "q", id: IDS.q2 }} />)

    expect(screen.getByRole("link", { name: /Geometry · 10 min/ })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Questions without material/ })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /1\. What is the area of this rectangle\?/ })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /2\. Which picture shows a triangle\?/ })).toHaveAttribute("aria-current", "true")
    expect(screen.getByRole("link", { name: "Quiz title and level" })).toHaveAttribute("href", "#settings")
  })

  it("marks a locked question and names the group's material", () => {
    const d = versionDetail()

    d.sections[0].groups[0].questions[0] = questionOf({ locked: true })
    d.sections[0].groups[0].stimulus = { id: "st", type: "passage", title: "The Garden", bodyText: "x", mediaFilename: null, mediaKind: null, imageSvg: null, maxPlays: null, allowPause: null, allowSeek: null }
    render(<OutlineTree {...props()} detail={d} />)

    expect(screen.getByRole("link", { name: /The Garden/ })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /1\./ }).querySelector("svg")).not.toBeNull()
  })

  it("move buttons are disabled at the ends and report the move; the add rows report their parent", async () => {
    const p = props()

    render(<OutlineTree {...p} />)

    expect(screen.getByRole("button", { name: /Move 1\. What is the area.* up/ })).toBeDisabled()
    expect(screen.getByRole("button", { name: /Move 2\. Which picture.* down/ })).toBeDisabled()
    await userEvent.click(screen.getByRole("button", { name: /Move 1\. What is the area.* down/ }))
    expect(p.onMove).toHaveBeenCalledWith("q", IDS.q1, 1)

    await userEvent.click(screen.getByRole("button", { name: "Add question" }))
    expect(p.onAdd).toHaveBeenCalledWith("q", IDS.group)
    await userEvent.click(screen.getByRole("button", { name: "Add question group" }))
    expect(p.onAdd).toHaveBeenCalledWith("g", IDS.section)
    await userEvent.click(screen.getByRole("button", { name: "Add section" }))
    expect(p.onAdd).toHaveBeenCalledWith("s", "")
    expect(within(screen.getByRole("navigation", { name: "Draft outline" })).getAllByRole("link").length).toBeGreaterThan(3)
  })
})
```

`packages/admin/src/pages/quiz-editor.test.tsx`:

```tsx
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "../lib/api-client.js"
import * as quizApi from "../lib/quiz-api.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { IDS, versionDetail } from "../test/fixtures.js"
import { DraftEditorScreen } from "./_shell.quizzes.$testId.edit.js"

vi.mock("../lib/quiz-api.js", () => ({ getVersion: vi.fn(), patchDraft: vi.fn(), reorderDraft: vi.fn(), validateDraft: vi.fn().mockResolvedValue({ violations: [] }) }))

afterEach(cleanup)

const test = { id: IDS.test, title: "Shapes and Angles", draftVersionId: IDS.version } as never

describe("the draft editor", () => {
  it("shows the draft's version and revision, and saves the settings at that revision", async () => {
    vi.mocked(quizApi.patchDraft).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 4, title: "Renamed" }))
    renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={{ kind: "settings" }} onNode={vi.fn()} />, "/quizzes")

    expect(screen.getByText("Draft v2 · revision 3 · saved")).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText("Title"))
    await userEvent.type(screen.getByLabelText("Title"), "Renamed")
    expect(screen.getByText("Draft v2 · revision 3 · unsaved changes")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() => expect(quizApi.patchDraft).toHaveBeenCalledWith(IDS.version, { revision: 3, title: "Renamed", level: "primary-step-2" }))
    await waitFor(() => expect(screen.getByText("Draft v2 · revision 4 · saved")).toBeInTheDocument())
  })

  it("a conflict shows the banner with the newer revision, keeps what was typed, and Load latest reloads", async () => {
    const stale = Object.assign(Object.create(ApiError.prototype) as ApiError, { problem: { type: "draft_changed", title: "x", status: 409, revision: 5 } })

    vi.mocked(quizApi.patchDraft).mockRejectedValue(stale)
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 5, title: "From Claude" }))
    renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={{ kind: "settings" }} onNode={vi.fn()} />, "/quizzes")

    await userEvent.clear(screen.getByLabelText("Title"))
    await userEvent.type(screen.getByLabelText("Title"), "Mine")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    expect(await screen.findByRole("alert")).toHaveTextContent(/changed while you were editing/i)
    expect(screen.getByLabelText("Title")).toHaveValue("Mine")
    await userEvent.click(screen.getByRole("button", { name: "Load latest" }))
    await waitFor(() => expect(screen.getByLabelText("Title")).toHaveValue("From Claude"))
  })

  it("moving an outline item sends the reorder at the current revision", async () => {
    vi.mocked(quizApi.reorderDraft).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 4 }))
    renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={null} onNode={vi.fn()} />, "/quizzes")

    await userEvent.click(screen.getByRole("button", { name: /Move 1\. What is the area.* down/ }))

    await waitFor(() => expect(quizApi.reorderDraft).toHaveBeenCalledWith(IDS.version, { revision: 3, questions: { [IDS.group]: [IDS.q2, IDS.q1] } }))
  })

  it("asks before leaving with unsaved changes", async () => {
    const { router } = renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={{ kind: "settings" }} onNode={vi.fn()} />, "/quizzes")

    await userEvent.type(screen.getByLabelText("Title"), "!")
    await router.navigate({ to: "/learners" })

    expect(await screen.findByRole("alertdialog")).toHaveTextContent(/unsaved changes/i)
    expect(router.state.location.pathname).toBe("/quizzes")
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/admin && npx vitest run src/lib/draft-order.test.ts src/lib/use-draft-editor.test.tsx src/lib/use-unsaved-prompt.test.tsx src/components/OutlineTree.test.tsx src/pages/quiz-editor.test.tsx`
Expected: FAIL (missing modules).

- [ ] **Step 3: Implement.**

`lib/node-ref.ts`:

```ts
export type NodeRef = { kind: "settings" } | { kind: "s" | "g" | "q"; id: string }

export function parseNode(text: string | undefined): NodeRef | null {
  if (text === "settings") {
    return { kind: "settings" }
  }

  const match = /^([sgq]):([0-9A-Za-z-]+)$/u.exec(text ?? "")

  return match ? { kind: match[1] as "s" | "g" | "q", id: match[2] } : null
}

export const nodeText = (ref: NodeRef): string => (ref.kind === "settings" ? "settings" : `${ref.kind}:${ref.id}`)
```

`lib/draft-order.ts`:

```ts
import type { DraftOrder, VersionDetail, VersionGroup, VersionQuestion, VersionSection } from "@pp/common"
import type { NodeRef } from "./node-ref.js"

export interface FoundNode { section?: VersionSection; group?: VersionGroup; question?: VersionQuestion }

export function findNode(detail: VersionDetail, ref: NodeRef): FoundNode | null {
  if (ref.kind === "settings") {
    return {}
  }

  for (const section of detail.sections) {
    if (ref.kind === "s" && section.id === ref.id) {
      return { section }
    }

    for (const group of section.groups) {
      if (ref.kind === "g" && group.id === ref.id) {
        return { section, group }
      }

      const question = group.questions.find((q) => q.id === ref.id)

      if (ref.kind === "q" && question) {
        return { section, group, question }
      }
    }
  }

  return null
}

function swapped(ids: string[], id: string, direction: -1 | 1): string[] | null {
  const from = ids.indexOf(id)
  const to = from + direction

  if (from < 0 || to < 0 || to >= ids.length) {
    return null
  }

  const next = [...ids]

  ;[next[from], next[to]] = [next[to], next[from]]

  return next
}

/** The reorder request that moves one item a step; null at an end or for an unknown id. */
export function moveInOrder(detail: VersionDetail, kind: "s" | "g" | "q", id: string, direction: -1 | 1): DraftOrder | null {
  if (kind === "s") {
    const sections = swapped(detail.sections.map((s) => s.id), id, direction)

    return sections ? { sections } : null
  }

  for (const section of detail.sections) {
    if (kind === "g") {
      const groups = swapped(section.groups.map((g) => g.id), id, direction)

      if (groups) {
        return { groups: { [section.id]: groups } }
      }
    } else {
      for (const group of section.groups) {
        const questions = swapped(group.questions.map((q) => q.id), id, direction)

        if (questions) {
          return { questions: { [group.id]: questions } }
        }
      }
    }
  }

  return null
}

export function outlineLabel(detail: VersionDetail): Map<string, string> {
  const labels = new Map<string, string>()
  let number = 0

  for (const section of detail.sections) {
    for (const group of section.groups) {
      for (const question of group.questions) {
        number += 1
        labels.set(question.id, `${number}. ${question.prompt.replace(/\s+/gu, " ").trim()}`)
      }
    }
  }

  return labels
}
```

`lib/use-draft-editor.ts`:

```ts
import type { VersionDetail } from "@pp/common"
import { useState } from "react"
import { describeProblem, problemOf } from "./problem.js"
import { getVersion } from "./quiz-api.js"

export interface DraftEditor {
  detail: VersionDetail
  busy: boolean
  error: string | null
  /** The newer revision another writer saved, while this screen still shows the old one. */
  conflict: number | null
  apply(change: (revision: number) => Promise<unknown>): Promise<boolean>
  reload(): Promise<void>
}

export function useDraftEditor(initial: VersionDetail): DraftEditor {
  const [detail, setDetail] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<number | null>(null)

  async function reload(): Promise<void> {
    setDetail(await getVersion(initial.versionId))
    setConflict(null)
    setError(null)
  }

  async function apply(change: (revision: number) => Promise<unknown>): Promise<boolean> {
    setBusy(true)
    setError(null)

    try {
      await change(detail.revision)
      setDetail(await getVersion(initial.versionId))
      setConflict(null)

      return true
    } catch (caught) {
      const problem = problemOf(caught)

      if (problem?.type === "draft_changed") {
        setConflict(problem.revision ?? detail.revision + 1)
      } else {
        setError(describeProblem(caught))
      }

      return false
    } finally {
      setBusy(false)
    }
  }

  return { detail, busy, error, conflict, apply, reload }
}
```

`lib/use-unsaved-prompt.ts`:

```ts
import { useBlocker } from "@tanstack/react-router"

/**
 * Holds in-app navigation while there are unsaved changes and hands the decision to the
 * caller (which shows a ConfirmDialog). No `beforeunload`: the browser Back button is out of scope.
 */
export function useUnsavedPrompt(dirty: boolean): { blocked: boolean; stay(): void; leave(): void } {
  const blocker = useBlocker({ shouldBlockFn: () => dirty, enableBeforeUnload: false, withResolver: true })

  return {
    blocked: blocker.status === "blocked",
    stay: () => blocker.reset?.(),
    leave: () => blocker.proceed?.(),
  }
}
```

`components/OutlineTree.tsx` (stateless; `hrefFor` lets the page build typed `Link` hrefs; the links are plain anchors with the editor's own URL so the test needs no routes):

```tsx
import type { VersionDetail } from "@pp/common"
import { outlineLabel } from "../lib/draft-order.js"
import { nodeText, type NodeRef } from "../lib/node-ref.js"
import { Icon, type IconName } from "./Icon.js"

export interface OutlineTreeProps {
  readonly detail: VersionDetail
  readonly selected: NodeRef | null
  readonly onSelect: (ref: NodeRef) => void
  readonly onMove: (kind: "s" | "g" | "q", id: string, direction: -1 | 1) => void
  readonly onAdd: (kind: "s" | "g" | "q", parentId: string) => void
  readonly hrefFor: (node: string) => string
}

const SECTION_ICON: Record<string, IconName> = { listening: "headphones", reading: "book", math: "calc", geometry: "shapes", grammar: "list", vocabulary: "pen" }

export function OutlineTree({ detail, selected, onSelect, onMove, onAdd, hrefFor }: OutlineTreeProps) {
  const labels = outlineLabel(detail)
  const current = (kind: string, id: string): "true" | undefined => (selected && selected.kind === kind && "id" in selected && selected.id === id ? "true" : undefined)

  const Node = (props: { cls: string; kind: "s" | "g" | "q"; id: string; icon: IconName; label: string; index: number; count: number }) => (
    <div className={`node ${props.cls}`}>
      <a
        href={hrefFor(`${props.kind}:${props.id}`)}
        aria-current={current(props.kind, props.id)}
        onClick={(event) => { event.preventDefault(); onSelect({ kind: props.kind, id: props.id }) }}
      >
        <Icon name={props.icon} size="sm" />
        <span>{props.label}</span>
      </a>
      <button className="iconbtn" type="button" aria-label={`Move ${props.label} up`} disabled={props.index === 0} onClick={() => onMove(props.kind, props.id, -1)}><Icon name="up" size="sm" /></button>
      <button className="iconbtn" type="button" aria-label={`Move ${props.label} down`} disabled={props.index >= props.count - 1} onClick={() => onMove(props.kind, props.id, 1)}><Icon name="down" size="sm" /></button>
    </div>
  )

  return (
    <nav className="stack" aria-label="Draft outline">
      <a
        className="btn ghost"
        href={hrefFor("settings")}
        onClick={(event) => { event.preventDefault(); onSelect({ kind: "settings" }) }}
      >
        <Icon name="pen" size="sm" />Quiz title and level
      </a>
      {detail.sections.map((section, si) => (
        <div className="sectionblock" key={section.id}>
          {Node({ cls: "sec", kind: "s", id: section.id, icon: SECTION_ICON[section.type] ?? "list", label: `${section.title} · ${Math.round(section.durationSeconds / 60)} min`, index: si, count: detail.sections.length })}
          {section.groups.map((group, gi) => (
            <div key={group.id}>
              {Node({ cls: "grp", kind: "g", id: group.id, icon: group.stimulus?.type === "audio" ? "headphones" : group.stimulus ? "image" : "list", label: group.stimulus ? group.stimulus.title ?? group.stimulus.mediaFilename ?? `${group.stimulus.type} material` : "Questions without material", index: gi, count: section.groups.length })}
              {group.questions.map((question, qi) => Node({ cls: "que", kind: "q", id: question.id, icon: question.locked ? "lock" : "chev", label: labels.get(question.id) ?? question.prompt, index: qi, count: group.questions.length }))}
              <div className="node que">
                <button className="addrow" type="button" onClick={() => onAdd("q", group.id)}><Icon name="plus" size="sm" />Add question</button>
              </div>
            </div>
          ))}
          <div className="node grp">
            <button className="addrow" type="button" onClick={() => onAdd("g", section.id)}><Icon name="plus" size="sm" />Add question group</button>
          </div>
        </div>
      ))}
      <button className="btn sec block" type="button" onClick={() => onAdd("s", "")}><Icon name="plus" size="sm" />Add section</button>
    </nav>
  )
}

export { nodeText }
```

(`Node` is called as a function, not rendered as a component, so React keeps the keys on the wrapping elements and no component identity changes between renders. Remove the trailing `export { nodeText }` if unused; it is only there so a page can build hrefs from one place.)

`components/SettingsForm.tsx`:

```tsx
import type { QuizLevel } from "@pp/common"

export interface SettingsFormValue { title: string; level: QuizLevel | null }

export interface SettingsFormProps {
  readonly value: SettingsFormValue
  readonly onChange: (next: SettingsFormValue) => void
  readonly onSave: () => void
  readonly busy: boolean
  readonly error?: string
}

export function SettingsForm({ value, onChange, onSave, busy, error }: SettingsFormProps) {
  return (
    <form className="stack lg" noValidate onSubmit={(event) => { event.preventDefault(); onSave() }}>
      <div className="field">
        <label htmlFor="settings-title">Title</label>
        <input className="input" id="settings-title" value={value.title} aria-invalid={error ? true : undefined} aria-describedby="settings-error" onChange={(event) => onChange({ ...value, title: event.target.value })} />
      </div>
      <div className="field">
        <label htmlFor="settings-level">Level</label>
        <select className="input" id="settings-level" value={value.level ?? ""} onChange={(event) => onChange({ ...value, level: (event.target.value || null) as QuizLevel | null })}>
          <option value="primary-step-1">Step 1</option>
          <option value="primary-step-2">Step 2</option>
          <option value="">Not set</option>
        </select>
      </div>
      <p className="err" id="settings-error" role="alert">{error ?? ""}</p>
      <div className="actions"><button className="btn" type="submit" disabled={busy}>Save</button></div>
    </form>
  )
}
```

The page `pages/_shell.quizzes.$testId.edit.tsx`:

```tsx
import type { VersionDetail } from "@pp/common"
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router"
import { useEffect, useMemo, useState } from "react"
import { ConfirmDialog } from "../components/ConfirmDialog.js"
import { ConflictBanner } from "../components/ConflictBanner.js"
import { Icon } from "../components/Icon.js"
import { OutlineTree } from "../components/OutlineTree.js"
import { SettingsForm, type SettingsFormValue } from "../components/SettingsForm.js"
import { findNode, moveInOrder } from "../lib/draft-order.js"
import { getAdminTest } from "../lib/admin-api.js"
import { nodeText, parseNode, type NodeRef } from "../lib/node-ref.js"
import { patchDraft, getVersion, reorderDraft, validateDraft } from "../lib/quiz-api.js"
import { useDraftEditor } from "../lib/use-draft-editor.js"
import { useUnsavedPrompt } from "../lib/use-unsaved-prompt.js"

type TestLike = Awaited<ReturnType<typeof getAdminTest>>

export const Route = createFileRoute("/_shell/quizzes/$testId/edit")({
  validateSearch: (search: Record<string, unknown>): { node?: string } => (typeof search.node === "string" ? { node: search.node } : {}),
  loader: async ({ params }) => {
    const test = await getAdminTest(params.testId)

    if (!test.draftVersionId) {
      throw redirect({ to: "/quizzes/$testId", params })
    }

    return { test, detail: await getVersion(test.draftVersionId) }
  },
  component: EditorRoute,
})

function EditorRoute() {
  const { test, detail } = Route.useLoaderData()
  const { node } = Route.useSearch()
  const navigate = useNavigate()

  return (
    <DraftEditorScreen
      test={test}
      initial={detail}
      node={parseNode(node)}
      onNode={(ref) => void navigate({ to: "/quizzes/$testId/edit", params: { testId: test.id }, search: ref ? { node: nodeText(ref) } : {}, replace: true })}
    />
  )
}

export interface DraftEditorScreenProps {
  readonly test: TestLike
  readonly initial: VersionDetail
  readonly node: NodeRef | null
  readonly onNode: (ref: NodeRef | null) => void
}

/** The editor: outline on the left, the selected node's form in the middle, and (later tasks) a learner preview. */
export function DraftEditorScreen({ test, initial, node, onNode }: DraftEditorScreenProps) {
  const editor = useDraftEditor(initial)
  const { detail } = editor
  const [problems, setProblems] = useState<number | null>(null)
  const [settings, setSettings] = useState<SettingsFormValue>({ title: detail.title, level: detail.level })
  const saved = useMemo<SettingsFormValue>(() => ({ title: detail.title, level: detail.level }), [detail.title, detail.level])

  useEffect(() => setSettings(saved), [saved])
  useEffect(() => {
    void validateDraft(detail.versionId).then((out) => setProblems(out.violations.length), () => setProblems(null))
  }, [detail.versionId, detail.revision])

  const dirty = node?.kind === "settings" && (settings.title !== saved.title || settings.level !== saved.level)
  const prompt = useUnsavedPrompt(Boolean(dirty))
  const found = node ? findNode(detail, node) : null

  async function move(kind: "s" | "g" | "q", id: string, direction: -1 | 1): Promise<void> {
    const order = moveInOrder(detail, kind, id, direction)

    if (order) {
      await editor.apply((revision) => reorderDraft(detail.versionId, { revision, ...order }))
    }
  }

  const status = `Draft v${detail.version} · revision ${detail.revision} · ${dirty ? "unsaved changes" : "saved"}`

  return (
    <main className="editorwrap">
      <div className="edhead">
        <div className="grow">
          <strong className="break">{test.title}</strong>
          <p className="meta" role="status">{status}</p>
        </div>
        <span className="chip">{problems === null ? "Checking" : problems === 0 ? "Ready to publish" : `${problems} ${problems === 1 ? "problem" : "problems"}`}</span>
      </div>
      <div className="editor" data-sel={node ? 1 : 0}>
        <div className="outline">
          <OutlineTree
            detail={detail}
            selected={node}
            onSelect={onNode}
            onMove={(kind, id, direction) => void move(kind, id, direction)}
            onAdd={() => undefined}
            hrefFor={(text) => `?node=${text}`}
          />
        </div>
        <section className="detail" aria-label="Edit">
          <div className="wrap narrow stack lg">
            {editor.conflict !== null ? <ConflictBanner savedRevision={editor.conflict} onLoadLatest={() => void editor.reload()} /> : null}
            {editor.error ? <p className="notice bad" role="alert"><Icon name="alert" />{editor.error}</p> : null}
            {node?.kind === "settings" ? (
              <>
                <h1 className="title" tabIndex={-1} data-title>Quiz title and level</h1>
                <SettingsForm
                  value={settings}
                  onChange={setSettings}
                  busy={editor.busy}
                  error={settings.title.trim() === "" ? "Enter a title." : undefined}
                  onSave={() => {
                    if (settings.title.trim() !== "") {
                      void editor.apply((revision) => patchDraft(detail.versionId, { revision, title: settings.title.trim(), level: settings.level }))
                    }
                  }}
                />
              </>
            ) : (
              <div className="card empty">
                <p className="h2">Choose something to edit</p>
                <p className="sub">Pick a section, group or question from the outline.</p>
              </div>
            )}
            {found === null && node ? <p className="meta">That item is no longer in this draft.</p> : null}
          </div>
        </section>
      </div>
      <ConfirmDialog
        open={prompt.blocked}
        title="Leave without saving?"
        description="You have unsaved changes. If you leave now they are lost."
        confirmLabel="Leave"
        cancelLabel="Stay"
        danger
        onConfirm={prompt.leave}
        onCancel={prompt.stay}
      />
    </main>
  )
}
```

(Part 2's `ConfirmDialog` and `ConflictBanner` may live under another path or use other prop names: read its "Interfaces" section and adapt the imports and call sites; the behaviour tested here is what must hold. The test finds the dialog by role `alertdialog`, which Radix `AlertDialog` provides. The `onAdd` handler and the section, group and question forms arrive in Tasks 34 and 35.)

Then regenerate the route tree: `pnpm --filter @pp/admin exec vite build` and check `git diff` shows only route-tree changes in `src/route.gen.ts`.

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/admin && npx vitest run src/lib src/components src/pages && pnpm --filter @pp/admin typecheck && pnpm exec frontend-lint packages/admin/src`
Expected: PASS. If the unsaved-prompt tests hang, `renderWithRouter` has no route for the target path: add it to its `PATHS` (Task 27 did for the editor paths).

- [ ] **Step 5: Commit**

```bash
git add packages/admin
git commit -m "feat(admin): the draft editor shell with outline, reorder, conflict banner and an unsaved-changes prompt"
```

---

### Task 32: Create, import and export a quiz; revise, archive and delete from the quiz page

**Files:**
- Create: `packages/admin/src/lib/use-quiz-actions.ts`, `packages/admin/src/components/{QuizActions,QuizActionDialogs}.tsx`, `packages/admin/src/pages/_shell.quizzes.new.tsx`, `packages/admin/src/pages/_shell.quizzes.import.tsx`, `packages/admin/src/pages/_shell.quizzes.$testId.export.tsx`
- Modify: Part 2's quizzes list page `packages/admin/src/pages/_shell.quizzes.index.tsx` (two buttons), `packages/admin/src/test/renderWithRouter.tsx` if a path is missing
- Test: `packages/admin/src/lib/use-quiz-actions.test.tsx`, `packages/admin/src/components/QuizActions.test.tsx`, `packages/admin/src/pages/quiz-create-import.test.tsx`

**Interfaces:**
- Consumes: Task 27 clients, Part 2 `ConfirmDialog`, `showToast` (Phase 1b), the editor route (Task 31).
- Produces:
  - `useQuizActions(quiz: ActionQuiz)` with `ActionQuiz { id; title; archived: boolean; hasDraft: boolean; published: boolean; draftVersion: number | null; draftRevision: number | null; publishedVersion: number | null }` returning `{ pending: PendingAction | null; ask(action), cancel(), confirm(): Promise<void>, busy: boolean }` where actions are `"revise" | "archive" | "unarchive" | "deleteDraft" | "deleteQuiz"`; each confirmed action calls its API function, toasts the prototype's message and then navigates or refreshes (revise goes to the editor, delete quiz and delete draft go to the list or the quiz page).
  - `QuizActions({ quiz, onAsk, onExport })` (the "More" menu items with the prototype's disabled reasons) and `QuizActionDialogs({ pending, busy, onConfirm, onCancel })` (the five confirmations with the prototype's text).
  - Pages: `/quizzes/new` (title, level; "Create draft"; 409 `slug_taken` shown as "A quiz with this title already exists."), `/quizzes/import` (paste or choose a `.json` file up to 256 KB; "Import as draft"; 409 `draft_exists`, 400 document issues shown), `/quizzes/$testId/export` (the document as JSON with "Copy JSON" and "Download").

- [ ] **Step 1: Write the failing tests**

`packages/admin/src/lib/use-quiz-actions.test.tsx`:

```tsx
import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import * as quizApi from "./quiz-api.js"
import { useQuizActions, type ActionQuiz } from "./use-quiz-actions.js"

const navigate = vi.fn()
const toast = vi.fn()

vi.mock("./quiz-api.js", () => ({ reviseQuiz: vi.fn(), setArchived: vi.fn(), deleteDraft: vi.fn(), deleteQuiz: vi.fn() }))
vi.mock("@tanstack/react-router", async (original) => ({ ...(await original<typeof import("@tanstack/react-router")>()), useNavigate: () => navigate, useRouter: () => ({ invalidate: vi.fn() }) }))
vi.mock("./toast.js", () => ({ showToast: (...args: unknown[]) => toast(...args) }))

const quiz: ActionQuiz = { id: "t1", title: "Shapes", archived: false, hasDraft: true, published: true, draftVersion: 2, draftRevision: 3, publishedVersion: 1 }

describe("useQuizActions", () => {
  beforeEach(() => {
    navigate.mockClear()
    toast.mockClear()
    vi.mocked(quizApi.reviseQuiz).mockResolvedValue({ testId: "t1", versionId: "v2", version: 2, revision: 1 })
    vi.mocked(quizApi.deleteDraft).mockResolvedValue({ testId: "t1", deletedVersion: 2, releasedCandidates: 0 })
    vi.mocked(quizApi.deleteQuiz).mockResolvedValue({ testId: "t1", releasedCandidates: 0 })
    vi.mocked(quizApi.setArchived).mockResolvedValue({ testId: "t1", archived: true, archivedAt: "x" })
  })

  it("asks first, does nothing until confirmed, and cancel forgets it", async () => {
    const { result } = renderHook(() => useQuizActions(quiz))

    act(() => result.current.ask("deleteQuiz"))
    expect(result.current.pending).toBe("deleteQuiz")
    expect(quizApi.deleteQuiz).not.toHaveBeenCalled()
    act(() => result.current.cancel())
    expect(result.current.pending).toBeNull()
  })

  it("revise creates the draft and opens the editor", async () => {
    const { result } = renderHook(() => useQuizActions({ ...quiz, hasDraft: false }))

    act(() => result.current.ask("revise"))
    await act(() => result.current.confirm())

    expect(quizApi.reviseQuiz).toHaveBeenCalledWith("t1")
    expect(toast).toHaveBeenCalledWith("Draft v2 created from v1. Worked solutions were copied.")
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ to: "/quizzes/$testId/edit", params: { testId: "t1" } }))
  })

  it("delete draft sends the revision it knows; delete quiz and archive use the prototype's messages", async () => {
    const { result } = renderHook(() => useQuizActions(quiz))

    act(() => result.current.ask("deleteDraft"))
    await act(() => result.current.confirm())
    expect(quizApi.deleteDraft).toHaveBeenCalledWith("t1", 3)
    expect(toast).toHaveBeenLastCalledWith("Draft deleted.", "trash")

    act(() => result.current.ask("deleteQuiz"))
    await act(() => result.current.confirm())
    expect(toast).toHaveBeenLastCalledWith("Quiz deleted.", "trash")
    expect(navigate).toHaveBeenLastCalledWith(expect.objectContaining({ to: "/quizzes" }))

    act(() => result.current.ask("archive"))
    await act(() => result.current.confirm())
    expect(quizApi.setArchived).toHaveBeenLastCalledWith("t1", true)
    expect(toast).toHaveBeenLastCalledWith("Archived.", "archive")
  })

  it("a refusal from the server is shown, not swallowed, and the dialog closes", async () => {
    vi.mocked(quizApi.deleteQuiz).mockRejectedValue(Object.assign(new Error("x"), {}))
    const { result } = renderHook(() => useQuizActions(quiz))

    act(() => result.current.ask("deleteQuiz"))
    await act(() => result.current.confirm())

    expect(toast).toHaveBeenLastCalledWith("Something went wrong. Try again.", "alert")
    expect(result.current.pending).toBeNull()
  })
})
```

`packages/admin/src/components/QuizActions.test.tsx`:

```tsx
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { QuizActionDialogs } from "./QuizActionDialogs.js"
import { QuizActions } from "./QuizActions.js"

afterEach(cleanup)

const base = { id: "t1", title: "Shapes", archived: false, hasDraft: true, published: true, draftVersion: 2, draftRevision: 3, publishedVersion: 1 }

describe("QuizActions", () => {
  it("explains why an action is unavailable", () => {
    render(<QuizActions quiz={{ ...base, hasDraft: false }} onAsk={vi.fn()} onExport={vi.fn()} />)

    expect(screen.getByRole("button", { name: /Delete draft/ })).toBeDisabled()
    expect(screen.getByText("There is no draft.")).toBeInTheDocument()
    expect(screen.getByText("Published quizzes keep results. Archive it instead.")).toBeInTheDocument()
  })

  it("a lone draft cannot be deleted on its own, and a never-published quiz can be deleted", () => {
    render(<QuizActions quiz={{ ...base, published: false, publishedVersion: null }} onAsk={vi.fn()} onExport={vi.fn()} />)

    expect(screen.getByText("This draft is the only version. Delete the quiz instead.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Delete quiz/ })).toBeEnabled()
  })

  it("asks for the action and offers unarchive for an archived quiz", async () => {
    const onAsk = vi.fn()

    render(<QuizActions quiz={{ ...base, archived: true }} onAsk={onAsk} onExport={vi.fn()} />)
    await userEvent.click(screen.getByRole("button", { name: /Unarchive/ }))
    expect(onAsk).toHaveBeenCalledWith("unarchive")
  })
})

describe("QuizActionDialogs", () => {
  it("says what archiving does, in the prototype's words", () => {
    render(<QuizActionDialogs quiz={base} pending="archive" busy={false} onConfirm={vi.fn()} onCancel={vi.fn()} />)

    expect(screen.getByRole("alertdialog")).toHaveTextContent("Archive “Shapes”?")
    expect(screen.getByText("Learners no longer see it and cannot start it. Past results stay. Attempts in progress can finish.")).toBeInTheDocument()
  })

  it("says the draft's changes are lost and which version stays live", () => {
    render(<QuizActionDialogs quiz={base} pending="deleteDraft" busy={false} onConfirm={vi.fn()} onCancel={vi.fn()} />)

    expect(screen.getByText("Delete draft v2?")).toBeInTheDocument()
    expect(screen.getByText("All changes in this draft are lost. Version 1 stays live.")).toBeInTheDocument()
  })

  it("renders nothing while nothing is pending", () => {
    render(<QuizActionDialogs quiz={base} pending={null} busy={false} onConfirm={vi.fn()} onCancel={vi.fn()} />)

    expect(screen.queryByRole("alertdialog")).toBeNull()
  })
})
```

`packages/admin/src/pages/quiz-create-import.test.tsx`:

```tsx
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "../lib/api-client.js"
import * as quizApi from "../lib/quiz-api.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { ExportScreen } from "./_shell.quizzes.$testId.export.js"
import { ImportScreen } from "./_shell.quizzes.import.js"
import { NewQuizScreen } from "./_shell.quizzes.new.js"

vi.mock("../lib/quiz-api.js", () => ({ createQuiz: vi.fn(), importQuiz: vi.fn(), exportQuiz: vi.fn() }))

afterEach(cleanup)
const problem = (p: object) => Object.assign(Object.create(ApiError.prototype) as ApiError, { problem: p })

describe("new quiz", () => {
  it("needs a title, then creates the draft and opens the editor", async () => {
    const onCreated = vi.fn()

    vi.mocked(quizApi.createQuiz).mockResolvedValue({ testId: "t1", versionId: "v1", version: 1, revision: 1, slug: "q" })
    renderWithRouter(<NewQuizScreen onCreated={onCreated} />)

    await userEvent.click(screen.getByRole("button", { name: "Create draft" }))
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a title.")
    expect(quizApi.createQuiz).not.toHaveBeenCalled()

    await userEvent.type(screen.getByLabelText("Title"), "Practice Test 4")
    await userEvent.selectOptions(screen.getByLabelText("Level"), "primary-step-2")
    await userEvent.click(screen.getByRole("button", { name: "Create draft" }))

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("t1"))
    expect(quizApi.createQuiz).toHaveBeenCalledWith({ title: "Practice Test 4", level: "primary-step-2" })
  })

  it("a taken title is said in the prototype's words", async () => {
    vi.mocked(quizApi.createQuiz).mockRejectedValue(problem({ type: "slug_taken", title: "x", status: 409 }))
    renderWithRouter(<NewQuizScreen onCreated={vi.fn()} />)

    await userEvent.type(screen.getByLabelText("Title"), "Practice Test 3")
    await userEvent.click(screen.getByRole("button", { name: "Create draft" }))

    expect(await screen.findByText("A quiz with this title already exists.")).toBeInTheDocument()
  })
})

describe("import", () => {
  const doc = { title: "Weather", slug: "weather", durationSeconds: 60, sections: [{ title: "V", type: "vocabulary", durationSeconds: 60, navigation: "free", allowAnswerChange: true, playback: null, instructions: [], groups: [{ questions: [{ questionKey: "q1", prompt: "Cold?", type: "single_choice", points: 1, choices: [{ label: "a", isCorrect: true }, { label: "b", isCorrect: false }] }] }] }] }

  it("refuses text that is not JSON, and a document with no title, slug or sections, before sending", async () => {
    renderWithRouter(<ImportScreen onImported={vi.fn()} />)

    await userEvent.type(screen.getByLabelText("Quiz document"), "not json")
    await userEvent.click(screen.getByRole("button", { name: "Import as draft" }))
    expect(screen.getByRole("alert")).toHaveTextContent("This is not valid JSON.")

    await userEvent.clear(screen.getByLabelText("Quiz document"))
    await userEvent.type(screen.getByLabelText("Quiz document"), "{{}")
    await userEvent.click(screen.getByRole("button", { name: "Import as draft" }))
    expect(screen.getByRole("alert")).toHaveTextContent("The document needs a title, a slug and at least one section.")
    expect(quizApi.importQuiz).not.toHaveBeenCalled()
  })

  it("imports a valid document as a draft; the server's refusal is shown", async () => {
    const onImported = vi.fn()

    vi.mocked(quizApi.importQuiz).mockResolvedValueOnce({ testId: "t9", versionId: "v9", version: 1, revision: 1 })
    renderWithRouter(<ImportScreen onImported={onImported} initialText={JSON.stringify(doc)} />)
    await userEvent.click(screen.getByRole("button", { name: "Import as draft" }))
    await waitFor(() => expect(onImported).toHaveBeenCalledWith("t9"))

    vi.mocked(quizApi.importQuiz).mockRejectedValueOnce(problem({ type: "draft_exists", title: "This quiz already has a draft. Edit or delete it first.", status: 409 }))
    await userEvent.click(screen.getByRole("button", { name: "Import as draft" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("This quiz already has a draft. Edit or delete it first.")
  })

  it("refuses a file over 256 KB", async () => {
    renderWithRouter(<ImportScreen onImported={vi.fn()} />)

    const big = new File(["x"], "big.json", { type: "application/json" })

    Object.defineProperty(big, "size", { value: 262_145 })
    await userEvent.upload(screen.getByLabelText("Choose a JSON file"), big)
    expect(await screen.findByRole("alert")).toHaveTextContent("The file is larger than 256 KB.")
  })
})

describe("export", () => {
  it("shows the document and what is not in it", async () => {
    vi.mocked(quizApi.exportQuiz).mockResolvedValue({ title: "Shapes", slug: "shapes", durationSeconds: 60, sections: [] } as never)
    render(<ExportScreen testId="t1" version={undefined} />)

    expect(await screen.findByText(/"title": "Shapes"/)).toBeInTheDocument()
    expect(screen.getByText("Worked solutions of generated math questions are not included.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Copy JSON" })).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/admin && npx vitest run src/lib/use-quiz-actions.test.tsx src/components/QuizActions.test.tsx src/pages/quiz-create-import.test.tsx`
Expected: FAIL (missing modules).

- [ ] **Step 3: Implement.**

`lib/use-quiz-actions.ts`:

```ts
import { useNavigate, useRouter } from "@tanstack/react-router"
import { useState } from "react"
import { describeProblem } from "./problem.js"
import { deleteDraft, deleteQuiz, reviseQuiz, setArchived } from "./quiz-api.js"
import { showToast } from "./toast.js"

export interface ActionQuiz {
  id: string
  title: string
  archived: boolean
  hasDraft: boolean
  published: boolean
  draftVersion: number | null
  draftRevision: number | null
  publishedVersion: number | null
}
export type PendingAction = "revise" | "archive" | "unarchive" | "deleteDraft" | "deleteQuiz"

export function useQuizActions(quiz: ActionQuiz) {
  const navigate = useNavigate()
  const router = useRouter()
  const [pending, setPending] = useState<PendingAction | null>(null)
  const [busy, setBusy] = useState(false)

  async function run(action: PendingAction): Promise<void> {
    const to = { to: "/quizzes/$testId" as const, params: { testId: quiz.id } }

    if (action === "revise") {
      const made = await reviseQuiz(quiz.id)

      showToast(`Draft v${made.version} created from v${quiz.publishedVersion ?? made.version - 1}. Worked solutions were copied.`)
      await navigate({ to: "/quizzes/$testId/edit", params: { testId: quiz.id }, search: {} })
    } else if (action === "archive" || action === "unarchive") {
      await setArchived(quiz.id, action === "archive")
      showToast(action === "archive" ? "Archived." : "Back in the library.", action === "archive" ? "archive" : "check")
      await router.invalidate()
    } else if (action === "deleteDraft") {
      await deleteDraft(quiz.id, quiz.draftRevision ?? 1)
      showToast("Draft deleted.", "trash")
      await navigate(to)
    } else {
      await deleteQuiz(quiz.id)
      showToast("Quiz deleted.", "trash")
      await navigate({ to: "/quizzes" })
    }
  }

  async function confirm(): Promise<void> {
    if (pending === null) {
      return
    }

    const action = pending

    setBusy(true)

    try {
      await run(action)
    } catch (error) {
      showToast(describeProblem(error), "alert")
    } finally {
      setBusy(false)
      setPending(null)
    }
  }

  return { pending, busy, ask: setPending, cancel: () => setPending(null), confirm }
}
```

`components/QuizActions.tsx`:

```tsx
import type { ActionQuiz, PendingAction } from "../lib/use-quiz-actions.js"
import { Icon, type IconName } from "./Icon.js"

export interface QuizActionsProps {
  readonly quiz: ActionQuiz
  readonly onAsk: (action: PendingAction) => void
  readonly onExport: () => void
}

/** The More menu of a quiz. A disabled item says why, as in the prototype. */
export function QuizActions({ quiz, onAsk, onExport }: QuizActionsProps) {
  const item = (icon: IconName, label: string, onClick: () => void, why = "", danger = false) => (
    <button className={danger ? "bad" : ""} type="button" disabled={why !== ""} onClick={onClick}>
      <Icon name={icon} />
      <span>{label}{why ? <small>{why}</small> : null}</span>
    </button>
  )

  return (
    <div className="menu">
      {item("download", "Export as JSON", onExport)}
      {quiz.archived ? item("archive", "Unarchive", () => onAsk("unarchive")) : item("archive", "Archive", () => onAsk("archive"))}
      {item("trash", "Delete draft", () => onAsk("deleteDraft"), !quiz.hasDraft ? "There is no draft." : !quiz.published ? "This draft is the only version. Delete the quiz instead." : "")}
      {item("trash", "Delete quiz", () => onAsk("deleteQuiz"), quiz.published ? "Published quizzes keep results. Archive it instead." : "", true)}
    </div>
  )
}
```

`components/QuizActionDialogs.tsx`:

```tsx
import type { ActionQuiz, PendingAction } from "../lib/use-quiz-actions.js"
import { ConfirmDialog } from "./ConfirmDialog.js"

const COPY = (quiz: ActionQuiz): Record<PendingAction, { title: string; text: string; ok: string; danger: boolean }> => ({
  revise: { title: `Revise “${quiz.title}”?`, text: "A new draft is made from the published version, with its worked solutions. Learners keep seeing the published version until you publish.", ok: "Revise", danger: false },
  archive: { title: `Archive “${quiz.title}”?`, text: "Learners no longer see it and cannot start it. Past results stay. Attempts in progress can finish.", ok: "Archive", danger: true },
  unarchive: { title: `Unarchive “${quiz.title}”?`, text: "It goes back in the library.", ok: "Unarchive", danger: false },
  deleteDraft: { title: `Delete draft v${quiz.draftVersion ?? ""}?`, text: `All changes in this draft are lost. Version ${quiz.publishedVersion ?? ""} stays live.`, ok: "Delete draft", danger: true },
  deleteQuiz: { title: `Delete “${quiz.title}”?`, text: "It has never been published. This cannot be undone.", ok: "Delete quiz", danger: true },
})

export interface QuizActionDialogsProps {
  readonly quiz: ActionQuiz
  readonly pending: PendingAction | null
  readonly busy: boolean
  readonly onConfirm: () => void
  readonly onCancel: () => void
}

export function QuizActionDialogs({ quiz, pending, busy, onConfirm, onCancel }: QuizActionDialogsProps) {
  const copy = pending ? COPY(quiz)[pending] : null

  return (
    <ConfirmDialog
      open={copy !== null}
      title={copy?.title ?? ""}
      description={copy?.text ?? ""}
      confirmLabel={copy?.ok ?? ""}
      cancelLabel="Cancel"
      danger={copy?.danger ?? false}
      busy={busy}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  )
}
```

`pages/_shell.quizzes.new.tsx`:

```tsx
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import type { QuizLevel } from "@pp/common"
import { useState } from "react"
import { createQuiz } from "../lib/quiz-api.js"
import { problemOf } from "../lib/problem.js"
import { showToast } from "../lib/toast.js"

export const Route = createFileRoute("/_shell/quizzes/new")({ component: NewQuizRoute })

function NewQuizRoute() {
  const navigate = useNavigate()

  return (
    <NewQuizScreen
      onCreated={(testId) => {
        showToast("Draft created. Add a section to begin.")
        void navigate({ to: "/quizzes/$testId/edit", params: { testId }, search: {} })
      }}
    />
  )
}

export function NewQuizScreen({ onCreated }: { readonly onCreated: (testId: string) => void }) {
  const [title, setTitle] = useState("")
  const [level, setLevel] = useState<QuizLevel>("primary-step-1")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  async function submit(): Promise<void> {
    if (title.trim() === "") {
      setError("Enter a title.")

      return
    }

    setBusy(true)
    setError("")

    try {
      onCreated((await createQuiz({ title: title.trim(), level })).testId)
    } catch (caught) {
      setError(problemOf(caught)?.type === "slug_taken" ? "A quiz with this title already exists." : "The quiz could not be created. Try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="wrap narrow stack lg">
      <div className="pagehead"><div className="grow"><h1 className="title" tabIndex={-1} data-title>New quiz</h1></div></div>
      <form className="card stack" noValidate onSubmit={(event) => { event.preventDefault(); void submit() }}>
        <div className="field">
          <label htmlFor="nq-title">Title</label>
          <input className="input" id="nq-title" placeholder="Practice Test 4" value={title} aria-invalid={error ? true : undefined} aria-describedby="nq-err" onChange={(event) => setTitle(event.target.value)} />
          <p className="err" id="nq-err" role="alert">{error}</p>
        </div>
        <div className="field">
          <label htmlFor="nq-level">Level</label>
          <select className="input" id="nq-level" value={level} onChange={(event) => setLevel(event.target.value as QuizLevel)}>
            <option value="primary-step-1">Step 1</option>
            <option value="primary-step-2">Step 2</option>
          </select>
        </div>
        <div className="actions"><button className="btn" type="submit" disabled={busy}>Create draft</button></div>
      </form>
    </div>
  )
}
```

`pages/_shell.quizzes.import.tsx`:

```tsx
import type { TestDocument } from "@pp/common"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { Icon } from "../components/Icon.js"
import { describeProblem } from "../lib/problem.js"
import { importQuiz } from "../lib/quiz-api.js"
import { showToast } from "../lib/toast.js"

const MAX_BYTES = 262_144

export const Route = createFileRoute("/_shell/quizzes/import")({ component: ImportRoute })

function ImportRoute() {
  const navigate = useNavigate()

  return <ImportScreen onImported={(testId) => { showToast("Imported as a draft."); void navigate({ to: "/quizzes/$testId", params: { testId } }) }} />
}

export function ImportScreen({ onImported, initialText = "" }: { readonly onImported: (testId: string) => void; readonly initialText?: string }) {
  const [text, setText] = useState(initialText)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  async function submit(): Promise<void> {
    let parsed: unknown

    try {
      parsed = JSON.parse(text)
    } catch (caught) {
      setError(`This is not valid JSON. ${(caught as Error).message}`)

      return
    }

    const doc = parsed as Partial<TestDocument> | null

    if (!doc?.title || !doc.slug || !Array.isArray(doc.sections) || doc.sections.length === 0) {
      setError("The document needs a title, a slug and at least one section.")

      return
    }

    setBusy(true)
    setError("")

    try {
      onImported((await importQuiz(doc as TestDocument)).testId)
    } catch (caught) {
      setError(describeProblem(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="wrap narrow stack lg">
      <div className="pagehead"><div className="grow"><h1 className="title" tabIndex={-1} data-title>Import a quiz</h1><p className="sub">Paste a quiz document or choose a .json file. It arrives as a draft.</p></div></div>
      <form className="card stack" noValidate onSubmit={(event) => { event.preventDefault(); void submit() }}>
        <div className="row wrapf">
          <label className="btn sec filebtn">
            <Icon name="upload" size="sm" />Choose file
            <input type="file" accept=".json,application/json" aria-label="Choose a JSON file" onChange={(event) => {
              const file = event.target.files?.[0]

              if (!file) {
                return
              }

              if (file.size > MAX_BYTES) {
                setError("The file is larger than 256 KB.")

                return
              }

              void file.text().then((content) => { setText(content); setError("") })
            }} />
          </label>
        </div>
        <div className="field">
          <label htmlFor="import-json">Quiz document</label>
          <textarea className="input mono" id="import-json" rows={10} spellCheck={false} value={text} aria-describedby="import-err" onChange={(event) => setText(event.target.value)} />
          <div id="import-err" role="alert">{error ? <p className="notice bad"><Icon name="alert" /><span>{error}</span></p> : null}</div>
        </div>
        <div className="actions"><button className="btn" type="submit" disabled={busy}>Import as draft</button></div>
      </form>
    </div>
  )
}
```

`pages/_shell.quizzes.$testId.export.tsx`:

```tsx
import type { TestDocument } from "@pp/common"
import { createFileRoute } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { Icon } from "../components/Icon.js"
import { exportQuiz } from "../lib/quiz-api.js"
import { showToast } from "../lib/toast.js"

export const Route = createFileRoute("/_shell/quizzes/$testId/export")({
  validateSearch: (search: Record<string, unknown>): { version?: number } => (Number.isInteger(Number(search.version)) && Number(search.version) > 0 ? { version: Number(search.version) } : {}),
  component: ExportRoute,
})

function ExportRoute() {
  const { testId } = Route.useParams()
  const { version } = Route.useSearch()

  return <ExportScreen testId={testId} version={version} />
}

export function ExportScreen({ testId, version }: { readonly testId: string; readonly version: number | undefined }) {
  const [doc, setDoc] = useState<TestDocument | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    exportQuiz(testId, version).then(setDoc, () => setFailed(true))
  }, [testId, version])

  if (failed) {
    return <p className="notice bad" role="alert">The quiz could not be exported.</p>
  }

  const json = doc ? JSON.stringify(doc, null, 2) : ""

  return (
    <div className="wrap stack lg">
      <h1 className="title" tabIndex={-1} data-title>Export</h1>
      <pre className="code" tabIndex={0}>{json}</pre>
      <p className="hint">Worked solutions of generated math questions are not included.</p>
      <div className="actions">
        <button className="btn" type="button" onClick={() => void navigator.clipboard.writeText(json).then(() => showToast("Copied"))}><Icon name="copy" size="sm" />Copy JSON</button>
        <a className="btn sec" href={`data:application/json;charset=utf-8,${encodeURIComponent(json)}`} download={`${doc?.slug ?? "quiz"}.json`}><Icon name="download" size="sm" />Download</a>
      </div>
    </div>
  )
}
```

Edit Part 2's `pages/_shell.quizzes.index.tsx`: in its page header actions add `<Link className="btn" to="/quizzes/new"><Icon name="plus" size="sm" />New quiz</Link>` and `<Link className="btn sec" to="/quizzes/import"><Icon name="upload" size="sm" />Import</Link>` (read the file; its header already renders an actions area as in the prototype's `head(...)`). Add `toast.ts` if Phase 1b's `lib/toast.ts` exports under another name (`showToast(message, icon?)` is the documented one). Then `pnpm --filter @pp/admin exec vite build` to regenerate `route.gen.ts`.

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/admin && npx vitest run src/lib src/components src/pages && pnpm --filter @pp/admin typecheck && pnpm exec frontend-lint packages/admin/src`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/admin
git commit -m "feat(admin): create, import and export a quiz; revise, archive and delete with confirmations"
```

---

### Task 33: Quiz page: versions, the problems notice, publish with a violations panel, Check draft

**Files:**
- Create: `packages/admin/src/components/{ViolationList,PublishPanel,VersionsList}.tsx`, `packages/admin/src/pages/_shell.quizzes.$testId.check.tsx`
- Modify (overwrite after reading): `packages/admin/src/pages/_shell.quizzes.$testId.tsx`
- Test: `packages/admin/src/components/publish.test.tsx`, `packages/admin/src/pages/quiz-detail.test.tsx`

**Interfaces:**
- Consumes: Part 2 `getAdminTest(testId): Promise<AdminTestDetail>`, `formatDay`, `plural` (`lib/format.ts`); Tasks 27, 31, 32.
- Produces:
  - `ViolationList({ violations, hrefFor })` (each row a link to the node in the editor: `hrefFor(violation)` returns a `?node=` URL or `null`), `PublishPanel({ test, violations, state, onPublish, onCancel })` with `state: "checking" | "ready" | "blocked" | "conflict"`, `VersionsList({ versions })`.
  - Quiz page `/quizzes/$testId`: header (title, "level · N questions · M minutes", chips Published vN / Draft vM / Archived), buttons (Edit draft + Publish… when there is a draft; Revise when not; More), a notice "The draft has N problems. Fix them before publishing." linking to Check draft, tabs Content and Versions (`?tab=versions`), the section list.
  - `/quizzes/$testId/check`: "Check draft" with the violation list or "Ready to publish".
  - Publish: `validateDraft` first; blocked while violations exist (button disabled); otherwise the summary and "Publish v{n}"; `publishQuiz(testId, revision)`; 409 `draft_changed` shows the conflict wording and a reload button; 422 shows the server's violations.

- [ ] **Step 1: Write the failing tests**

`packages/admin/src/components/publish.test.tsx`:

```tsx
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PublishPanel } from "./PublishPanel.js"
import { VersionsList } from "./VersionsList.js"
import { ViolationList } from "./ViolationList.js"

afterEach(cleanup)

const test = { title: "Shapes", draftVersion: 3, draftRevision: 7, questionCount: 4, durationSeconds: 600 }
const violations = [{ rule: "figure_mismatch", detail: "Question 1: The marked answer does not match the figure. It should be 40 cm².", questionId: "q1" }, { rule: "no_sections", detail: "The quiz has no sections" }]

describe("ViolationList", () => {
  it("links a violation to the thing it names, and leaves the rest as text", () => {
    render(<ViolationList violations={violations} hrefFor={(v) => (v.questionId ? `?node=q:${v.questionId}` : null)} />)

    expect(screen.getByRole("link", { name: /It should be 40 cm²/ })).toHaveAttribute("href", "?node=q:q1")
    expect(screen.getByText("The quiz has no sections").closest("a")).toBeNull()
  })
})

describe("PublishPanel", () => {
  it("blocked: lists the problems and cannot publish", () => {
    render(<PublishPanel test={test} violations={violations} state="blocked" onPublish={vi.fn()} onCancel={vi.fn()} hrefFor={() => null} />)

    expect(screen.getByText("Fix 2 problems before publishing.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled()
  })

  it("ready: says which revision was checked and publishes that version", async () => {
    const onPublish = vi.fn()

    render(<PublishPanel test={test} violations={[]} state="ready" onPublish={onPublish} onCancel={vi.fn()} hrefFor={() => null} />)

    expect(screen.getByText("No problems found in revision 7.")).toBeInTheDocument()
    expect(screen.getByText("A published version cannot be changed. Attempts already started keep the old version.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Publish v3" }))
    expect(onPublish).toHaveBeenCalled()
  })

  it("conflict: says the draft changed and offers to reload", () => {
    render(<PublishPanel test={test} violations={[]} state="conflict" onPublish={vi.fn()} onCancel={vi.fn()} hrefFor={() => null} />)

    expect(screen.getByRole("alert")).toHaveTextContent("This draft changed")
    expect(screen.queryByRole("button", { name: /^Publish v/ })).toBeNull()
  })

  it("checking: nothing can be published yet", () => {
    render(<PublishPanel test={test} violations={[]} state="checking" onPublish={vi.fn()} onCancel={vi.fn()} hrefFor={() => null} />)

    expect(screen.getByText("Checking the draft…")).toBeInTheDocument()
  })
})

describe("VersionsList", () => {
  it("newest first, with the draft, the live version and replaced ones", () => {
    render(<VersionsList versions={[{ versionId: "v3", version: 3, publishedAt: null, revision: 7, attemptCount: 0 }, { versionId: "v2", version: 2, publishedAt: "2026-11-12T00:00:00Z", revision: 1, attemptCount: 5 }, { versionId: "v1", version: 1, publishedAt: "2026-10-01T00:00:00Z", revision: 1, attemptCount: 2 }]} currentVersionId="v2" />)

    expect(screen.getByText("Draft · revision 7")).toBeInTheDocument()
    expect(screen.getByText("5 attempts · cannot be changed")).toBeInTheDocument()
    expect(screen.getByText("Live")).toBeInTheDocument()
    expect(screen.getByText("Replaced")).toBeInTheDocument()
  })
})
```

`packages/admin/src/pages/quiz-detail.test.tsx`:

```tsx
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "../lib/api-client.js"
import * as quizApi from "../lib/quiz-api.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { QuizDetailScreen } from "./_shell.quizzes.$testId.js"
import { CheckScreen } from "./_shell.quizzes.$testId.check.js"

vi.mock("../lib/quiz-api.js", () => ({ validateDraft: vi.fn(), publishQuiz: vi.fn(), reviseQuiz: vi.fn(), setArchived: vi.fn(), deleteDraft: vi.fn(), deleteQuiz: vi.fn() }))

afterEach(cleanup)

const detail = (over: object = {}) => ({
  id: "t1", title: "Shapes and Angles", status: "draft", currentVersionId: "v1", updatedAt: "2026-12-01T10:00:00Z", slug: "shapes", level: "primary-step-2", archived: false,
  publishedVersion: 1, draftVersionId: "v2", draftVersion: 2, draftRevision: 7, questionCount: 4, durationSeconds: 600,
  versionId: "v2", description: null, revision: 7, sections: [{ id: "s1", title: "Geometry", questionCount: 4 }],
  versions: [{ versionId: "v2", version: 2, publishedAt: null, revision: 7, attemptCount: 0 }, { versionId: "v1", version: 1, publishedAt: "2026-11-30T00:00:00Z", revision: 1, attemptCount: 3 }],
  ...over,
}) as never

describe("the quiz page", () => {
  it("shows the facts and a way to edit and publish the draft", async () => {
    vi.mocked(quizApi.validateDraft).mockResolvedValue({ versionId: "v2", revision: 7, valid: true, violations: [] })
    renderWithRouter(<QuizDetailScreen quiz={detail()} tab="content" />, "/quizzes")

    expect(screen.getByRole("heading", { name: "Shapes and Angles" })).toBeInTheDocument()
    expect(screen.getByText(/4 questions · 10 minutes/)).toBeInTheDocument()
    expect(screen.getByText("Published v1")).toBeInTheDocument()
    expect(screen.getByText("Draft v2")).toBeInTheDocument()
    expect(screen.getByText("Showing draft v2. Learners still see v1.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Edit draft/ })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Publish/ })).toBeInTheDocument()
  })

  it("a draft with problems says how many and links to the check; with none it says nothing", async () => {
    vi.mocked(quizApi.validateDraft).mockResolvedValue({ versionId: "v2", revision: 7, valid: false, violations: [{ rule: "no_sections", detail: "x" }, { rule: "empty_group", detail: "y" }] })
    renderWithRouter(<QuizDetailScreen quiz={detail()} tab="content" />, "/quizzes")

    expect(await screen.findByText("The draft has 2 problems. Fix them before publishing.")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Show" })).toBeInTheDocument()
  })

  it("a published quiz with no draft offers Revise instead", () => {
    renderWithRouter(<QuizDetailScreen quiz={detail({ draftVersionId: null, draftVersion: null, draftRevision: null, status: "published" })} tab="content" />, "/quizzes")

    expect(screen.getByRole("button", { name: /Revise/ })).toBeInTheDocument()
    expect(screen.queryByRole("link", { name: /Edit draft/ })).toBeNull()
  })

  it("publish: checks first, then publishes the checked revision, and says so", async () => {
    vi.mocked(quizApi.validateDraft).mockResolvedValue({ versionId: "v2", revision: 7, valid: true, violations: [] })
    vi.mocked(quizApi.publishQuiz).mockResolvedValue({ testId: "t1", versionId: "v2", version: 2, publishedAt: "x" })
    renderWithRouter(<QuizDetailScreen quiz={detail()} tab="content" />, "/quizzes")

    await userEvent.click(screen.getByRole("button", { name: /Publish/ }))
    await userEvent.click(await screen.findByRole("button", { name: "Publish v2" }))

    await waitFor(() => expect(quizApi.publishQuiz).toHaveBeenCalledWith("t1", 7))
  })

  it("publish: a draft that changed meanwhile is a conflict, not a publish", async () => {
    vi.mocked(quizApi.validateDraft).mockResolvedValue({ versionId: "v2", revision: 7, valid: true, violations: [] })
    vi.mocked(quizApi.publishQuiz).mockRejectedValue(Object.assign(Object.create(ApiError.prototype) as ApiError, { problem: { type: "draft_changed", title: "x", status: 409, revision: 8 } }))
    renderWithRouter(<QuizDetailScreen quiz={detail()} tab="content" />, "/quizzes")

    await userEvent.click(screen.getByRole("button", { name: /Publish/ }))
    await userEvent.click(await screen.findByRole("button", { name: "Publish v2" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("This draft changed")
  })

  it("the versions tab lists them", () => {
    renderWithRouter(<QuizDetailScreen quiz={detail()} tab="versions" />, "/quizzes")

    expect(screen.getByText("Draft · revision 7")).toBeInTheDocument()
    expect(screen.getByText("3 attempts · cannot be changed")).toBeInTheDocument()
  })
})

describe("Check draft", () => {
  it("lists the violations", async () => {
    vi.mocked(quizApi.validateDraft).mockResolvedValue({ versionId: "v2", revision: 7, valid: false, violations: [{ rule: "figure_mismatch", detail: "Question 1: It should be 40 cm².", questionId: "q1" }] })
    renderWithRouter(<CheckScreen testId="t1" title="Shapes" versionId="v2" draftVersion={2} />, "/quizzes")

    expect(await screen.findByRole("link", { name: /It should be 40 cm²/ })).toBeInTheDocument()
  })

  it("says it is ready when nothing is wrong", async () => {
    vi.mocked(quizApi.validateDraft).mockResolvedValue({ versionId: "v2", revision: 7, valid: true, violations: [] })
    renderWithRouter(<CheckScreen testId="t1" title="Shapes" versionId="v2" draftVersion={2} />, "/quizzes")

    expect(await screen.findByText("Ready to publish")).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/admin && npx vitest run src/components/publish.test.tsx src/pages/quiz-detail.test.tsx`
Expected: FAIL (missing modules).

- [ ] **Step 3: Implement.**

`components/ViolationList.tsx`:

```tsx
import type { DraftViolation } from "@pp/common"
import { Icon } from "./Icon.js"

export interface ViolationListProps {
  readonly violations: readonly DraftViolation[]
  readonly hrefFor: (violation: DraftViolation) => string | null
}

export function ViolationList({ violations, hrefFor }: ViolationListProps) {
  return (
    <div className="list">
      {violations.map((v, index) => {
        const href = hrefFor(v)

        return href ? (
          <a className="item noicon" key={index} href={href}><span className="name">{v.detail}</span><Icon name="chev" /></a>
        ) : (
          <div className="item noicon" key={index}><span className="name">{v.detail}</span></div>
        )
      })}
    </div>
  )
}
```

`components/PublishPanel.tsx`:

```tsx
import type { DraftViolation } from "@pp/common"
import { Icon } from "./Icon.js"
import { ViolationList } from "./ViolationList.js"

export interface PublishPanelProps {
  readonly test: { title: string; draftVersion: number | null; draftRevision: number | null; questionCount?: number; durationSeconds?: number }
  readonly violations: readonly DraftViolation[]
  readonly state: "checking" | "ready" | "blocked" | "conflict"
  readonly onPublish: () => void
  readonly onCancel: () => void
  readonly hrefFor: (violation: DraftViolation) => string | null
}

export function PublishPanel({ test, violations, state, onPublish, onCancel, hrefFor }: PublishPanelProps) {
  if (state === "checking") {
    return <p className="meta" role="status">Checking the draft…</p>
  }

  if (state === "conflict") {
    return (
      <div className="notice bad" role="alert">
        <Icon name="alert" />
        <span><strong>This draft changed while you were checking it.</strong><br />Reload the page to see revision {test.draftRevision === null ? "" : test.draftRevision + 1} or later, then publish again.</span>
      </div>
    )
  }

  if (state === "blocked") {
    return (
      <>
        <p className="notice bad"><Icon name="alert" /><span>Fix {violations.length} {violations.length === 1 ? "problem" : "problems"} before publishing.</span></p>
        <ViolationList violations={violations} hrefFor={hrefFor} />
        <div className="actions"><button className="btn" type="button" disabled>Publish</button></div>
      </>
    )
  }

  return (
    <>
      <p className="notice good"><Icon name="check" /><span>No problems found in revision {test.draftRevision}.</span></p>
      <dl className="kv">
        <dt>Questions</dt><dd>{test.questionCount ?? 0}</dd>
        <dt>Duration</dt><dd>{Math.round((test.durationSeconds ?? 0) / 60)} minutes</dd>
      </dl>
      <p>A published version cannot be changed. Attempts already started keep the old version.</p>
      <div className="actions">
        <button className="btn sec" type="button" onClick={onCancel}>Cancel</button>
        <button className="btn" type="button" onClick={onPublish}>Publish v{test.draftVersion}</button>
      </div>
    </>
  )
}
```

`components/VersionsList.tsx`:

```tsx
import type { AdminVersionRow } from "@pp/common"

export function VersionsList({ versions, currentVersionId }: { readonly versions: readonly AdminVersionRow[]; readonly currentVersionId: string | null }) {
  return (
    <div className="list">
      {versions.map((v) => {
        const draft = v.publishedAt === null

        return (
          <div className="item noicon" key={v.versionId}>
            <span>
              <strong>Version {v.version}</strong><br />
              <span className="meta">{draft ? `Draft · revision ${v.revision}` : `${v.attemptCount} ${v.attemptCount === 1 ? "attempt" : "attempts"} · cannot be changed`}</span>
            </span>
            <span className={`chip ${draft ? "clay" : v.versionId === currentVersionId ? "good" : ""}`}>{draft ? "Draft" : v.versionId === currentVersionId ? "Live" : "Replaced"}</span>
          </div>
        )
      })}
    </div>
  )
}
```

`pages/_shell.quizzes.$testId.check.tsx`:

```tsx
import type { DraftViolation } from "@pp/common"
import { createFileRoute, redirect } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { Icon } from "../components/Icon.js"
import { ViolationList } from "../components/ViolationList.js"
import { getAdminTest } from "../lib/admin-api.js"
import { nodeText } from "../lib/node-ref.js"
import { validateDraft } from "../lib/quiz-api.js"

export const Route = createFileRoute("/_shell/quizzes/$testId/check")({
  loader: async ({ params }) => {
    const test = await getAdminTest(params.testId)

    if (!test.draftVersionId) {
      throw redirect({ to: "/quizzes/$testId", params })
    }

    return test
  },
  component: CheckRoute,
})

function CheckRoute() {
  const test = Route.useLoaderData()

  return <CheckScreen testId={test.id} title={test.title} versionId={test.draftVersionId ?? ""} draftVersion={test.draftVersion ?? 0} />
}

/** The editor address of the thing a violation names. */
export function violationHref(testId: string, v: DraftViolation): string | null {
  const node = v.questionId ? nodeText({ kind: "q", id: v.questionId }) : v.groupId ? nodeText({ kind: "g", id: v.groupId }) : v.sectionId ? nodeText({ kind: "s", id: v.sectionId }) : null

  return node ? `/quizzes/${testId}/edit?node=${node}` : null
}

export function CheckScreen({ testId, title, versionId, draftVersion }: { readonly testId: string; readonly title: string; readonly versionId: string; readonly draftVersion: number }) {
  const [violations, setViolations] = useState<DraftViolation[] | null>(null)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    void validateDraft(versionId).then((out) => { setViolations(out.violations); setRevision(out.revision) }, () => setViolations([]))
  }, [versionId])

  return (
    <div className="wrap narrow stack lg">
      <div className="pagehead"><div className="grow"><h1 className="title" tabIndex={-1} data-title>Check draft</h1><p className="sub">{title} · v{draftVersion} · revision {revision}</p></div></div>
      {violations === null ? <p className="meta" role="status">Checking the draft…</p> : violations.length === 0 ? (
        <div className="card empty"><span className="ticon"><Icon name="check" size="lg" /></span><p className="h2">Ready to publish</p><p className="sub">No problems found.</p></div>
      ) : (
        <ViolationList violations={violations} hrefFor={(v) => violationHref(testId, v)} />
      )}
    </div>
  )
}
```

Overwrite `pages/_shell.quizzes.$testId.tsx` (read Part 2's version first; keep its route id `/_shell/quizzes/$testId`, its loader on `getAdminTest`, and anything it adds that this file does not name):

```tsx
import type { AdminTestDetail, DraftViolation } from "@pp/common"
import { Link, createFileRoute, useNavigate, useRouter } from "@tanstack/react-router"
import { useState } from "react"
import { Icon } from "../components/Icon.js"
import { PublishPanel } from "../components/PublishPanel.js"
import { QuizActionDialogs } from "../components/QuizActionDialogs.js"
import { QuizActions } from "../components/QuizActions.js"
import { Sheet } from "../components/Sheet.js"
import { VersionsList } from "../components/VersionsList.js"
import { getAdminTest } from "../lib/admin-api.js"
import { plural } from "../lib/format.js"
import { problemOf } from "../lib/problem.js"
import { publishQuiz, validateDraft } from "../lib/quiz-api.js"
import { showToast } from "../lib/toast.js"
import { useQuizActions } from "../lib/use-quiz-actions.js"
import { violationHref } from "./_shell.quizzes.$testId.check.js"
import { useEffect } from "react"

export const Route = createFileRoute("/_shell/quizzes/$testId")({
  validateSearch: (search: Record<string, unknown>): { tab?: "versions" } => (search.tab === "versions" ? { tab: "versions" } : {}),
  loader: ({ params }) => getAdminTest(params.testId),
  component: QuizRoute,
})

function QuizRoute() {
  const quiz = Route.useLoaderData()
  const { tab } = Route.useSearch()

  return <QuizDetailScreen quiz={quiz} tab={tab ?? "content"} />
}

export function QuizDetailScreen({ quiz, tab }: { readonly quiz: AdminTestDetail; readonly tab: "content" | "versions" }) {
  const navigate = useNavigate()
  const router = useRouter()
  const hasDraft = Boolean(quiz.draftVersionId)
  const actions = useQuizActions({
    id: quiz.id, title: quiz.title, archived: quiz.archived ?? false, hasDraft, published: quiz.publishedVersion != null,
    draftVersion: quiz.draftVersion ?? null, draftRevision: quiz.draftRevision ?? null, publishedVersion: quiz.publishedVersion ?? null,
  })
  const [problems, setProblems] = useState<DraftViolation[] | null>(null)
  const [menu, setMenu] = useState(false)
  const [publishing, setPublishing] = useState<null | { state: "checking" | "ready" | "blocked" | "conflict"; violations: DraftViolation[] }>(null)

  useEffect(() => {
    if (quiz.draftVersionId) {
      void validateDraft(quiz.draftVersionId).then((out) => setProblems(out.violations), () => setProblems(null))
    }
  }, [quiz.draftVersionId, quiz.draftRevision])

  async function openPublish(): Promise<void> {
    setPublishing({ state: "checking", violations: [] })

    try {
      const out = await validateDraft(quiz.draftVersionId ?? "")

      setPublishing({ state: out.violations.length === 0 ? "ready" : "blocked", violations: out.violations })
    } catch {
      setPublishing(null)
      showToast("The draft could not be checked. Try again.", "alert")
    }
  }

  async function publish(): Promise<void> {
    try {
      const out = await publishQuiz(quiz.id, quiz.draftRevision ?? 1)

      setPublishing(null)
      showToast(`Version ${out.version} is live.`)
      await router.invalidate()
    } catch (error) {
      const problem = problemOf(error)

      if (problem?.type === "draft_changed") {
        setPublishing({ state: "conflict", violations: [] })
      } else if (problem?.violations?.length) {
        setPublishing({ state: "blocked", violations: problem.violations })
      } else {
        setPublishing(null)
        showToast(problem?.title ?? "Could not publish. Try again.", "alert")
      }
    }
  }

  const chips = [
    quiz.archived ? <span className="chip" key="a"><Icon name="archive" size="sm" />Archived</span> : quiz.publishedVersion ? <span className="chip good" key="p">Published v{quiz.publishedVersion}</span> : <span className="chip warn" key="n">Never published</span>,
    hasDraft ? <span className="chip clay" key="d">Draft v{quiz.draftVersion}</span> : null,
  ]
  const minutes = Math.round((quiz.durationSeconds ?? 0) / 60)

  return (
    <div className="wrap stack lg">
      <div className="stack">
        <div className="pagehead">
          <div className="grow">
            <h1 className="title break" tabIndex={-1} data-title>{quiz.title}</h1>
            <p className="sub">{quiz.level === "primary-step-2" ? "Step 2" : quiz.level === "primary-step-1" ? "Step 1" : "No level"} · {plural(quiz.questionCount ?? 0, "question")} · {minutes} minutes</p>
          </div>
          <div className="actions">
            {hasDraft ? (
              <>
                <Link className="btn" to="/quizzes/$testId/edit" params={{ testId: quiz.id }} search={{}}><Icon name="pen" size="sm" />Edit draft</Link>
                <button className="btn sec" type="button" onClick={() => void openPublish()}>Publish…</button>
              </>
            ) : (
              <button className="btn" type="button" onClick={() => actions.ask("revise")}><Icon name="pen" size="sm" />Revise</button>
            )}
            <button className="btn ghost" type="button" aria-label="More actions" onClick={() => setMenu(true)}><Icon name="dots" />More</button>
          </div>
        </div>
        <div className="chips">{chips}</div>
      </div>

      <nav className="seg" aria-label="Quiz sections">
        <Link to="/quizzes/$testId" params={{ testId: quiz.id }} search={{}} aria-current={tab === "content" ? "page" : undefined}>Content</Link>
        <Link to="/quizzes/$testId" params={{ testId: quiz.id }} search={{ tab: "versions" }} aria-current={tab === "versions" ? "page" : undefined}>Versions</Link>
      </nav>

      {tab === "versions" ? (
        <VersionsList versions={quiz.versions ?? []} currentVersionId={quiz.currentVersionId} />
      ) : (
        <>
          {problems && problems.length > 0 ? (
            <div className="notice">
              <Icon name="alert" />
              <span className="grow">The draft has {plural(problems.length, "problem")}. Fix {problems.length === 1 ? "it" : "them"} before publishing.</span>
              <Link className="btn sec" to="/quizzes/$testId/check" params={{ testId: quiz.id }}>Show</Link>
            </div>
          ) : null}
          {hasDraft && quiz.publishedVersion ? <p className="meta">Showing draft v{quiz.draftVersion}. Learners still see v{quiz.publishedVersion}.</p> : null}
          <div className="list">
            {quiz.sections.map((section) => (
              <div className="item" key={section.id}>
                <span className="name"><strong>{section.title}</strong><br /><span className="meta">{plural(section.questionCount, "question")}</span></span>
              </div>
            ))}
          </div>
        </>
      )}

      <Sheet open={menu} onOpenChange={setMenu} title={quiz.title}>
        <QuizActions
          quiz={{ id: quiz.id, title: quiz.title, archived: quiz.archived ?? false, hasDraft, published: quiz.publishedVersion != null, draftVersion: quiz.draftVersion ?? null, draftRevision: quiz.draftRevision ?? null, publishedVersion: quiz.publishedVersion ?? null }}
          onAsk={(action) => { setMenu(false); actions.ask(action) }}
          onExport={() => { setMenu(false); void navigate({ to: "/quizzes/$testId/export", params: { testId: quiz.id }, search: {} }) }}
        />
      </Sheet>
      <Sheet open={publishing !== null} onOpenChange={(open) => !open && setPublishing(null)} title={`Publish version ${quiz.draftVersion ?? ""}`}>
        {publishing ? (
          <PublishPanel test={{ title: quiz.title, draftVersion: quiz.draftVersion ?? null, draftRevision: quiz.draftRevision ?? null, questionCount: quiz.questionCount, durationSeconds: quiz.durationSeconds }} violations={publishing.violations} state={publishing.state} onPublish={() => void publish()} onCancel={() => setPublishing(null)} hrefFor={(v) => violationHref(quiz.id, v)} />
        ) : null}
      </Sheet>
      <QuizActionDialogs quiz={{ id: quiz.id, title: quiz.title, archived: quiz.archived ?? false, hasDraft, published: quiz.publishedVersion != null, draftVersion: quiz.draftVersion ?? null, draftRevision: quiz.draftRevision ?? null, publishedVersion: quiz.publishedVersion ?? null }} pending={actions.pending} busy={actions.busy} onConfirm={() => void actions.confirm()} onCancel={actions.cancel} />
    </div>
  )
}
```

(Merge the two `react` imports into one when pasting. The quiz page no longer mounts the interim `AdminQuestionEditor`: Task 39 deletes it. Regenerate the route tree with `pnpm --filter @pp/admin exec vite build`.)

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/admin && npx vitest run src && pnpm --filter @pp/admin typecheck && pnpm exec frontend-lint packages/admin/src`
Expected: PASS. If the Phase 1b "More" sheet test (`shell.test.tsx`) or Part 2's quiz tests assert the old page, update them: this page replaces Part 2's `QuizHeader`/`SectionList` composition.

- [ ] **Step 5: Commit**

```bash
git add packages/admin
git commit -m "feat(admin): quiz page with versions, problems notice, publish panel and Check draft"
```

---


## Interfaces for later plans (this file's output, used by `-c3`)

- Admin libs (all files so far): `lib/{problem,quiz-api,media-api,question-form,formula,draft-order,node-ref,use-draft-editor,use-unsaved-prompt,use-quiz-actions}.ts`; components `FigureView`, `FormulaPreview`, `LearnerPreview`, `FigureEditor`, `OutlineTree`, `SettingsForm`, `QuizActions`, `QuizActionDialogs`, `PublishPanel`, `ViolationList`, `VersionsList`; test fixtures `versionDetail`, `questionOf`, `IDS`.
- The editor screen `DraftEditorScreen({ test, initial, node, onNode })` has two open hooks the next file fills: its `onAdd` outline handler, and the node forms for `s`, `g` and `q` nodes (today only `settings` has a form). `useDraftEditor.apply(change)` is how every form saves: it runs the change at the current revision, refetches, and turns `draft_changed` into the conflict banner.
- Routes created here: `/quizzes/new`, `/quizzes/import`, `/quizzes/$testId/export`, `/quizzes/$testId/check`, `/quizzes/$testId/edit?node=`; the quiz page `/quizzes/$testId?tab=versions`.

## Self-review

- Spec coverage here: quiz create, import and export screens; the quiz page with versions, publish with the violations panel (and the revision it names) and Check draft; revise, archive, unarchive, delete draft and delete quiz with the prototype's confirmations and disabled reasons; the editor's outline, reorder, `ConflictBanner` on `draft_changed`, the unsaved-changes prompt on in-app navigation (no browser Back-button prompt, as the spec excludes it), the figure editor with live preview and text alternative, formula preview and learner preview components. Section, group and question forms, media screens and the final gate are in `-c2`.
- Placeholders: none. Where Part 2's component or prop names may differ (`ConfirmDialog`, `ConflictBanner`, `Sheet`, `getAdminTest`), the task says to read Part 2's Interfaces and adapt the call sites; the tested behaviour is what must hold.
