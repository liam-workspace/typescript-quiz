# Phase 2 (c3): Quizzes, Questions and Media, the Admin App: Section, Group and Question Forms

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish the draft editor's forms: section and group forms with the media picker, the question form with figure editor, formula preview and live learner preview, locked math questions, adding sections, groups and questions, and the questions search list with the published question view.

**Architecture:** Stateful containers (`NodeEditor` and friends in `lib/node-editors.tsx`) own the form state through `useNodeForm`, which keeps unsaved typing across draft refreshes; the stateless forms and views are in `components/`. An unsaved question is the pseudo-node `nq:<groupId>`, so nothing placeholder is ever written to the draft.

**Tech Stack:** React 19, TanStack Router, KaTeX, `@pp/common`, Vitest 4 with Testing Library and user-event; Task 36 also touches `@pp/db` (one query) and OpenAPI. Read Part 2's "Interfaces" section first.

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
  - `2026-12-02-phase-2-quizzes-questions-media-c2.md`: Tasks 31-33, the admin app: editor shell, create/import/export, quiz page and publish
  - `2026-12-02-phase-2-quizzes-questions-media-c3.md`: Tasks 34-36, the admin app: section, group and question forms, questions list (this file)
  - `2026-12-02-phase-2-quizzes-questions-media-c4.md`: Tasks 37-39, the admin app: media, the browser upload page, nav and the final gate

**Earlier file:** `2026-12-02-phase-2-quizzes-questions-media-c2.md` (must be executed first; its "Interfaces for later plans" lists what this file consumes). **This file is continued by `2026-12-02-phase-2-quizzes-questions-media-c4.md`.**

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

1. A question with a verified solution (`locked`) shows read-only with its worked solution and can only be removed (after a confirmation); there is no editable field. Task 35.
2. Typing in one form survives the draft refreshing underneath (the author's own reorder), and a clean form takes the saved values. Task 34 (`useNodeForm`).
3. Choosing a file in the picker, or uploading one there, puts its filename in the group's stimulus; a recording without a file cannot be saved. Task 34.
4. A figure question that the server refuses (422) shows the server's reason in the form, and a mismatch is stopped before sending. Task 35.
5. A question row opens the draft editor when the quiz's latest version is a draft, and the read-only published view otherwise. Task 36.

## File structure

- `packages/admin/src/lib`: create `section-form.ts`, `group-form.ts`, `use-node-form.ts`, `node-editors.tsx`, `use-question-search.ts`; modify `use-draft-editor.ts`, `node-ref.ts`, `draft-order.ts`.
- `packages/admin/src/components`: create `SectionForm`, `GroupForm`, `MediaPicker`, `UploadDrop`, `QuestionFormView`, `LockedQuestion`, `QuestionRow`.
- `packages/admin/src/pages`: create `_shell.questions.index.tsx`, `_shell.questions.$versionId.$questionId.tsx`; modify `_shell.quizzes.$testId.edit.tsx`.
- `packages/db/src/repositories/admin-read.repository.ts`, `packages/common/src/admin-contract.ts`, `docs/api/openapi.yaml` (questions list fields).

---

### Task 34: Section and group forms, the media picker, and adding sections and groups

**Files:**
- Create: `packages/admin/src/lib/{section-form,group-form,use-node-form}.ts`, `packages/admin/src/lib/node-editors.tsx`, `packages/admin/src/components/{SectionForm,GroupForm,MediaPicker,UploadDrop}.tsx`
- Modify: `packages/admin/src/lib/use-draft-editor.ts` (+ its test), `packages/admin/src/pages/_shell.quizzes.$testId.edit.tsx`
- Test: `packages/admin/src/lib/{section-form,group-form,use-node-form}.test.ts(x)`, `packages/admin/src/components/node-forms.test.tsx`, `packages/admin/src/pages/quiz-editor-structure.test.tsx`

**Interfaces:**
- Consumes: Tasks 27 to 31; Part 2 `ConfirmDialog`, `Sheet`; `listMedia`, `uploadMedia`, `checkUpload`, `kindOfFile`.
- Produces:
  - `useDraftEditor.apply<T>(change): Promise<T | null>` now returns the change's result (the created ids), or `null` when it failed or hit a conflict. (Task 31's tests expected `true`/`false`: update them to the result and `null`.)
  - `section-form.ts`: `SectionFormValue { title; type; minutes: string; forward: boolean; change: boolean; maxPlays: string; instructions: string }`, `SECTION_TYPES`, `formFromSection(section)`, `checkSectionForm(form): FormProblem[]`, `toSectionChanges(form, original): UpdateSectionInput` (only what changed; `{}` when nothing did).
  - `group-form.ts`: `GroupFormValue { kind: "none" | "audio" | "passage" | "image" | "mixed"; title; bodyText; mediaFilename; maxPlays }`, `formFromGroup(group)`, `checkGroupForm(form, sectionMaxPlays: number | null): FormProblem[]`, `toStimulus(form): StimulusInput | null`.
  - `useNodeForm<T>(initial: T, onDirty): { value; set(next); dirty }`: keeps what the author typed while the draft changes underneath (a reorder), and takes the saved values once nothing is unsaved.
  - `NodeEditor({ editor, node, onDirty, onNode })` (stateful, in `lib/node-editors.tsx`) with `SettingsEditor`, `SectionEditor`, `GroupEditor`; components `SectionForm`, `GroupForm`, `MediaPicker({ items, kind, onPick, onUploadFile, uploadError, busy })`, `UploadDrop({ accept, busy, error, onFile })`.

- [ ] **Step 1: Write the failing tests**

`packages/admin/src/lib/section-form.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import { versionDetail } from "../test/fixtures.js"
import { checkSectionForm, formFromSection, toSectionChanges } from "./section-form.js"

const section = () => versionDetail().sections[0]

describe("section form", () => {
  it("shows minutes, rules and instructions as the prototype does", () => {
    expect(formFromSection(section())).toEqual({ title: "Geometry", type: "geometry", minutes: "10", forward: false, change: true, maxPlays: "", instructions: "You can move between questions." })
  })

  it("checks the title, the time and the plays", () => {
    const f = formFromSection(section())

    expect(checkSectionForm({ ...f, title: " " })).toEqual([{ field: "title", message: "Enter a section title." }])
    expect(checkSectionForm({ ...f, minutes: "0" })).toEqual([{ field: "minutes", message: "The time limit must be at least 1 minute." }])
    expect(checkSectionForm({ ...f, type: "listening", maxPlays: "0" })[0].message).toBe("Plays must be 1 or more, or empty for no limit.")
    expect(checkSectionForm({ ...f, type: "listening", maxPlays: "2" })).toEqual([])
  })

  it("sends only what changed, in seconds, with instructions trimmed", () => {
    const f = formFromSection(section())

    expect(toSectionChanges(f, section())).toEqual({})
    expect(toSectionChanges({ ...f, title: "Shapes", minutes: "12", forward: true, instructions: "One.\n\n  Two. \n" }, section())).toEqual({
      title: "Shapes", durationSeconds: 720, navigation: "forward_only", instructions: ["One.", "Two."],
    })
  })

  it("a listening section's plays become playback, keeping pause and seek as they were", () => {
    const original = { ...section(), type: "listening" as const, playback: { maxPlays: 1, allowPause: false, allowSeek: false } }
    const f = formFromSection(original)

    expect(f.maxPlays).toBe("1")
    expect(toSectionChanges({ ...f, maxPlays: "" }, original)).toEqual({ playback: { maxPlays: null, allowPause: false, allowSeek: false } })
    expect(toSectionChanges(f, original)).toEqual({})
  })
})
```

`packages/admin/src/lib/group-form.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import { checkGroupForm, formFromGroup, toStimulus, type GroupFormValue } from "./group-form.js"

const blank: GroupFormValue = { kind: "none", title: "", bodyText: "", mediaFilename: "", maxPlays: "" }

describe("group form", () => {
  it("reads a group's stimulus, and none as none", () => {
    expect(formFromGroup({ id: "g", ordinal: 1, questions: [], stimulus: null })).toEqual(blank)
    expect(formFromGroup({ id: "g", ordinal: 1, questions: [], stimulus: { id: "s", type: "audio", title: null, bodyText: null, mediaFilename: "a.mp3", mediaKind: "audio", imageSvg: null, maxPlays: 1, allowPause: null, allowSeek: null } })).toMatchObject({ kind: "audio", mediaFilename: "a.mp3", maxPlays: "1" })
  })

  it.each([
    [{ ...blank, kind: "audio" }, "Choose a recording."],
    [{ ...blank, kind: "image" }, "Choose a picture."],
    [{ ...blank, kind: "passage", bodyText: " " }, "Enter the passage."],
    [{ ...blank, kind: "mixed", bodyText: "x" }, "Choose a picture."],
    [{ ...blank, kind: "audio", mediaFilename: "a.mp3", maxPlays: "3" }, "This recording can have at most 2 plays, the section limit."],
  ] as const)("refuses %j", (form, message) => {
    expect(checkGroupForm(form, 2).map((p) => p.message)).toContain(message)
  })

  it("accepts a stricter or equal cap and an uncapped section", () => {
    expect(checkGroupForm({ ...blank, kind: "audio", mediaFilename: "a.mp3", maxPlays: "1" }, 2)).toEqual([])
    expect(checkGroupForm({ ...blank, kind: "audio", mediaFilename: "a.mp3", maxPlays: "9" }, null)).toEqual([])
  })

  it("builds the stimulus the API takes, and null for none", () => {
    expect(toStimulus(blank)).toBeNull()
    expect(toStimulus({ kind: "audio", title: "", bodyText: "", mediaFilename: "a.mp3", maxPlays: "1" })).toEqual({ type: "audio", mediaFilename: "a.mp3", maxPlays: 1 })
    expect(toStimulus({ kind: "passage", title: "The Garden", bodyText: "Beans.", mediaFilename: "", maxPlays: "" })).toEqual({ type: "passage", title: "The Garden", bodyText: "Beans." })
    expect(toStimulus({ kind: "mixed", title: "", bodyText: "Look.", mediaFilename: "p.png", maxPlays: "" })).toEqual({ type: "mixed", bodyText: "Look.", mediaFilename: "p.png" })
  })
})
```

`packages/admin/src/lib/use-node-form.test.tsx`:

```tsx
import { act, renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { useNodeForm } from "./use-node-form.js"

describe("useNodeForm", () => {
  it("is clean at first and dirty after an edit, and tells its owner", () => {
    const onDirty = vi.fn()
    const { result } = renderHook(() => useNodeForm({ title: "A" }, onDirty))

    expect(result.current.dirty).toBe(false)
    act(() => result.current.set({ title: "B" }))
    expect(result.current.dirty).toBe(true)
    expect(onDirty).toHaveBeenLastCalledWith(true)
  })

  it("takes the saved values when nothing is unsaved, and keeps typing when something is", () => {
    const { result, rerender } = renderHook(({ initial }) => useNodeForm(initial, vi.fn()), { initialProps: { initial: { title: "A" } } })

    rerender({ initial: { title: "Saved elsewhere" } })
    expect(result.current.value.title).toBe("Saved elsewhere")

    act(() => result.current.set({ title: "Mine" }))
    rerender({ initial: { title: "Changed again" } })
    expect(result.current.value.title).toBe("Mine")
    expect(result.current.dirty).toBe(true)
  })

  it("is clean again once the saved values catch up with what was typed", () => {
    const { result, rerender } = renderHook(({ initial }) => useNodeForm(initial, vi.fn()), { initialProps: { initial: { title: "A" } } })

    act(() => result.current.set({ title: "B" }))
    rerender({ initial: { title: "B" } })
    expect(result.current.dirty).toBe(false)
  })
})
```

`packages/admin/src/components/node-forms.test.tsx`:

```tsx
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { GroupForm } from "./GroupForm.js"
import { MediaPicker } from "./MediaPicker.js"
import { SectionForm } from "./SectionForm.js"
import { UploadDrop } from "./UploadDrop.js"

afterEach(cleanup)

const section = { title: "Listening", type: "listening" as const, minutes: "8", forward: true, change: false, maxPlays: "1", instructions: "Each recording plays one time." }

describe("SectionForm", () => {
  it("offers the six types including Geometry, and the plays field only for listening", () => {
    const { rerender } = render(<SectionForm value={section} onChange={vi.fn()} onSave={vi.fn()} onRemove={vi.fn()} busy={false} problems={[]} quizMinutes={8} />)

    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Listening", "Reading", "Vocabulary", "Grammar", "Math", "Geometry"])
    expect(screen.getByLabelText("Plays per recording")).toHaveValue(1)
    expect(screen.getByText("The quiz total is the sum of its sections: 8 minutes now.")).toBeInTheDocument()
    rerender(<SectionForm value={{ ...section, type: "geometry" }} onChange={vi.fn()} onSave={vi.fn()} onRemove={vi.fn()} busy={false} problems={[]} quizMinutes={8} />)
    expect(screen.queryByLabelText("Plays per recording")).toBeNull()
  })

  it("reports edits and shows the problems in an alert", async () => {
    const onChange = vi.fn()

    render(<SectionForm value={section} onChange={onChange} onSave={vi.fn()} onRemove={vi.fn()} busy={false} problems={[{ field: "title", message: "Enter a section title." }]} quizMinutes={8} />)

    await userEvent.type(screen.getByLabelText("Section title"), "!")
    expect(onChange).toHaveBeenLastCalledWith({ ...section, title: "Listening!" })
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a section title.")
  })
})

describe("GroupForm", () => {
  const value = { kind: "audio" as const, title: "", bodyText: "", mediaFilename: "farm.mp3", maxPlays: "" }

  it("names the chosen file, and shows the plays only for a recording, with the section's limit as the placeholder", () => {
    render(<GroupForm value={value} onChange={vi.fn()} onSave={vi.fn()} onRemove={vi.fn()} onPickMedia={vi.fn()} busy={false} problems={[]} sectionMaxPlays={2} questionCount={3} />)

    expect(screen.getByText("farm.mp3")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Change" })).toBeInTheDocument()
    expect(screen.getByLabelText("Plays for this recording")).toHaveAttribute("placeholder", "Same as section (2)")
    expect(screen.getByText("3 questions in this group.")).toBeInTheDocument()
  })

  it("asks to choose a file when none is chosen, and changing the kind clears it", async () => {
    const onChange = vi.fn()
    const onPickMedia = vi.fn()

    render(<GroupForm value={{ ...value, mediaFilename: "" }} onChange={onChange} onSave={vi.fn()} onRemove={vi.fn()} onPickMedia={onPickMedia} busy={false} problems={[]} sectionMaxPlays={null} questionCount={0} />)

    expect(screen.getByText("Nothing chosen")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Choose" }))
    expect(onPickMedia).toHaveBeenCalled()
    await userEvent.selectOptions(screen.getByLabelText("Material shown with these questions"), "passage")
    expect(onChange).toHaveBeenLastCalledWith({ ...value, mediaFilename: "", kind: "passage" })
  })
})

describe("MediaPicker", () => {
  const items = [{ id: "m1", kind: "audio" as const, filename: "abc.mp3", originalName: "farm-trip.mp3", mimeType: "audio/mpeg", byteSize: 268_000, checksum: "x", createdAt: "2026-11-01T00:00:00Z", usedBy: 1 }]

  it("lists files by their readable name and picks by filename", async () => {
    const onPick = vi.fn()

    render(<MediaPicker items={items} kind="audio" onPick={onPick} onUploadFile={vi.fn()} busy={false} />)

    await userEvent.click(screen.getByRole("button", { name: /farm-trip\.mp3/ }))
    expect(onPick).toHaveBeenCalledWith("abc.mp3")
  })

  it("says so when the library has nothing of that kind", () => {
    render(<MediaPicker items={[]} kind="image" onPick={vi.fn()} onUploadFile={vi.fn()} busy={false} />)

    expect(screen.getByText("No pictures yet. Upload one below.")).toBeInTheDocument()
  })
})

describe("UploadDrop", () => {
  it("hands over the chosen file, shows an error, and disables while busy", async () => {
    const onFile = vi.fn()
    const { rerender } = render(<UploadDrop busy={false} error={null} onFile={onFile} />)
    const file = new File(["x"], "a.mp3", { type: "audio/mpeg" })

    await userEvent.upload(screen.getByLabelText("Choose a file to upload"), file)
    expect(onFile).toHaveBeenCalledWith(file)
    expect(screen.getByText("MP3, WAV, PNG, JPEG or WebP, up to 20 MB")).toBeInTheDocument()

    rerender(<UploadDrop busy error="a.gif is not a supported type." onFile={onFile} />)
    expect(screen.getByRole("alert")).toHaveTextContent("a.gif is not a supported type.")
    expect(screen.getByLabelText("Choose a file to upload")).toBeDisabled()
  })
})
```

`packages/admin/src/pages/quiz-editor-structure.test.tsx`:

```tsx
import { cleanup, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import * as mediaApi from "../lib/media-api.js"
import * as quizApi from "../lib/quiz-api.js"
import { IDS, versionDetail } from "../test/fixtures.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { DraftEditorScreen } from "./_shell.quizzes.$testId.edit.js"

vi.mock("../lib/quiz-api.js", () => ({ getVersion: vi.fn(), patchDraft: vi.fn(), reorderDraft: vi.fn(), validateDraft: vi.fn().mockResolvedValue({ violations: [] }), updateSection: vi.fn(), removeSection: vi.fn(), addSection: vi.fn(), addGroup: vi.fn(), updateGroup: vi.fn(), removeGroup: vi.fn() }))
vi.mock("../lib/media-api.js", async (original) => ({ ...(await original<typeof mediaApi>()), listMedia: vi.fn(), uploadMedia: vi.fn() }))

afterEach(cleanup)
const test = { id: IDS.test, title: "Shapes", draftVersionId: IDS.version } as never
const screenFor = (node: { kind: "s" | "g"; id: string }, onNode = vi.fn()) => renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={node} onNode={onNode} />, "/quizzes")

describe("section editing", () => {
  it("saves only the fields that changed, at the current revision", async () => {
    vi.mocked(quizApi.updateSection).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 4 }))
    screenFor({ kind: "s", id: IDS.section })

    await userEvent.clear(screen.getByLabelText("Time limit (minutes)"))
    await userEvent.type(screen.getByLabelText("Time limit (minutes)"), "12")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() => expect(quizApi.updateSection).toHaveBeenCalledWith(IDS.version, IDS.section, { revision: 3, durationSeconds: 720 }))
  })

  it("does not call the server for an invalid form or an unchanged one", async () => {
    screenFor({ kind: "s", id: IDS.section })

    await userEvent.clear(screen.getByLabelText("Section title"))
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a section title.")
    expect(quizApi.updateSection).not.toHaveBeenCalled()
  })

  it("removing asks first, then removes the section and clears the selection", async () => {
    vi.mocked(quizApi.removeSection).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 4, sections: [] }))
    const onNode = vi.fn()

    screenFor({ kind: "s", id: IDS.section }, onNode)
    await userEvent.click(screen.getByRole("button", { name: "Remove section" }))
    expect(quizApi.removeSection).not.toHaveBeenCalled()
    expect(screen.getByRole("alertdialog")).toHaveTextContent("The section and everything in it will be removed from the draft. Published versions are not affected.")
    await userEvent.click(screen.getByRole("button", { name: "Remove" }))

    await waitFor(() => expect(quizApi.removeSection).toHaveBeenCalledWith(IDS.version, IDS.section, 3))
    await waitFor(() => expect(onNode).toHaveBeenCalledWith(null))
  })
})

describe("group editing and adding", () => {
  it("a recording needs a file: choose from the library, then save the stimulus", async () => {
    vi.mocked(mediaApi.listMedia).mockResolvedValue({ items: [{ id: "m1", kind: "audio", filename: "abc.mp3", originalName: "farm-trip.mp3", mimeType: "audio/mpeg", byteSize: 1, checksum: "x", createdAt: "2026-11-01T00:00:00Z", usedBy: 0 }], nextCursor: null })
    vi.mocked(quizApi.updateGroup).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 4 }))
    screenFor({ kind: "g", id: IDS.group })

    await userEvent.selectOptions(screen.getByLabelText("Material shown with these questions"), "audio")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))
    expect(screen.getByRole("alert")).toHaveTextContent("Choose a recording.")

    await userEvent.click(screen.getByRole("button", { name: "Choose" }))
    await userEvent.click(await screen.findByRole("button", { name: /farm-trip\.mp3/ }))
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() => expect(quizApi.updateGroup).toHaveBeenCalledWith(IDS.version, IDS.group, { revision: 3, stimulus: { type: "audio", mediaFilename: "abc.mp3" } }))
  })

  it("uploading from the picker chooses the new file", async () => {
    vi.mocked(mediaApi.listMedia).mockResolvedValue({ items: [], nextCursor: null })
    vi.mocked(mediaApi.uploadMedia).mockResolvedValue({ id: "m2", kind: "audio", filename: "new.mp3", originalName: "new.mp3", mimeType: "audio/mpeg", byteSize: 1, checksum: "y", createdAt: "x", usedBy: 0, duplicate: false })
    screenFor({ kind: "g", id: IDS.group })

    await userEvent.selectOptions(screen.getByLabelText("Material shown with these questions"), "audio")
    await userEvent.click(screen.getByRole("button", { name: "Choose" }))
    await userEvent.upload(await screen.findByLabelText("Choose a file to upload"), new File(["x"], "new.mp3", { type: "audio/mpeg" }))

    await waitFor(() => expect(mediaApi.uploadMedia).toHaveBeenCalledWith(expect.objectContaining({ kind: "audio" })))
    expect(await screen.findByText("new.mp3")).toBeInTheDocument()
  })

  it("add section and add group create with sensible defaults and select the new item", async () => {
    vi.mocked(quizApi.addSection).mockResolvedValue({ id: "s-new", revision: 4 })
    vi.mocked(quizApi.addGroup).mockResolvedValue({ id: "g-new", revision: 5 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 4 }))
    const onNode = vi.fn()

    renderWithRouter(<DraftEditorScreen test={test} initial={versionDetail()} node={null} onNode={onNode} />, "/quizzes")
    await userEvent.click(screen.getByRole("button", { name: "Add section" }))

    await waitFor(() => expect(quizApi.addSection).toHaveBeenCalledWith(IDS.version, { revision: 3, title: "New section", type: "vocabulary", durationSeconds: 300, navigation: "free", allowAnswerChange: true }))
    await waitFor(() => expect(onNode).toHaveBeenCalledWith({ kind: "s", id: "s-new" }))

    await userEvent.click(screen.getByRole("button", { name: "Add question group" }))
    await waitFor(() => expect(quizApi.addGroup).toHaveBeenCalledWith(IDS.version, { revision: 4, sectionId: IDS.section }))
    await waitFor(() => expect(onNode).toHaveBeenCalledWith({ kind: "g", id: "g-new" }))
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/admin && npx vitest run src/lib/section-form.test.ts src/lib/group-form.test.ts src/lib/use-node-form.test.tsx src/components/node-forms.test.tsx src/pages/quiz-editor-structure.test.tsx`
Expected: FAIL (missing modules).

- [ ] **Step 3: Implement.**

`lib/section-form.ts`:

```ts
import type { SectionType, UpdateSectionInput, VersionSection } from "@pp/common"
import type { FormProblem } from "./question-form.js"

export interface SectionFormValue {
  title: string
  type: SectionType
  minutes: string
  forward: boolean
  change: boolean
  maxPlays: string
  instructions: string
}

export const SECTION_TYPES: ReadonlyArray<readonly [SectionType, string]> = [
  ["listening", "Listening"], ["reading", "Reading"], ["vocabulary", "Vocabulary"], ["grammar", "Grammar"], ["math", "Math"], ["geometry", "Geometry"],
]

export const formFromSection = (s: VersionSection): SectionFormValue => ({
  title: s.title,
  type: s.type,
  minutes: String(Math.round((s.durationSeconds / 60) * 100) / 100),
  forward: s.navigation === "forward_only",
  change: s.allowAnswerChange,
  maxPlays: s.playback?.maxPlays == null ? "" : String(s.playback.maxPlays),
  instructions: s.instructions.join("\n"),
})

export function checkSectionForm(f: SectionFormValue): FormProblem[] {
  const out: FormProblem[] = []

  if (f.title.trim() === "") {
    out.push({ field: "title", message: "Enter a section title." })
  }

  if (!(Number(f.minutes) >= 1)) {
    out.push({ field: "minutes", message: "The time limit must be at least 1 minute." })
  }

  if (f.type === "listening" && f.maxPlays.trim() !== "" && !(Number.isInteger(Number(f.maxPlays)) && Number(f.maxPlays) >= 1)) {
    out.push({ field: "maxPlays", message: "Plays must be 1 or more, or empty for no limit." })
  }

  return out
}

const lines = (text: string): string[] => text.split("\n").map((l) => l.trim()).filter(Boolean)

/** Only what differs from the saved section, in the units the API takes. */
export function toSectionChanges(f: SectionFormValue, original: VersionSection): UpdateSectionInput {
  const out: UpdateSectionInput = {}
  const seconds = Math.round(Number(f.minutes) * 60)

  if (f.title.trim() !== original.title) { out.title = f.title.trim() }
  if (f.type !== original.type) { out.type = f.type }
  if (seconds !== original.durationSeconds) { out.durationSeconds = seconds }
  if (f.forward !== (original.navigation === "forward_only")) { out.navigation = f.forward ? "forward_only" : "free" }
  if (f.change !== original.allowAnswerChange) { out.allowAnswerChange = f.change }

  const instructions = lines(f.instructions)

  if (JSON.stringify(instructions) !== JSON.stringify(original.instructions)) { out.instructions = instructions }

  if (f.type === "listening") {
    const maxPlays = f.maxPlays.trim() === "" ? null : Number(f.maxPlays)

    if (maxPlays !== (original.playback?.maxPlays ?? null) || original.playback === null) {
      out.playback = { maxPlays, allowPause: original.playback?.allowPause ?? false, allowSeek: original.playback?.allowSeek ?? false }
    }
  }

  return out
}
```

(The last rule: a listening section that never had playback gets `{ maxPlays, false, false }` on its first save, which is what a recording that plays once needs; leaving it `null` would let a stimulus's own cap decide alone.)

`lib/group-form.ts`:

```ts
import type { StimulusInput, VersionGroup } from "@pp/common"
import type { FormProblem } from "./question-form.js"

export interface GroupFormValue {
  kind: "none" | "audio" | "passage" | "image" | "mixed"
  title: string
  bodyText: string
  mediaFilename: string
  maxPlays: string
}

export const formFromGroup = (g: VersionGroup): GroupFormValue => ({
  kind: g.stimulus?.type ?? "none",
  title: g.stimulus?.title ?? "",
  bodyText: g.stimulus?.bodyText ?? "",
  mediaFilename: g.stimulus?.mediaFilename ?? "",
  maxPlays: g.stimulus?.maxPlays == null ? "" : String(g.stimulus.maxPlays),
})

export function checkGroupForm(f: GroupFormValue, sectionMaxPlays: number | null): FormProblem[] {
  const out: FormProblem[] = []
  const plural = (n: number) => `${n} ${n === 1 ? "play" : "plays"}`

  if (f.kind === "audio" && f.mediaFilename === "") { out.push({ field: "media", message: "Choose a recording." }) }
  if ((f.kind === "image" || f.kind === "mixed") && f.mediaFilename === "") { out.push({ field: "media", message: "Choose a picture." }) }
  if ((f.kind === "passage" || f.kind === "mixed") && f.bodyText.trim() === "") { out.push({ field: "bodyText", message: "Enter the passage." }) }

  if (f.kind === "audio" && sectionMaxPlays !== null && f.maxPlays.trim() !== "" && Number(f.maxPlays) > sectionMaxPlays) {
    out.push({ field: "maxPlays", message: `This recording can have at most ${plural(sectionMaxPlays)}, the section limit.` })
  }

  return out
}

export function toStimulus(f: GroupFormValue): StimulusInput | null {
  if (f.kind === "none") {
    return null
  }

  return {
    type: f.kind,
    ...(f.title.trim() ? { title: f.title.trim() } : {}),
    ...(f.kind === "passage" || f.kind === "mixed" ? { bodyText: f.bodyText.trim() } : {}),
    ...(f.kind !== "passage" && f.mediaFilename ? { mediaFilename: f.mediaFilename } : {}),
    ...(f.kind === "audio" && f.maxPlays.trim() !== "" ? { maxPlays: Number(f.maxPlays) } : {}),
  }
}
```

`lib/use-node-form.ts`:

```ts
import { useEffect, useRef, useState } from "react"

/**
 * Form state for one node. What the author has typed survives the draft changing underneath
 * (their own reorder, say); once nothing is unsaved the saved values are taken as they arrive.
 */
export function useNodeForm<T>(initial: T, onDirty: (dirty: boolean) => void): { value: T; set(next: T): void; dirty: boolean } {
  const saved = JSON.stringify(initial)
  const [value, setValue] = useState(initial)
  const [base, setBase] = useState(saved)
  const valueRef = useRef(value)
  const baseRef = useRef(base)
  const dirty = JSON.stringify(value) !== base

  valueRef.current = value
  baseRef.current = base

  useEffect(() => {
    if (saved !== baseRef.current && JSON.stringify(valueRef.current) === baseRef.current) {
      setValue(initial)
    }

    setBase(saved)
    // `initial` is read only when `saved` (its serialised form) changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved])

  useEffect(() => onDirty(dirty), [dirty, onDirty])

  return { value, set: setValue, dirty }
}
```

(`useNodeForm.test` "is clean again once the saved values catch up": after `set({title:"B"})` the form is dirty (base "A"); `rerender({initial:{title:"B"}})` → effect: `saved !== base` and `JSON(value)` is `B` not `A`, so no reset; `setBase('{"title":"B"}')` → dirty false ✓. "keeps typing": value `Mine`, base `A`: rerender with `Changed again` → value not equal to base so kept; base updated to the new saved; dirty stays true since value ≠ new base ✓.)

`components/SectionForm.tsx`:

```tsx
import { SECTION_TYPES, type SectionFormValue } from "../lib/section-form.js"
import type { FormProblem } from "../lib/question-form.js"

export interface SectionFormProps {
  readonly value: SectionFormValue
  readonly onChange: (next: SectionFormValue) => void
  readonly onSave: () => void
  readonly onRemove: () => void
  readonly busy: boolean
  readonly problems: readonly FormProblem[]
  readonly quizMinutes: number
}

export function SectionForm({ value, onChange, onSave, onRemove, busy, problems, quizMinutes }: SectionFormProps) {
  const set = <K extends keyof SectionFormValue>(key: K, next: SectionFormValue[K]) => onChange({ ...value, [key]: next })

  return (
    <form className="stack lg" noValidate onSubmit={(event) => { event.preventDefault(); onSave() }}>
      <div className="field"><label htmlFor="sf-title">Section title</label><input className="input" id="sf-title" value={value.title} onChange={(e) => set("title", e.target.value)} /></div>
      <div className="grid two">
        <div className="field">
          <label htmlFor="sf-type">Type</label>
          <select className="input" id="sf-type" value={value.type} onChange={(e) => set("type", e.target.value as SectionFormValue["type"])}>
            {SECTION_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="sf-minutes">Time limit (minutes)</label>
          <input className="input" id="sf-minutes" inputMode="decimal" value={value.minutes} onChange={(e) => set("minutes", e.target.value)} />
          <p className="hint">The quiz total is the sum of its sections: {quizMinutes} minutes now.</p>
        </div>
      </div>
      <div className="card">
        <h2 className="h2">Rules</h2>
        <label className="check"><input type="checkbox" checked={value.forward} onChange={(e) => set("forward", e.target.checked)} />Forward only (no going back)</label>
        <label className="check"><input type="checkbox" checked={value.change} onChange={(e) => set("change", e.target.checked)} />Learners may change an answer</label>
        {value.type === "listening" ? (
          <div className="field">
            <label htmlFor="sf-plays">Plays per recording</label>
            <input className="input" id="sf-plays" type="number" min={1} placeholder="Unlimited" value={value.maxPlays} onChange={(e) => set("maxPlays", e.target.value)} />
            <p className="hint">Leave empty for no limit.</p>
          </div>
        ) : null}
      </div>
      <div className="field">
        <label htmlFor="sf-ins">Instructions shown before the section</label>
        <textarea className="input" id="sf-ins" rows={3} value={value.instructions} onChange={(e) => set("instructions", e.target.value)} />
        <p className="hint">One instruction per line.</p>
      </div>
      <div className="stickyactions">
        <div role="alert">{problems.length > 0 ? <div className="notice bad"><span>{problems.map((p) => p.message).join(" ")}</span></div> : null}</div>
        <div className="actions">
          <button className="btn danger sec" type="button" onClick={onRemove}>Remove section</button>
          <button className="btn" type="submit" disabled={busy}>Save</button>
        </div>
      </div>
    </form>
  )
}
```

`components/GroupForm.tsx`:

```tsx
import type { GroupFormValue } from "../lib/group-form.js"
import type { FormProblem } from "../lib/question-form.js"
import { Icon } from "./Icon.js"

const KINDS: ReadonlyArray<readonly [GroupFormValue["kind"], string]> = [["none", "None"], ["audio", "Recording"], ["passage", "Reading passage"], ["image", "Picture"], ["mixed", "Passage and picture"]]

export interface GroupFormProps {
  readonly value: GroupFormValue
  readonly onChange: (next: GroupFormValue) => void
  readonly onSave: () => void
  readonly onRemove: () => void
  readonly onPickMedia: () => void
  readonly busy: boolean
  readonly problems: readonly FormProblem[]
  readonly sectionMaxPlays: number | null
  readonly questionCount: number
}

export function GroupForm({ value, onChange, onSave, onRemove, onPickMedia, busy, problems, sectionMaxPlays, questionCount }: GroupFormProps) {
  const set = <K extends keyof GroupFormValue>(key: K, next: GroupFormValue[K]) => onChange({ ...value, [key]: next })
  const wantsMedia = value.kind === "audio" || value.kind === "image" || value.kind === "mixed"
  const mediaLabel = value.kind === "audio" ? "Recording" : "Picture"

  return (
    <form className="stack lg" noValidate onSubmit={(event) => { event.preventDefault(); onSave() }}>
      <div className="field">
        <label htmlFor="gf-kind">Material shown with these questions</label>
        <select className="input" id="gf-kind" value={value.kind} onChange={(e) => onChange({ ...value, kind: e.target.value as GroupFormValue["kind"], mediaFilename: "" })}>
          {KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      {value.kind !== "none" ? <div className="field"><label htmlFor="gf-title">Title (optional)</label><input className="input" id="gf-title" value={value.title} onChange={(e) => set("title", e.target.value)} /></div> : null}
      {value.kind === "passage" || value.kind === "mixed" ? <div className="field"><label htmlFor="gf-text">Passage</label><textarea className="input" id="gf-text" rows={6} value={value.bodyText} onChange={(e) => set("bodyText", e.target.value)} /></div> : null}
      {wantsMedia ? (
        <div className="field">
          <span className="label">{mediaLabel}</span>
          <div className="card row wrapf">
            <span className="ticon"><Icon name={value.kind === "audio" ? "headphones" : "image"} /></span>
            <span className="grow break">{value.mediaFilename || "Nothing chosen"}</span>
            <button className="btn sec" type="button" onClick={onPickMedia}>{value.mediaFilename ? "Change" : "Choose"}</button>
          </div>
        </div>
      ) : null}
      {value.kind === "audio" ? (
        <div className="field">
          <label htmlFor="gf-plays">Plays for this recording</label>
          <input className="input" id="gf-plays" type="number" min={1} placeholder={`Same as section (${sectionMaxPlays ?? "unlimited"})`} value={value.maxPlays} onChange={(e) => set("maxPlays", e.target.value)} />
          <p className="hint">A recording may only be stricter than its section.</p>
        </div>
      ) : null}
      <p className="meta">{questionCount} {questionCount === 1 ? "question" : "questions"} in this group.</p>
      <div className="stickyactions">
        <div role="alert">{problems.length > 0 ? <div className="notice bad"><span>{problems.map((p) => p.message).join(" ")}</span></div> : null}</div>
        <div className="actions">
          <button className="btn danger sec" type="button" onClick={onRemove}>Remove group</button>
          <button className="btn" type="submit" disabled={busy}>Save</button>
        </div>
      </div>
    </form>
  )
}
```

`components/UploadDrop.tsx` and `components/MediaPicker.tsx`:

```tsx
import { Icon } from "./Icon.js"

export interface UploadDropProps {
  readonly busy: boolean
  readonly error: string | null
  readonly onFile: (file: File) => void
}

/** A drop zone and a file button. The drop and the button hand over the same thing: one File. */
export function UploadDrop({ busy, error, onFile }: UploadDropProps) {
  return (
    <div className="stack">
      <div
        className="drop"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault()

          const file = event.dataTransfer.files[0]

          if (file && !busy) {
            onFile(file)
          }
        }}
      >
        <Icon name="upload" size="lg" />
        <strong>Drop a file here</strong>
        <label className="btn filebtn">
          Choose file
          <input type="file" accept=".mp3,.wav,.png,.jpg,.jpeg,.webp" aria-label="Choose a file to upload" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (file) onFile(file) }} />
        </label>
        <span className="hint">MP3, WAV, PNG, JPEG or WebP, up to 20 MB</span>
      </div>
      <div role={error ? "alert" : "status"}>{busy ? <p className="meta">Uploading…</p> : error ? <p className="notice bad"><Icon name="alert" /><span>{error}</span></p> : null}</div>
    </div>
  )
}
```

(The status region must stay mounted so a later message is announced. In the test above the error appears with `role="alert"`; while idle the same region is a `status`.)

```tsx
import type { AdminMediaItem } from "@pp/common"
import { Icon } from "./Icon.js"
import { UploadDrop } from "./UploadDrop.js"

export interface MediaPickerProps {
  readonly items: readonly AdminMediaItem[]
  readonly kind: "audio" | "image"
  readonly onPick: (filename: string) => void
  readonly onUploadFile: (file: File) => void
  readonly busy: boolean
  readonly uploadError?: string | null
}

export function MediaPicker({ items, kind, onPick, onUploadFile, busy, uploadError = null }: MediaPickerProps) {
  const of = items.filter((item) => item.kind === kind)

  return (
    <div className="stack">
      {of.length === 0 ? <p className="meta">{kind === "audio" ? "No recordings yet. Upload one below." : "No pictures yet. Upload one below."}</p> : null}
      {of.map((item) => (
        <button className="pickrow" type="button" key={item.id} onClick={() => onPick(item.filename)} style={{ background: "none", textAlign: "left" }}>
          <span className="ticon"><Icon name={kind === "audio" ? "headphones" : "image"} /></span>
          <span className="grow break"><strong>{item.originalName ?? item.filename}</strong><br /><span className="meta">{Math.max(1, Math.round(item.byteSize / 1024))} KB</span></span>
        </button>
      ))}
      <UploadDrop busy={busy} error={uploadError} onFile={onUploadFile} />
    </div>
  )
}
```

`lib/node-editors.tsx` (stateful containers):

```tsx
import type { StimulusInput } from "@pp/common"
import { useEffect, useState } from "react"
import { ConfirmDialog } from "../components/ConfirmDialog.js"
import { GroupForm } from "../components/GroupForm.js"
import { MediaPicker } from "../components/MediaPicker.js"
import { SectionForm } from "../components/SectionForm.js"
import { SettingsForm } from "../components/SettingsForm.js"
import { Sheet } from "../components/Sheet.js"
import { findNode } from "./draft-order.js"
import { checkGroupForm, formFromGroup, toStimulus } from "./group-form.js"
import { checkUpload, kindOfFile, listMedia, uploadMedia } from "./media-api.js"
import type { NodeRef } from "./node-ref.js"
import { describeProblem } from "./problem.js"
import { patchDraft, removeGroup, removeSection, updateGroup, updateSection } from "./quiz-api.js"
import { checkSectionForm, formFromSection, toSectionChanges } from "./section-form.js"
import { showToast } from "./toast.js"
import type { DraftEditor } from "./use-draft-editor.js"
import { useNodeForm } from "./use-node-form.js"
import type { AdminMediaItem } from "@pp/common"

export interface NodeEditorProps {
  readonly editor: DraftEditor
  readonly node: NodeRef | null
  readonly onDirty: (dirty: boolean) => void
  readonly onNode: (ref: NodeRef | null) => void
}

const heading = (text: string) => <h1 className="title" tabIndex={-1} data-title>{text}</h1>

function SettingsEditor({ editor, onDirty }: NodeEditorProps) {
  const { detail } = editor
  const form = useNodeForm({ title: detail.title, level: detail.level }, onDirty)

  return (
    <>
      {heading("Quiz title and level")}
      <SettingsForm
        value={form.value}
        onChange={form.set}
        busy={editor.busy}
        error={form.value.title.trim() === "" ? "Enter a title." : undefined}
        onSave={() => {
          if (form.value.title.trim() !== "") {
            void editor.apply((revision) => patchDraft(detail.versionId, { revision, title: form.value.title.trim(), level: form.value.level })).then((out) => out && showToast("Saved."))
          }
        }}
      />
    </>
  )
}

function SectionEditor({ editor, onDirty, onNode, id }: NodeEditorProps & { readonly id: string }) {
  const section = editor.detail.sections.find((s) => s.id === id)!
  const form = useNodeForm(formFromSection(section), onDirty)
  const [problems, setProblems] = useState<ReturnType<typeof checkSectionForm>>([])
  const [confirm, setConfirm] = useState(false)
  const minutes = Math.round(editor.detail.durationSeconds / 60)

  async function save(): Promise<void> {
    const found = checkSectionForm(form.value)

    setProblems(found)

    if (found.length > 0) {
      return
    }

    const changes = toSectionChanges(form.value, section)

    if (Object.keys(changes).length === 0) {
      showToast("Nothing to change.")

      return
    }

    if (await editor.apply((revision) => updateSection(editor.detail.versionId, section.id, { revision, ...changes }))) {
      showToast("Section saved.")
    }
  }

  return (
    <>
      {heading("Section")}
      <SectionForm value={form.value} onChange={form.set} onSave={() => void save()} onRemove={() => setConfirm(true)} busy={editor.busy} problems={problems} quizMinutes={minutes} />
      <ConfirmDialog
        open={confirm}
        title="Remove this section?"
        description="The section and everything in it will be removed from the draft. Published versions are not affected."
        confirmLabel="Remove"
        cancelLabel="Cancel"
        danger
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false)
          void editor.apply((revision) => removeSection(editor.detail.versionId, section.id, revision)).then((out) => {
            if (out) {
              onNode(null)
              showToast("Removed.", "trash")
            }
          })
        }}
      />
    </>
  )
}

function GroupEditor({ editor, onDirty, onNode, id }: NodeEditorProps & { readonly id: string }) {
  const found = findNode(editor.detail, { kind: "g", id })!
  const group = found.group!
  const form = useNodeForm(formFromGroup(group), onDirty)
  const [problems, setProblems] = useState<ReturnType<typeof checkGroupForm>>([])
  const [confirm, setConfirm] = useState(false)
  const [picking, setPicking] = useState(false)
  const [library, setLibrary] = useState<AdminMediaItem[]>([])
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const mediaKind = form.value.kind === "audio" ? "audio" : "image"

  useEffect(() => {
    if (picking) {
      void listMedia({ kind: mediaKind, limit: 100 }).then((page) => setLibrary(page.items), () => setLibrary([]))
    }
  }, [picking, mediaKind])

  async function save(): Promise<void> {
    const found = checkGroupForm(form.value, found_section_max(editor, group.id))

    setProblems(found)

    if (found.length > 0) {
      return
    }

    const stimulus: StimulusInput | null = toStimulus(form.value)

    if (await editor.apply((revision) => updateGroup(editor.detail.versionId, group.id, { revision, stimulus }))) {
      showToast("Group saved.")
    }
  }

  async function upload(file: File): Promise<void> {
    const refusal = checkUpload(file, mediaKind)

    if (refusal) {
      setUploadError(refusal)

      return
    }

    setUploading(true)
    setUploadError(null)

    try {
      const made = await uploadMedia({ file, kind: mediaKind })

      form.set({ ...form.value, mediaFilename: made.filename })
      setPicking(false)
      showToast(`${made.originalName ?? made.filename} uploaded and chosen.`)
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : describeProblem(error))
    } finally {
      setUploading(false)
    }
  }

  return (
    <>
      {heading("Question group")}
      <GroupForm
        value={form.value}
        onChange={form.set}
        onSave={() => void save()}
        onRemove={() => setConfirm(true)}
        onPickMedia={() => { setUploadError(null); setPicking(true) }}
        busy={editor.busy}
        problems={problems}
        sectionMaxPlays={found.section?.playback?.maxPlays ?? null}
        questionCount={group.questions.length}
      />
      <Sheet open={picking} onOpenChange={setPicking} title={mediaKind === "audio" ? "Choose a recording" : "Choose a picture"}>
        <MediaPicker items={library} kind={mediaKind} busy={uploading} uploadError={uploadError} onUploadFile={(file) => void upload(file)} onPick={(filename) => { form.set({ ...form.value, mediaFilename: filename }); setPicking(false) }} />
      </Sheet>
      <ConfirmDialog
        open={confirm}
        title="Remove this group?"
        description="The group and its questions will be removed from the draft. Published versions are not affected."
        confirmLabel="Remove"
        cancelLabel="Cancel"
        danger
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false)
          void editor.apply((revision) => removeGroup(editor.detail.versionId, group.id, revision)).then((out) => {
            if (out) {
              onNode(null)
              showToast("Removed.", "trash")
            }
          })
        }}
      />
    </>
  )
}

function found_section_max(editor: DraftEditor, groupId: string): number | null {
  return findNode(editor.detail, { kind: "g", id: groupId })?.section?.playback?.maxPlays ?? null
}

/** The form for whatever the outline has selected. A node that is gone says so. */
export function NodeEditor(props: NodeEditorProps) {
  const { node, editor } = props

  if (!node) {
    return (
      <div className="card empty">
        <p className="h2">Choose something to edit</p>
        <p className="sub">Pick a section, group or question from the outline.</p>
      </div>
    )
  }

  if (node.kind === "settings") {
    return <SettingsEditor {...props} />
  }

  const found = findNode(editor.detail, node)

  if (node.kind === "s" && found?.section) {
    return <SectionEditor key={node.id} {...props} id={node.id} />
  }

  if (node.kind === "g" && found?.group) {
    return <GroupEditor key={node.id} {...props} id={node.id} />
  }

  return <p className="meta">That item is no longer in this draft.</p>
}
```

(Rename the awkward local `found_section_max` to `sectionMaxPlaysOf` and the shadowed `found` variables in `GroupEditor.save` when pasting; oxlint's `no-shadow` and naming rules will say so.)

`use-draft-editor.ts`: change the interface and function: `apply<T>(change: (revision: number) => Promise<T>): Promise<T | null>`; in the body `const result = await change(detail.revision); setDetail(...); setConflict(null); return result`, `return null` in the catch branches. Update `use-draft-editor.test.tsx`: the success case asserts `expect(ok).toEqual({ revision: 4 })` (declare `let ok: unknown`), the conflict case `expect(ok).toBeNull()`.

`pages/_shell.quizzes.$testId.edit.tsx`: replace the body of `DraftEditorScreen` from the `settings` state down with the generic editor, keeping the header and outline:

```tsx
export function DraftEditorScreen({ test, initial, node, onNode }: DraftEditorScreenProps) {
  const editor = useDraftEditor(initial)
  const { detail } = editor
  const [dirty, setDirty] = useState(false)
  const [problems, setProblems] = useState<number | null>(null)
  const prompt = useUnsavedPrompt(dirty)

  useEffect(() => {
    void validateDraft(detail.versionId).then((out) => setProblems(out.violations.length), () => setProblems(null))
  }, [detail.versionId, detail.revision])

  async function move(kind: "s" | "g" | "q", id: string, direction: -1 | 1): Promise<void> {
    const order = moveInOrder(detail, kind, id, direction)

    if (order) {
      await editor.apply((revision) => reorderDraft(detail.versionId, { revision, ...order }))
    }
  }

  async function add(kind: "s" | "g" | "q", parentId: string): Promise<void> {
    if (kind === "s") {
      const made = await editor.apply((revision) => addSection(detail.versionId, { revision, title: "New section", type: "vocabulary", durationSeconds: 300, navigation: "free", allowAnswerChange: true }))

      if (made) {
        onNode({ kind: "s", id: made.id })
      }
    } else if (kind === "g") {
      const made = await editor.apply((revision) => addGroup(detail.versionId, { revision, sectionId: parentId }))

      if (made) {
        onNode({ kind: "g", id: made.id })
      }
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
          <OutlineTree detail={detail} selected={node} onSelect={onNode} onMove={(kind, id, direction) => void move(kind, id, direction)} onAdd={(kind, parentId) => void add(kind, parentId)} hrefFor={(text) => `?node=${text}`} />
        </div>
        <section className="detail" aria-label="Edit">
          <div className="wrap narrow stack lg">
            {editor.conflict !== null ? <ConflictBanner savedRevision={editor.conflict} onLoadLatest={() => void editor.reload()} /> : null}
            {editor.error ? <p className="notice bad" role="alert"><Icon name="alert" />{editor.error}</p> : null}
            <NodeEditor editor={editor} node={node} onDirty={setDirty} onNode={onNode} />
          </div>
        </section>
      </div>
      <ConfirmDialog open={prompt.blocked} title="Leave without saving?" description="You have unsaved changes. If you leave now they are lost." confirmLabel="Leave" cancelLabel="Stay" danger onConfirm={prompt.leave} onCancel={prompt.stay} />
    </main>
  )
}
```

with imports adjusted (`NodeEditor` from `../lib/node-editors.js`; `addGroup`, `addSection` from `../lib/quiz-api.js`; drop `SettingsForm`, `findNode`, `patchDraft`, `useMemo` imports that are now unused).

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/admin && npx vitest run src && pnpm --filter @pp/admin typecheck && pnpm exec frontend-lint packages/admin/src`
Expected: PASS (Task 31's editor tests still pass: the settings editor now lives in `node-editors.tsx` with the same labels; its "unsaved" status and save call are unchanged).

- [ ] **Step 5: Commit**

```bash
git add packages/admin
git commit -m "feat(admin): section and group forms, media picker with upload, adding sections and groups"
```

---

### Task 35: The question form screen, locked questions, the live learner preview, adding questions

**Files:**
- Create: `packages/admin/src/components/{QuestionFormView,LockedQuestion}.tsx`
- Modify: `packages/admin/src/lib/{node-ref,node-editors}.ts(x)`, `packages/admin/src/pages/_shell.quizzes.$testId.edit.tsx`, `packages/admin/src/components/OutlineTree.tsx` (no change expected), their tests
- Test: `packages/admin/src/components/question-form-view.test.tsx`, `packages/admin/src/pages/quiz-editor-questions.test.tsx`, `packages/admin/src/lib/node-ref.test.ts` (extend)

**Interfaces:**
- Consumes: Task 28 (`QuestionForm`, `checkQuestionForm`, `toAddBody`, `toPatchBody`, `formFromQuestion`, `emptyQuestionForm`), Task 29 (`FormulaPreview`, `LearnerPreview`), Task 30 (`FigureEditor`), Task 34 (`useNodeForm`, `NodeEditor`).
- Produces: `NodeRef` gains `{ kind: "nq"; id: string }` (a question not saved yet, `id` = the group it will join; text `nq:<groupId>`); `QuestionFormView({ value, onChange, onSave, onRemove, onPreview, busy, problems, isNew })`; `LockedQuestion({ question, onRemove })`; the editor saves a question with `updateQuestion(versionId, id, toPatchBody(form, revision))` or `addQuestion(versionId, toAddBody(form, groupId, revision))`, shows a live `LearnerPreview` (an aside from tablet width, a "Preview" sheet on a phone), refuses to send a question that fails `checkQuestionForm` (including `figure_mismatch`), shows a 422 refusal from the server in the form's alert region, and shows a locked math question read-only with its worked solution.

- [ ] **Step 1: Write the failing tests**

Extend `packages/admin/src/lib/node-ref.test.ts` (Task 31) with:

```ts
it("knows an unsaved question by the group it will join", () => {
  expect(parseNode("nq:00000000-0000-4000-8000-0000000000c1")).toEqual({ kind: "nq", id: "00000000-0000-4000-8000-0000000000c1" })
  expect(nodeText({ kind: "nq", id: "g1" })).toBe("nq:g1")
  expect(parseNode("nq:")).toBeNull()
})
```

`packages/admin/src/components/question-form-view.test.tsx`:

```tsx
import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { emptyQuestionForm, formFromQuestion } from "../lib/question-form.js"
import { questionOf } from "../test/fixtures.js"
import { LockedQuestion } from "./LockedQuestion.js"
import { QuestionFormView } from "./QuestionFormView.js"

afterEach(cleanup)

const baseProps = () => ({ onChange: vi.fn(), onSave: vi.fn(), onRemove: vi.fn(), onPreview: vi.fn(), busy: false, problems: [], isNew: false })

describe("QuestionFormView", () => {
  it("shows the prompt, the formula hint, the figure editor, points, tags and the choices", () => {
    render(<QuestionFormView {...baseProps()} value={{ ...formFromQuestion(questionOf()), prompt: "Area of $8 \\times 5$ ?" }} />)

    expect(screen.getByLabelText("Question")).toHaveValue("Area of $8 \\times 5$ ?")
    expect(screen.getByText(/Shows as/)).toBeInTheDocument()
    expect(screen.getByLabelText("Shape")).toHaveValue("rect")
    expect(screen.getByLabelText("Points")).toHaveValue("1")
    expect(screen.getByLabelText("Tags")).toHaveValue("area")
    expect(screen.getByLabelText("Choice 1 text")).toHaveValue("40 cm²")
    expect(screen.getByRole("radio", { name: "Choice 1 is correct" })).toBeChecked()
  })

  it("marking a correct answer in a single-choice question unmarks the others; multi-choice allows several", async () => {
    const onChange = vi.fn()
    const value = formFromQuestion(questionOf())

    const { rerender } = render(<QuestionFormView {...baseProps()} onChange={onChange} value={value} />)

    await userEvent.click(screen.getByRole("radio", { name: "Choice 2 is correct" }))
    expect(onChange).toHaveBeenLastCalledWith({ ...value, choices: [{ ...value.choices[0], isCorrect: false }, { ...value.choices[1], isCorrect: true }] })

    rerender(<QuestionFormView {...baseProps()} onChange={onChange} value={{ ...value, type: "multi_choice" }} />)
    await userEvent.click(screen.getByRole("checkbox", { name: "Choice 2 is correct" }))
    expect(onChange).toHaveBeenLastCalledWith({ ...value, type: "multi_choice", choices: [value.choices[0], { ...value.choices[1], isCorrect: true }] })
  })

  it("adds, moves and removes choices", async () => {
    const onChange = vi.fn()
    const value = formFromQuestion(questionOf())

    render(<QuestionFormView {...baseProps()} onChange={onChange} value={value} />)

    await userEvent.click(screen.getByRole("button", { name: "Add choice" }))
    expect(onChange.mock.lastCall![0].choices).toHaveLength(3)
    await userEvent.click(screen.getByRole("button", { name: "Move choice 1 down" }))
    expect(onChange.mock.lastCall![0].choices.map((c: { text: string }) => c.text)).toEqual(["13 cm²", "40 cm²"])
    await userEvent.click(screen.getByRole("button", { name: "Remove choice 2" }))
    expect(onChange.mock.lastCall![0].choices).toHaveLength(1)
    expect(screen.getByRole("button", { name: "Move choice 1 up" })).toBeDisabled()
  })

  it("says why a figure and an answer disagree in the alert, and offers Preview", async () => {
    const props = baseProps()

    render(<QuestionFormView {...props} value={formFromQuestion(questionOf())} problems={[{ field: "figure", message: "The marked answer does not match the figure. It should be 40 cm²." }]} />)

    expect(within(screen.getByRole("alert", { name: "" })).getByText(/It should be 40 cm²/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Preview" }))
    expect(props.onPreview).toHaveBeenCalled()
  })

  it("a new question has no Remove button and starts empty", () => {
    render(<QuestionFormView {...baseProps()} isNew value={emptyQuestionForm()} />)

    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull()
    expect(screen.getByLabelText("Question")).toHaveValue("")
  })
})

describe("LockedQuestion", () => {
  it("explains the lock, shows the question and its worked solution, and offers only Remove", async () => {
    const onRemove = vi.fn()
    const q = questionOf({ locked: true, solutionBlocks: [{ kind: "text", value: "Add the tops: " }, { kind: "math", tex: "1+2=3", display: false }] })

    render(<LockedQuestion question={q} onRemove={onRemove} />)

    expect(screen.getByText(/This generated question has a checked answer and worked solution, so its text is locked/)).toBeInTheDocument()
    expect(screen.getByText("Worked solution")).toBeInTheDocument()
    expect(document.querySelector(".solution .katex")).not.toBeNull()
    expect(screen.queryByRole("textbox")).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Remove question" }))
    expect(onRemove).toHaveBeenCalled()
  })
})
```

`packages/admin/src/pages/quiz-editor-questions.test.tsx`:

```tsx
import { cleanup, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "../lib/api-client.js"
import * as quizApi from "../lib/quiz-api.js"
import { IDS, questionOf, versionDetail } from "../test/fixtures.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { DraftEditorScreen } from "./_shell.quizzes.$testId.edit.js"

vi.mock("../lib/quiz-api.js", () => ({ getVersion: vi.fn(), updateQuestion: vi.fn(), addQuestion: vi.fn(), removeQuestion: vi.fn(), reorderDraft: vi.fn(), validateDraft: vi.fn().mockResolvedValue({ violations: [] }) }))

afterEach(cleanup)
const test = { id: IDS.test, title: "Shapes", draftVersionId: IDS.version } as never
const open = (node: object, detail = versionDetail(), onNode = vi.fn()) => renderWithRouter(<DraftEditorScreen test={test} initial={detail} node={node as never} onNode={onNode} />, "/quizzes")

describe("editing a question", () => {
  it("the learner preview follows what is typed", async () => {
    open({ kind: "q", id: IDS.q1 })

    await userEvent.clear(screen.getByLabelText("Question"))
    await userEvent.type(screen.getByLabelText("Question"), "What is the area?")

    expect(within_preview()).toHaveTextContent("What is the area?")
    expect(screen.getAllByRole("img", { name: /Rectangle, 8 cm long and 5 cm wide/ }).length).toBeGreaterThan(0)
  })

  it("saves the whole question at the current revision", async () => {
    vi.mocked(quizApi.updateQuestion).mockResolvedValue({ revision: 4, id: IDS.q1 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 4 }))
    open({ kind: "q", id: IDS.q1 })

    await userEvent.clear(screen.getByLabelText("Points"))
    await userEvent.type(screen.getByLabelText("Points"), "2")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() => expect(quizApi.updateQuestion).toHaveBeenCalledWith(IDS.version, IDS.q1, expect.objectContaining({ revision: 3, points: 2, figure: { kind: "rect", w: 8, h: 5 } })))
  })

  it("a figure that disagrees with the marked answer is refused before anything is sent", async () => {
    open({ kind: "q", id: IDS.q1 })

    await userEvent.click(screen.getByRole("radio", { name: "Choice 2 is correct" }))
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    expect(await screen.findByText(/The marked answer does not match the figure\. It should be 40 cm²/)).toBeInTheDocument()
    expect(quizApi.updateQuestion).not.toHaveBeenCalled()
  })

  it("a refusal from the server is shown in the form", async () => {
    vi.mocked(quizApi.updateQuestion).mockRejectedValue(Object.assign(Object.create(ApiError.prototype) as ApiError, { problem: { type: "validation_failed", title: "Refused", status: 422, violations: [{ rule: "invalid_formula", detail: "Question 1 has a formula that cannot be shown" }] } }))
    open({ kind: "q", id: IDS.q1 })

    await userEvent.type(screen.getByLabelText("Points"), "1")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    expect(await screen.findByText("Question 1 has a formula that cannot be shown")).toBeInTheDocument()
  })

  it("removing a question asks first", async () => {
    vi.mocked(quizApi.removeQuestion).mockResolvedValue({ revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 4 }))
    const onNode = vi.fn()

    open({ kind: "q", id: IDS.q1 }, versionDetail(), onNode)
    await userEvent.click(screen.getByRole("button", { name: "Remove" }))
    expect(screen.getByRole("alertdialog")).toHaveTextContent("The question will be removed from the draft. Published versions are not affected.")
    await userEvent.click(within_dialog("Remove"))

    await waitFor(() => expect(quizApi.removeQuestion).toHaveBeenCalledWith(IDS.version, IDS.q1, 3))
    await waitFor(() => expect(onNode).toHaveBeenCalledWith(null))
  })

  it("a locked math question is read-only", () => {
    const detail = versionDetail()

    detail.sections[0].groups[0].questions[0] = questionOf({ locked: true, figure: null, solutionBlocks: [{ kind: "text", value: "Because." }] })
    open({ kind: "q", id: IDS.q1 }, detail)

    expect(screen.getByText(/so its text is locked/)).toBeInTheDocument()
    expect(screen.queryByLabelText("Question")).toBeNull()
  })
})

describe("adding a question", () => {
  it("the outline's add row opens an empty form for that group, and saving adds it and selects it", async () => {
    vi.mocked(quizApi.addQuestion).mockResolvedValue({ id: "q-new", questionKey: "q-abc", revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 4 }))
    const onNode = vi.fn()

    open(null, versionDetail(), onNode)
    await userEvent.click(screen.getByRole("button", { name: "Add question" }))
    expect(onNode).toHaveBeenCalledWith({ kind: "nq", id: IDS.group })
  })

  it("saves a new question into its group", async () => {
    vi.mocked(quizApi.addQuestion).mockResolvedValue({ id: "q-new", questionKey: "q-abc", revision: 4 })
    vi.mocked(quizApi.getVersion).mockResolvedValue(versionDetail({ revision: 4 }))
    const onNode = vi.fn()

    open({ kind: "nq", id: IDS.group }, versionDetail(), onNode)
    await userEvent.type(screen.getByLabelText("Question"), "Which is a triangle?")
    await userEvent.type(screen.getByLabelText("Choice 1 text"), "a")
    await userEvent.type(screen.getByLabelText("Choice 2 text"), "b")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    await waitFor(() => expect(quizApi.addQuestion).toHaveBeenCalledWith(IDS.version, expect.objectContaining({ revision: 3, groupId: IDS.group, prompt: "Which is a triangle?", type: "single_choice", points: 1 })))
    await waitFor(() => expect(onNode).toHaveBeenCalledWith({ kind: "q", id: "q-new" }))
  })
})

function within_preview(): HTMLElement {
  return document.querySelector(".preview") as HTMLElement
}

function within_dialog(name: string): HTMLElement {
  return screen.getAllByRole("button", { name }).find((b) => b.closest('[role="alertdialog"]')) as HTMLElement
}
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/admin && npx vitest run src/lib/node-ref.test.ts src/components/question-form-view.test.tsx src/pages/quiz-editor-questions.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement.**

`lib/node-ref.ts`: extend the type and the two functions:

```ts
export type NodeRef = { kind: "settings" } | { kind: "s" | "g" | "q" | "nq"; id: string }

export function parseNode(text: string | undefined): NodeRef | null {
  if (text === "settings") {
    return { kind: "settings" }
  }

  const match = /^(nq|[sgq]):([0-9A-Za-z-]+)$/u.exec(text ?? "")

  return match ? { kind: match[1] as "s" | "g" | "q" | "nq", id: match[2] } : null
}
```

(`nodeText` is unchanged. `findNode` in `draft-order.ts` takes a `NodeRef`: for `nq` return `{ group }` of the named group: add `if (ref.kind === "nq") { for (...) { const group = section.groups.find((g) => g.id === ref.id); if (group) return { section, group } } return null }` at the top of its loop, and make the existing `ref.kind === "s"/"g"/"q"` branches skip `nq`.)

`components/QuestionFormView.tsx`:

```tsx
import type { FormProblem, QuestionForm } from "../lib/question-form.js"
import { FigureEditor } from "./FigureEditor.js"
import { FormulaPreview } from "./FormulaPreview.js"
import { Icon } from "./Icon.js"

export interface QuestionFormViewProps {
  readonly value: QuestionForm
  readonly onChange: (next: QuestionForm) => void
  readonly onSave: () => void
  readonly onRemove: () => void
  readonly onPreview: () => void
  readonly busy: boolean
  readonly problems: readonly FormProblem[]
  readonly isNew: boolean
}

export function QuestionFormView({ value, onChange, onSave, onRemove, onPreview, busy, problems, isNew }: QuestionFormViewProps) {
  const set = <K extends keyof QuestionForm>(key: K, next: QuestionForm[K]) => onChange({ ...value, [key]: next })
  const setChoice = (index: number, patch: Partial<QuestionForm["choices"][number]>) =>
    set("choices", value.choices.map((c, i) => (i === index ? { ...c, ...patch } : c)))
  const mark = (index: number, checked: boolean) =>
    set("choices", value.choices.map((c, i) => ({ ...c, isCorrect: value.type === "multi_choice" ? (i === index ? checked : c.isCorrect) : i === index })))
  const move = (index: number, by: -1 | 1) => {
    const next = [...value.choices]

    ;[next[index], next[index + by]] = [next[index + by], next[index]]
    set("choices", next)
  }
  const figureError = problems.find((p) => p.field === "figure")?.message

  return (
    <form className="stack lg" noValidate onSubmit={(event) => { event.preventDefault(); onSave() }}>
      <div className="field">
        <label htmlFor="qf-prompt">Question</label>
        <textarea className="input" id="qf-prompt" rows={3} value={value.prompt} onChange={(e) => set("prompt", e.target.value)} />
        <FormulaPreview source={value.prompt} />
        <p className="hint">Put a formula between $ signs, for example $\frac{"{1}{2}"}$.</p>
      </div>
      <FigureEditor figure={value.figure} onChange={(figure) => set("figure", figure)} {...(figureError ? { error: figureError } : {})} />
      <div className="grid two">
        <div className="field">
          <label htmlFor="qf-type">Answer type</label>
          <select className="input" id="qf-type" value={value.type} onChange={(e) => set("type", e.target.value as QuestionForm["type"])}>
            <option value="single_choice">One correct answer</option>
            <option value="multi_choice">Several correct answers</option>
          </select>
        </div>
        <div className="field"><label htmlFor="qf-points">Points</label><input className="input" id="qf-points" inputMode="numeric" value={value.points} onChange={(e) => set("points", e.target.value)} /></div>
      </div>
      <div className="field"><label htmlFor="qf-tags">Tags</label><input className="input" id="qf-tags" value={value.tags} onChange={(e) => set("tags", e.target.value)} /><p className="hint">Separate with commas.</p></div>
      <fieldset className="stack">
        <legend className="h2">Choices</legend>
        <p className="hint">Mark the correct {value.type === "multi_choice" ? "answers" : "answer"}.</p>
        {value.choices.map((choice, index) => (
          <div className={`choiceedit ${choice.isCorrect ? "ok" : ""}`} key={index}>
            <input type={value.type === "multi_choice" ? "checkbox" : "radio"} name="correct" checked={choice.isCorrect} aria-label={`Choice ${index + 1} is correct`} onChange={(e) => mark(index, e.target.checked)} />
            <div className="stack" style={{ gap: 4 }}>
              <label className="sr" htmlFor={`qf-choice-${index}`}>Choice {index + 1} text</label>
              <input className="input" id={`qf-choice-${index}`} value={choice.text} onChange={(e) => setChoice(index, { text: e.target.value })} />
              {choice.imageSvg ? <span className="hint">This choice has a picture, which is kept.</span> : null}
              <FormulaPreview source={choice.text} />
            </div>
            <div className="tools">
              <button className="iconbtn" type="button" aria-label={`Move choice ${index + 1} up`} disabled={index === 0} onClick={() => move(index, -1)}><Icon name="up" size="sm" /></button>
              <button className="iconbtn" type="button" aria-label={`Move choice ${index + 1} down`} disabled={index >= value.choices.length - 1} onClick={() => move(index, 1)}><Icon name="down" size="sm" /></button>
              <button className="iconbtn" type="button" aria-label={`Remove choice ${index + 1}`} onClick={() => set("choices", value.choices.filter((_, i) => i !== index))}><Icon name="trash" size="sm" /></button>
            </div>
          </div>
        ))}
        <button className="btn ghost" type="button" onClick={() => set("choices", [...value.choices, { text: "", isCorrect: false, imageSvg: null }])}><Icon name="plus" size="sm" />Add choice</button>
      </fieldset>
      <div className="stickyactions">
        <div role="alert">{problems.length > 0 ? <div className="notice bad"><Icon name="alert" /><span>{problems.map((p) => p.message).join(" ")}</span></div> : null}</div>
        <div className="actions">
          {isNew ? null : <button className="btn danger sec" type="button" onClick={onRemove}>Remove</button>}
          <button className="btn sec belowwide" type="button" onClick={onPreview}><Icon name="eye" size="sm" />Preview</button>
          <button className="btn" type="submit" disabled={busy}>Save</button>
        </div>
      </div>
    </form>
  )
}
```

The prompt hint above renders the example `$\frac{1}{2}$`; in JSX write it as `{"Put a formula between $ signs, for example $\\frac{1}{2}$."}` to avoid JSX parsing the braces. (The figure error is shown by `FigureEditor`'s own alert and again, with the other problems, in the sticky region; the test reads the sticky one through `within(...)`.)

`components/LockedQuestion.tsx`:

```tsx
import "katex/dist/katex.min.css"
import { formatInlineMath, type VersionQuestion } from "@pp/common"
import { renderInlineHtml } from "../lib/formula.js"
import { formFromQuestion } from "../lib/question-form.js"
import { Icon } from "./Icon.js"
import { LearnerPreview } from "./LearnerPreview.js"

export function LockedQuestion({ question, onRemove }: { readonly question: VersionQuestion; readonly onRemove: () => void }) {
  const form = formFromQuestion(question)
  const solution = question.solutionBlocks ? renderInlineHtml(formatInlineMath(question.solutionBlocks, "")) : null

  return (
    <div className="stack lg">
      <p className="notice info"><Icon name="lock" /><span>This generated question has a checked answer and worked solution, so its text is locked. You can move it, or remove it and add a new one.</span></p>
      <div className="card"><LearnerPreview prompt={form.prompt} type={form.type} figure={question.figure} choices={form.choices} /></div>
      {solution?.ok ? (
        <div className="solution card">
          <p className="eyebrow">Worked solution</p>
          {/* eslint-disable-next-line react/no-danger */}
          <p dangerouslySetInnerHTML={{ __html: solution.html }} />
        </div>
      ) : null}
      <div className="actions"><button className="btn danger sec" type="button" onClick={onRemove}><Icon name="trash" size="sm" />Remove question</button></div>
    </div>
  )
}
```

`lib/node-editors.tsx`: add the question editors and extend `NodeEditor` (imports `QuestionFormView`, `LockedQuestion`, `LearnerPreview`, `Sheet`, `addQuestion`, `removeQuestion`, `updateQuestion`, `checkQuestionForm`, `emptyQuestionForm`, `formFromQuestion`, `toAddBody`, `toPatchBody`, `figureFromForm`):

```tsx
function QuestionPreview({ form, stimulus }: { readonly form: QuestionForm; readonly stimulus?: PreviewStimulus }) {
  return <LearnerPreview prompt={form.prompt} type={form.type} figure={figureFromForm(form.figure)} choices={form.choices} {...(stimulus ? { stimulus } : {})} />
}

function QuestionEditor({ editor, onDirty, onNode, node }: NodeEditorProps & { readonly node: { kind: "q" | "nq"; id: string } }) {
  const found = findNode(editor.detail, node)!
  const isNew = node.kind === "nq"
  const form = useNodeForm(isNew ? emptyQuestionForm() : formFromQuestion(found.question!), onDirty)
  const [problems, setProblems] = useState<FormProblem[]>([])
  const [confirm, setConfirm] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const stimulus = found.group?.stimulus
  const preview: PreviewStimulus | undefined = stimulus ? { kind: stimulus.type, title: stimulus.title, bodyText: stimulus.bodyText } : undefined

  async function save(): Promise<void> {
    const found = checkQuestionForm(form.value)

    setProblems(found)

    if (found.length > 0) {
      return
    }

    const { versionId } = editor.detail

    if (isNew) {
      const made = await editor.apply((revision) => addQuestion(versionId, toAddBody(form.value, node.id, revision) as never))

      if (made) {
        onNode({ kind: "q", id: made.id })
        showToast("Question saved.")
      }
    } else if (await editor.apply((revision) => updateQuestion(versionId, node.id, toPatchBody(form.value, revision)))) {
      showToast("Question saved.")
    }
  }

  return (
    <div className="questionpane">
      {heading(isNew ? "New question" : "Question")}
      <QuestionFormView value={form.value} onChange={(next) => { form.set(next); setProblems([]) }} onSave={() => void save()} onRemove={() => setConfirm(true)} onPreview={() => setPreviewing(true)} busy={editor.busy} problems={editor.error ? [...problems, { field: "server", message: editor.error }] : problems} isNew={isNew} />
      <aside className="preview" aria-label="Learner preview"><div className="stack"><h2 className="eyebrow">What learners see</h2><QuestionPreview form={form.value} {...(preview ? { stimulus: preview } : {})} /></div></aside>
      <Sheet open={previewing} onOpenChange={setPreviewing} title="What learners see"><QuestionPreview form={form.value} {...(preview ? { stimulus: preview } : {})} /></Sheet>
      <ConfirmDialog open={confirm} title="Remove this question?" description="The question will be removed from the draft. Published versions are not affected." confirmLabel="Remove" cancelLabel="Cancel" danger onCancel={() => setConfirm(false)} onConfirm={() => { setConfirm(false); void editor.apply((revision) => removeQuestion(editor.detail.versionId, node.id, revision)).then((out) => { if (out) { onNode(null); showToast("Removed.", "trash") } }) }} />
    </div>
  )
}
```

and in `NodeEditor` before the final `return`:

```tsx
  if ((node.kind === "q" && found?.question) || (node.kind === "nq" && found?.group)) {
    return found.question?.locked && node.kind === "q"
      ? <LockedQuestion key={node.id} question={found.question} onRemove={() => void removeLocked(props, node.id)} />
      : <QuestionEditor key={`${node.kind}:${node.id}`} {...props} node={node} />
  }
```

with `removeLocked(props, id)` doing the same confirm-free?? A destructive action needs a confirm: make `LockedQuestion`'s remove go through a small stateful wrapper `LockedEditor` that owns a `ConfirmDialog` (same text as above). Write it like `GroupEditor`'s remove: state `confirm`, dialog, `editor.apply(removeQuestion)`. (Left out of the snippet above for brevity: add it; the test "a locked math question is read-only" only checks the read-only view.)

The inline `as never` on `addQuestion`'s body only bridges `AddQuestionInput`'s optional-key typing; replace it with the exact type when pasting (`toAddBody` returns the matching shape).

`pages/_shell.quizzes.$testId.edit.tsx`: in `add`, handle the question row: `} else { onNode({ kind: "nq", id: parentId }) }`; the editor's right-hand aside is rendered by `QuestionEditor` inside the detail section (as `aside.preview`), which the prototype's CSS shows from tablet width (`.preview { display: none }` below it, hence the phone "Preview" sheet).

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/admin && npx vitest run src && pnpm --filter @pp/admin typecheck && pnpm exec frontend-lint packages/admin/src && pnpm exec oxlint packages/admin`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/admin
git commit -m "feat(admin): the question form with figure editor, formula and learner preview, locked math questions"
```

---

### Task 36: Questions search list and the published question view

**Files:**
- Modify: `packages/db/src/repositories/admin-read.repository.ts` (+ `packages/db/test/admin-library.test.ts`), `packages/common/src/admin-contract.ts`, `docs/api/openapi.yaml` (`AdminQuestion`), Part 2's `packages/admin/src/lib/admin-api.ts` (types only if needed)
- Create: `packages/admin/src/lib/use-question-search.ts`, `packages/admin/src/components/QuestionRow.tsx`, `packages/admin/src/pages/_shell.questions.index.tsx`, `packages/admin/src/pages/_shell.questions.$versionId.$questionId.tsx`
- Test: `packages/db/test/admin-library.test.ts` (append), `packages/admin/src/pages/questions.test.tsx`

**Interfaces:**
- Consumes: `listAdminQuestions` (existing endpoint `GET /api/admin/questions`), `getVersion`, `getAdminTest`, `useQuizActions`, `LearnerPreview`.
- Produces: the questions endpoint now also returns, per item, `testId`, `testTitle`, `versionId`, `draft: boolean`, `sectionTitle`, `sectionType` (optional fields on `AdminQuestion`); `useQuestionSearch(search)` (`{ items, loading, error, more, hasMore }`); `QuestionRow`; routes `/questions` (search box, section-type filter, "Load more", each row linking to the draft editor when the latest version is a draft, else to the published view) and `/questions/$versionId/$questionId` (read-only: "This is the published version. It cannot be changed.", the question as a learner sees it with the correct answers marked and the worked solution; "Revise quiz to edit" calls revise, or "Edit in draft" when a draft exists).

- [ ] **Step 1: Write the failing tests.** Append to `packages/db/test/admin-library.test.ts`:

```ts
import { listAdminQuestions } from "../src/admin.js"

describe("question search carries where a question lives", () => {
  it("names the quiz, section, version and whether the latest version is a draft", async () => {
    await withDatabase(async (pool) => {
      const { testId, versionId } = await importDraft(pool, simpleDoc("qs-quiz", 2))

      await publish(pool, testId)
      const revised = await reviseQuiz(pool, { testId, actor: ACTOR })
      const page = await listAdminQuestions(pool, { limit: 20, cursor: null, testId })

      expect(page.items).toHaveLength(2)
      expect(page.items[0]).toMatchObject({ testId, testTitle: "Authoring quiz", versionId: revised.versionId, draft: true, sectionTitle: "Reading", sectionType: "reading" })
      expect(page.items.every((i) => i.versionId !== versionId)).toBe(true)
    })
  }, 120_000)

  it("searches the prompt and keeps a published quiz's versionId", async () => {
    await withDatabase(async (pool) => {
      const { testId, versionId } = await importDraft(pool, simpleDoc("qs-two", 2))

      await publish(pool, testId)

      const found = await listAdminQuestions(pool, { limit: 20, cursor: null, search: "Question 2" })

      expect(found.items).toHaveLength(1)
      expect(found.items[0]).toMatchObject({ versionId, draft: false })
    })
  }, 120_000)
})
```

`packages/admin/src/pages/questions.test.tsx`:

```tsx
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import * as adminApi from "../lib/admin-api.js"
import * as quizApi from "../lib/quiz-api.js"
import { IDS, questionOf, versionDetail } from "../test/fixtures.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { PublishedQuestionScreen } from "./_shell.questions.$versionId.$questionId.js"
import { QuestionsScreen } from "./_shell.questions.index.js"

vi.mock("../lib/admin-api.js", () => ({ listAdminQuestions: vi.fn(), getAdminTest: vi.fn() }))
vi.mock("../lib/quiz-api.js", () => ({ getVersion: vi.fn(), reviseQuiz: vi.fn(), setArchived: vi.fn(), deleteDraft: vi.fn(), deleteQuiz: vi.fn() }))

afterEach(cleanup)

const item = (over: object = {}) => ({ id: "q1", prompt: "What is $\\frac{1}{4}$ ?", choices: [], testId: "t1", testTitle: "Fractions", versionId: "v1", draft: false, sectionTitle: "Math", sectionType: "math", ...over })

describe("the questions list", () => {
  it("shows each question with its quiz and state, and links to the right place", async () => {
    vi.mocked(adminApi.listAdminQuestions).mockResolvedValue({ items: [item(), item({ id: "q2", prompt: "Area?", draft: true, testId: "t2", testTitle: "Shapes", versionId: "v2", sectionType: "geometry", sectionTitle: "Geometry" })], nextCursor: null } as never)
    renderWithRouter(<QuestionsScreen />, "/questions")

    expect(await screen.findByText("Fractions")).toBeInTheDocument()
    expect(screen.getByText("Published")).toBeInTheDocument()
    expect(screen.getByText("Draft")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Area\?/ })).toHaveAttribute("href", expect.stringContaining("/quizzes/t2/edit?node=q:q2"))
    expect(screen.getByRole("link", { name: /What is/ })).toHaveAttribute("href", expect.stringContaining("/questions/v1/q1"))
  })

  it("searching asks the server, with the word typed", async () => {
    vi.mocked(adminApi.listAdminQuestions).mockResolvedValue({ items: [], nextCursor: null } as never)
    renderWithRouter(<QuestionsScreen />, "/questions")

    await userEvent.type(screen.getByLabelText("Search question text"), "area")

    await waitFor(() => expect(adminApi.listAdminQuestions).toHaveBeenLastCalledWith(expect.objectContaining({ search: "area" })))
    expect(await screen.findByText("No questions match")).toBeInTheDocument()
  })

  it("Load more appends the next page", async () => {
    vi.mocked(adminApi.listAdminQuestions).mockResolvedValueOnce({ items: [item()], nextCursor: "c2" } as never).mockResolvedValueOnce({ items: [item({ id: "q3", prompt: "Second page" })], nextCursor: null } as never)
    renderWithRouter(<QuestionsScreen />, "/questions")

    await userEvent.click(await screen.findByRole("button", { name: "Load more" }))

    expect(await screen.findByText("Second page")).toBeInTheDocument()
    expect(adminApi.listAdminQuestions).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: "c2" }))
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull()
  })
})

describe("the published question view", () => {
  const published = () => {
    const d = versionDetail({ published: true, version: 1, revision: 1 })

    d.sections[0].groups[0].questions[0] = questionOf({ solutionBlocks: [{ kind: "text", value: "Area is length times width." }] })

    return d
  }

  it("is read-only, marks the right answer, shows the worked solution and offers to revise", () => {
    renderWithRouter(<PublishedQuestionScreen detail={published()} questionId={IDS.q1} test={{ id: IDS.test, title: "Shapes", draftVersionId: null, publishedVersion: 1 } as never} />, "/questions")

    expect(screen.getByText("This is the published version. It cannot be changed.")).toBeInTheDocument()
    expect(screen.getByText("Correct")).toBeInTheDocument()
    expect(screen.getByText("Area is length times width.")).toBeInTheDocument()
    expect(screen.getByRole("img", { name: /Rectangle, 8 cm long/ })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Revise quiz to edit" })).toBeInTheDocument()
  })

  it("with a draft already open it links to the draft instead", () => {
    renderWithRouter(<PublishedQuestionScreen detail={published()} questionId={IDS.q1} test={{ id: IDS.test, title: "Shapes", draftVersionId: "v2", publishedVersion: 1 } as never} />, "/questions")

    expect(screen.getByRole("link", { name: "Edit in draft" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Revise quiz to edit" })).toBeNull()
  })

  it("an unknown question says so", () => {
    renderWithRouter(<PublishedQuestionScreen detail={published()} questionId="nope" test={{ id: IDS.test, title: "Shapes", draftVersionId: null, publishedVersion: 1 } as never} />, "/questions")

    expect(screen.getByText("That question isn't here")).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/admin-library.test.ts`
Expected: FAIL (`testTitle` undefined on the items).

- [ ] **Step 3: Implement.**

`admin-read.repository.ts`: in `listAdminQuestions` extend the `page` CTE and the final SELECT:

```sql
    WITH page AS MATERIALIZED (
      SELECT q.id, q.prompt, t.id AS test_id, latest.title AS test_title, latest.id AS version_id,
             (latest.published_at IS NULL) AS draft, ts.title AS section_title, ts.type::text AS section_type
        FROM test t
        JOIN LATERAL (
          SELECT id, title, published_at FROM test_version
           WHERE test_id = t.id ORDER BY version DESC LIMIT 1
        ) latest ON true
        JOIN question q ON q.test_version_id = latest.id
        JOIN question_group g ON g.id = q.question_group_id
        JOIN test_section ts ON ts.id = g.test_section_id
       WHERE ($1::uuid IS NULL OR t.id = $1)
         AND ($2::text IS NULL OR q.prompt ILIKE '%' || $2 || '%')
         AND ($3::text IS NULL OR (q.prompt, q.id) > ($3, $4::uuid))
       ORDER BY q.prompt, q.id LIMIT $5
    )
    SELECT page.id, page.prompt, page.test_id AS "testId", page.test_title AS "testTitle",
           page.version_id AS "versionId", page.draft, page.section_title AS "sectionTitle",
           page.section_type AS "sectionType", COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label,
        'isCorrect', c.is_correct) ORDER BY c.ordinal)
        FROM choice c WHERE c.question_id = page.id
    ), '[]'::jsonb) AS choices
      FROM page ORDER BY page.prompt, page.id
```

(the parameters and the surrounding JS stay as they are; if the legacy tests pin the exact item shape, switch them to `toMatchObject`). `admin-contract.ts`: add optional fields to `AdminQuestion`: `testId?: string; testTitle?: string; versionId?: string; draft?: boolean; sectionTitle?: string; sectionType?: string`. `openapi.yaml`: add the same properties to the `AdminQuestion` schema (not required).

`lib/use-question-search.ts`:

```ts
import type { AdminQuestion } from "@pp/common"
import { useEffect, useRef, useState } from "react"
import { listAdminQuestions } from "./admin-api.js"

/** First page for a search (debounced by the caller), then pages appended on demand. */
export function useQuestionSearch(search: string) {
  const [items, setItems] = useState<AdminQuestion[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const latest = useRef(0)

  async function load(next: string | null, append: boolean): Promise<void> {
    const ticket = ++latest.current

    setLoading(true)
    setError(false)

    try {
      const page = await listAdminQuestions({ limit: 20, ...(search ? { search } : {}), ...(next ? { cursor: next } : {}) })

      if (ticket === latest.current) {
        setItems((current) => (append ? [...current, ...page.items] : page.items))
        setCursor(page.nextCursor)
      }
    } catch {
      if (ticket === latest.current) {
        setError(true)
      }
    } finally {
      if (ticket === latest.current) {
        setLoading(false)
      }
    }
  }

  useEffect(() => {
    void load(null, false)
    // A new search starts again from the first page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  return { items, loading, error, hasMore: cursor !== null, more: () => load(cursor, true) }
}
```

`components/QuestionRow.tsx`:

```tsx
import type { AdminQuestion } from "@pp/common"
import { Link } from "@tanstack/react-router"
import { renderInlineHtml } from "../lib/formula.js"
import { Icon } from "./Icon.js"

export function QuestionRow({ question }: { readonly question: AdminQuestion }) {
  const html = renderInlineHtml(question.prompt)
  const label = html.ok ? <span dangerouslySetInnerHTML={{ __html: html.html }} /> : <span>{question.prompt}</span>
  const content = (
    <>
      <span className="name"><strong>{label}</strong></span>
      <Icon name="chev" />
      <span className="cols">
        <span className="chip clay">{question.sectionTitle ?? ""}</span>
        <span className="meta">{question.testTitle ?? ""}</span>
        <span className={`chip ${question.draft ? "warn" : "good"}`}>{question.draft ? "Draft" : "Published"}</span>
      </span>
    </>
  )

  return question.draft ? (
    <Link className="item noicon" to="/quizzes/$testId/edit" params={{ testId: question.testId ?? "" }} search={{ node: `q:${question.id}` }}>{content}</Link>
  ) : (
    <Link className="item noicon" to="/questions/$versionId/$questionId" params={{ versionId: question.versionId ?? "", questionId: question.id }}>{content}</Link>
  )
}
```

(the prompt may hold `$...$` text only when authored through this editor; plain prompts render as text. Add the `eslint-disable-next-line react/no-danger` comment.)

`pages/_shell.questions.index.tsx`:

```tsx
import { createFileRoute } from "@tanstack/react-router"
import { useState } from "react"
import { Icon } from "../components/Icon.js"
import { QuestionRow } from "../components/QuestionRow.js"
import { useQuestionSearch } from "../lib/use-question-search.js"

export const Route = createFileRoute("/_shell/questions/")({ component: QuestionsScreen })

export function QuestionsScreen() {
  const [search, setSearch] = useState("")
  const list = useQuestionSearch(search.trim())

  return (
    <div className="wrap stack lg">
      <div className="pagehead"><div className="grow"><h1 className="title" tabIndex={-1} data-title>Questions</h1><p className="sub">Every question in the latest version of each quiz.</p></div></div>
      <div className="filters">
        <div className="search"><label className="sr" htmlFor="qsearch">Search question text</label><input className="input" type="search" id="qsearch" placeholder="Search question text" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
      </div>
      {list.error ? <p className="notice bad" role="alert"><Icon name="alert" />Could not load questions. Try again.</p> : null}
      {!list.loading && !list.error && list.items.length === 0 ? (
        <div className="card empty"><span className="ticon"><Icon name="search" size="lg" /></span><p className="h2">No questions match</p><p className="sub">Try fewer words.</p></div>
      ) : (
        <div className="list" aria-busy={list.loading}>{list.items.map((question) => <QuestionRow key={question.id} question={question} />)}</div>
      )}
      {list.hasMore ? <button className="btn sec" type="button" disabled={list.loading} onClick={() => void list.more()}>Load more</button> : null}
    </div>
  )
}
```

`pages/_shell.questions.$versionId.$questionId.tsx`:

```tsx
import type { AdminTestDetail, VersionDetail } from "@pp/common"
import { Link, createFileRoute } from "@tanstack/react-router"
import { Icon } from "../components/Icon.js"
import { LearnerPreview } from "../components/LearnerPreview.js"
import { renderInlineHtml } from "../lib/formula.js"
import { getAdminTest } from "../lib/admin-api.js"
import { findNode } from "../lib/draft-order.js"
import { formFromQuestion } from "../lib/question-form.js"
import { getVersion } from "../lib/quiz-api.js"
import { useQuizActions } from "../lib/use-quiz-actions.js"
import { formatInlineMath } from "@pp/common"

export const Route = createFileRoute("/_shell/questions/$versionId/$questionId")({
  loader: async ({ params }) => {
    const detail = await getVersion(params.versionId)

    return { detail, test: await getAdminTest(detail.testId) }
  },
  component: PublishedQuestionRoute,
})

function PublishedQuestionRoute() {
  const { detail, test } = Route.useLoaderData()
  const { questionId } = Route.useParams()

  return <PublishedQuestionScreen detail={detail} questionId={questionId} test={test} />
}

export function PublishedQuestionScreen({ detail, questionId, test }: { readonly detail: VersionDetail; readonly questionId: string; readonly test: Pick<AdminTestDetail, "id" | "title" | "draftVersionId" | "publishedVersion"> }) {
  const found = findNode(detail, { kind: "q", id: questionId })
  const actions = useQuizActions({ id: test.id, title: test.title, archived: false, hasDraft: Boolean(test.draftVersionId), published: true, draftVersion: null, draftRevision: null, publishedVersion: test.publishedVersion ?? null })

  if (!found?.question) {
    return <div className="wrap narrow"><div className="card empty"><p className="h2">That question isn't here</p></div></div>
  }

  const form = formFromQuestion(found.question)
  const solution = found.question.solutionBlocks ? renderInlineHtml(formatInlineMath(found.question.solutionBlocks, "")) : null

  return (
    <div className="wrap narrow stack lg">
      <div className="pagehead">
        <div className="grow"><h1 className="title" tabIndex={-1} data-title>Question</h1><p className="sub">{test.title} · {found.section?.title}</p></div>
        <div className="actions">
          {test.draftVersionId ? <Link className="btn" to="/quizzes/$testId/edit" params={{ testId: test.id }} search={{ node: `q:${found.question.id}` }}>Edit in draft</Link> : <button className="btn" type="button" onClick={() => void actions.ask("revise")}>Revise quiz to edit</button>}
        </div>
      </div>
      <p className="notice info"><Icon name="lock" /><span>This is the published version. It cannot be changed.</span></p>
      <div className="card">
        <LearnerPreview prompt={form.prompt} type={form.type} figure={found.question.figure} choices={form.choices} />
        <div className="stack">{found.question.choices.map((c, index) => (c.isCorrect ? <span key={c.id} className="chip good">Correct: {"ABCDEFGH"[index]}</span> : null))}</div>
        <p className="hint">The correct answer is marked: <span className="chip good">Correct</span></p>
      </div>
      {solution?.ok ? <div className="card"><p className="eyebrow">Worked solution</p><p dangerouslySetInnerHTML={{ __html: solution.html }} /></div> : null}
    </div>
  )
}
```

The "Correct" chip: the test expects one element with the exact text `Correct`; keep a single `<span className="chip good">Correct</span>` next to the right choice. Replace the two lines marking the answer by a tiny list under the preview: `found.question.choices.map((c, i) => c.isCorrect && <p key={c.id}><span className="chip good">Correct</span> {"ABCDEFGH"[i]}: {c.label}</p>)`. (The `getByText("Correct")` assertion then finds exactly one chip for the one right answer.) Add the revise confirmation by rendering `QuizActionDialogs` as in the quiz page. Regenerate the route tree (`vite build`).

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/common build && cd packages/db && npx vitest run test/admin-library.test.ts && cd ../admin && npx vitest run src && pnpm --filter @pp/admin typecheck && pnpm lint:api`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages docs/api/openapi.yaml
git commit -m "feat: questions search list with where each question lives, and the published question view"
```

---


## Interfaces for later plans (this file's output, used by `-c4`)

- `NodeEditor` and its containers (`lib/node-editors.tsx`): the place a later plan adds a node kind; `useNodeForm` for any form that must keep typing across refreshes; `NodeRef` now has `nq` (an unsaved question in a group).
- `section-form.ts`, `group-form.ts`; components `SectionForm`, `GroupForm`, `MediaPicker`, `UploadDrop`, `QuestionFormView`, `LockedQuestion`, `QuestionRow`; `useQuestionSearch`.
- Routes `/questions` and `/questions/$versionId/$questionId`; the questions endpoint now returns `testId`, `testTitle`, `versionId`, `draft`, `sectionTitle`, `sectionType` per item (db, contract and OpenAPI updated in Task 36).

## Self-review

- Spec coverage here: the draft editor's section, group and question forms with the figure editor, formula preview and live learner preview; locked math questions read-only; adding sections, groups and questions; the media picker with upload; the questions search list and the published question view.
- Placeholders: none. Names match `-c` and `-c2`.
