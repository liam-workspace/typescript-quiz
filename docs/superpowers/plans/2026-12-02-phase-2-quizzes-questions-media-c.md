# Phase 2 (c): Quizzes, Questions and Media, the Admin App: Clients, Form Model, Previews and Figure Editor

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lay the admin app's authoring foundations: the API clients, problem reading, the question form model with its checks, the formula and learner previews, and the figure editor with live preview and text alternative.

**Architecture:** Pure libraries (`question-form`, `quiz-api`, `media-api`, `problem`) carry the rules and are tested without a browser; stateless components render them. The form model is the only place that turns what the author typed (formulas between `$` signs, sizes as text) into the API's bodies, and it runs the same figure-versus-answer check as the server before anything is sent.

**Tech Stack:** React 19, KaTeX, `@pp/common`, Vitest 4 with Testing Library and user-event. No Docker needed: `cd packages/admin && npx vitest run src/...`. Read Part 2's "Interfaces" section (`2026-12-02-phase-1b-part-2-admin-ui-kit-and-screens.md`) first: the admin app's later files use `ConfirmDialog`, `ConflictBanner`, `Sheet`, `getAdminTest`, `formatDay` and `plural` from it and say where to adapt call sites if names differ.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 2: Lifecycle, Draft editing, Concurrency, Publication checks, API, Media upload, Surfaces, Geometry figures, Data; Errors and audit; Testing). Earlier plans, executed before this one: `2026-12-02-phase-1-security-and-admin-mcp.md` (token policy, guards, `AuditActor`/`insertAdminAudit`, `GET /api/admin/me`, MCP read tools and `defineTool`), `2026-12-02-phase-1b-admin-app-split.md` (`packages/admin` shell and API client) and `2026-12-02-phase-1b-part-2-admin-ui-kit-and-screens.md` (UI kit, quizzes/results/learners screens; read its "Interfaces" section first).

**This plan is split by layer into ordered files** (task numbers are continuous, execute in this order):
  - `2026-12-02-phase-2-quizzes-questions-media-a.md`: Tasks 1-3, the shared figure renderer, interchange schema and draft contract in `@pp/common`
  - `2026-12-02-phase-2-quizzes-questions-media-a2.md`: Tasks 4-8, migration 1018 and the database core: lock and revision, version read, create, archive, delete, revise
  - `2026-12-02-phase-2-quizzes-questions-media-a3.md`: Tasks 9-11, draft editing in the database: settings, sections, groups, questions, reorder
  - `2026-12-02-phase-2-quizzes-questions-media-a4.md`: Tasks 12-15, validation and publish by revision, admin reads, media upload tickets, archived-quiz rules
  - `2026-12-02-phase-2-quizzes-questions-media-a5.md`: Tasks 16-18, the HTTP API: lifecycle, draft content, media library and upload tickets
  - `2026-12-02-phase-2-quizzes-questions-media-a6.md`: Tasks 19-21, audit completeness, OpenAPI and the learner app (geometry and figures)
  - `2026-12-02-phase-2-quizzes-questions-media-b.md`: Tasks 22-26, the MCP write tools
  - `2026-12-02-phase-2-quizzes-questions-media-c.md`: Tasks 27-30, the admin app foundations: API clients, form model, previews, figure editor (this file)
  - `2026-12-02-phase-2-quizzes-questions-media-c2.md`: Tasks 31-33, the admin app: editor shell, create/import/export, quiz page and publish
  - `2026-12-02-phase-2-quizzes-questions-media-c3.md`: Tasks 34-36, the admin app: section, group and question forms, questions list
  - `2026-12-02-phase-2-quizzes-questions-media-c4.md`: Tasks 37-39, the admin app: media, the browser upload page, nav and the final gate

**Earlier file:** `2026-12-02-phase-2-quizzes-questions-media-b.md` (must be executed first; its "Interfaces for later plans" lists what this file consumes). **This file is continued by `2026-12-02-phase-2-quizzes-questions-media-c2.md`.**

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

1. An id with a slash, a dot-dot or a question mark can never change the path an admin call goes to: every id is URL-encoded. Task 27 (`encodes ids`).
2. The API client keeps `revision`, `violations` and `issues` from a problem body, so a conflict and a refusal can be explained. Task 27.
3. A question whose marked answer disagrees with its figure, or whose figure sizes are wrong, is refused with the reason before any request is sent. Task 28.
4. Unreadable formulas (an unclosed `$`, an empty pair, an unsafe command) say what is wrong instead of rendering blank, and an unreadable preview never throws. Task 29.
5. A figure whose sizes do not describe a figure (zero, negative, a triangle at 180, an empty field) shows the hint, not a wrong drawing. Task 30.

## File structure

- `packages/admin/src/lib`: create `problem.ts`, `quiz-api.ts`, `media-api.ts`, `question-form.ts`, `formula.ts` (+ tests).
- `packages/admin/src/components`: create `FigureView`, `FormulaPreview`, `LearnerPreview`, `FigureEditor` (+ tests); modify `Icon.tsx`.
- `packages/admin/src/test`: create `fixtures.ts`; modify `renderWithRouter.tsx`.

---

### Task 27: Admin API clients, problem reading, icons, fixtures

**Files:**
- Create: `packages/admin/src/lib/{problem,quiz-api,media-api}.ts`, `packages/admin/src/test/fixtures.ts`
- Modify: `packages/admin/src/components/Icon.tsx`, `packages/admin/src/test/renderWithRouter.tsx`
- Test: `packages/admin/src/lib/{problem,quiz-api,media-api}.test.ts`

**Interfaces:**
- Consumes: Phase 1b `apiFetch<T>(path, init?)` (path without `/api`), `authedFetch()`, `ApiError` (`.problem`) from `lib/api-client.ts`; Part 2's `@pp/common` alias and `lib/admin-api.ts` (`getAdminTest(testId): Promise<AdminTestDetail>`, `listAdminTests`); the contracts from `@pp/common` (part a).
- Produces:
  - `problemOf(error): ProblemInfo | null` with `ProblemInfo { type; title; status; revision?; violations?: DraftViolation[]; issues?: Array<{ message: string }> }`; `isDraftChanged(error): boolean`; `describeProblem(error): string` (violation details, else issue messages, else the title, else "Something went wrong. Try again.").
  - `lib/quiz-api.ts`: `createQuiz`, `importQuiz`, `exportQuiz`, `getVersion`, `reviseQuiz`, `deleteDraft`, `deleteQuiz`, `setArchived`, `patchDraft`, `addSection`, `updateSection`, `removeSection`, `addGroup`, `updateGroup`, `removeGroup`, `addQuestion`, `updateQuestion`, `removeQuestion`, `reorderDraft`, `validateDraft`, `publishQuiz` (signatures in Step 3).
  - `lib/media-api.ts`: `listMedia(query)`, `previewUrl(id)`, `getUploadTicket(id)`, `uploadMedia({ file, kind, ticketId? })`, `kindOfFile(file)`, `checkUpload(file, expectedKind?)`, `UploadFailure`, `MAX_UPLOAD_BYTES`.
  - Icons `plus`, `up`, `down`, `pen`, `eye`, `trash`, `copy`, `archive`, `image`, `headphones`, `list`, `shapes`, `upload`, `download`, `play`, `pause`, `cal`; test router paths for every screen this plan adds; `test/fixtures.ts`: `versionDetail(over?)`, `questionOf(over?)`.

- [ ] **Step 1: Write the failing tests**

`packages/admin/src/lib/problem.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import { ApiError } from "./api-client.js"
import { describeProblem, isDraftChanged, problemOf } from "./problem.js"

const apiError = (problem: unknown) => Object.assign(Object.create(ApiError.prototype) as ApiError, { problem })

describe("problemOf", () => {
  it("reads the type, the current revision and the violations", () => {
    const error = apiError({
      type: "draft_changed", title: "The draft changed since you read it.", status: 409, revision: 7,
      violations: [{ rule: "no_sections", detail: "The quiz has no sections" }],
    })

    expect(problemOf(error)).toMatchObject({ type: "draft_changed", revision: 7, violations: [{ rule: "no_sections" }] })
    expect(isDraftChanged(error)).toBe(true)
  })

  it("is null for anything that is not an API problem", () => {
    expect(problemOf(new Error("x"))).toBeNull()
    expect(problemOf(apiError(undefined))).toBeNull()
    expect(isDraftChanged(new Error("x"))).toBe(false)
  })

  it("describes the most specific thing it has", () => {
    expect(describeProblem(apiError({ type: "validation_failed", title: "Refused", status: 422, violations: [{ rule: "figure_mismatch", detail: "It should be 40 cm²." }, { rule: "invalid_formula", detail: "Bad formula" }] }))).toBe("It should be 40 cm². Bad formula")
    expect(describeProblem(apiError({ type: "invalid_draft_group", title: "Bad group", status: 400, issues: [{ message: "an audio stimulus needs mediaFilename" }] }))).toBe("an audio stimulus needs mediaFilename")
    expect(describeProblem(apiError({ type: "slug_taken", title: "A quiz with this slug already exists.", status: 409 }))).toBe("A quiz with this slug already exists.")
    expect(describeProblem(new Error("boom"))).toBe("Something went wrong. Try again.")
  })
})
```

`packages/admin/src/lib/quiz-api.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest"
import * as client from "./api-client.js"
import * as api from "./quiz-api.js"

vi.mock("./api-client.js", () => ({ apiFetch: vi.fn().mockResolvedValue({ revision: 2 }), ApiError: class {} }))

const fetchMock = vi.mocked(client.apiFetch)
const V = "00000000-0000-4000-8000-0000000000a1"

function lastCall() {
  const [path, init] = fetchMock.mock.calls.at(-1)!

  return { path, method: init?.method ?? "GET", body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) }
}

describe("quiz api", () => {
  beforeEach(() => fetchMock.mockClear())

  it.each([
    ["createQuiz", () => api.createQuiz({ title: "T" }), "/admin/tests", "POST", { title: "T" }],
    ["importQuiz", () => api.importQuiz({ title: "A" } as never), "/admin/tests/import", "POST", { title: "A" }],
    ["reviseQuiz", () => api.reviseQuiz("t1"), "/admin/tests/t1/draft", "POST", undefined],
    ["deleteDraft", () => api.deleteDraft("t1", 4), "/admin/tests/t1/draft?revision=4", "DELETE", undefined],
    ["deleteQuiz", () => api.deleteQuiz("t1"), "/admin/tests/t1", "DELETE", undefined],
    ["archive", () => api.setArchived("t1", true), "/admin/tests/t1/archive", "PUT", undefined],
    ["unarchive", () => api.setArchived("t1", false), "/admin/tests/t1/archive", "DELETE", undefined],
    ["patchDraft", () => api.patchDraft(V, { revision: 1, title: "N" }), `/admin/drafts/${V}`, "PATCH", { revision: 1, title: "N" }],
    ["addSection", () => api.addSection(V, { revision: 1, title: "S", type: "geometry", durationSeconds: 60, navigation: "free", allowAnswerChange: true }), `/admin/drafts/${V}/sections`, "POST", expect.objectContaining({ type: "geometry" })],
    ["updateSection", () => api.updateSection(V, "s1", { revision: 2, title: "R" }), `/admin/drafts/${V}/sections/s1`, "PATCH", { revision: 2, title: "R" }],
    ["removeSection", () => api.removeSection(V, "s1", 2), `/admin/drafts/${V}/sections/s1?revision=2`, "DELETE", undefined],
    ["addGroup", () => api.addGroup(V, { revision: 2, sectionId: "s1" }), `/admin/drafts/${V}/groups`, "POST", { revision: 2, sectionId: "s1" }],
    ["updateGroup", () => api.updateGroup(V, "g1", { revision: 3, stimulus: null }), `/admin/drafts/${V}/groups/g1`, "PATCH", { revision: 3, stimulus: null }],
    ["removeGroup", () => api.removeGroup(V, "g1", 3), `/admin/drafts/${V}/groups/g1?revision=3`, "DELETE", undefined],
    ["updateQuestion", () => api.updateQuestion(V, "q1", { revision: 4, figure: null }), `/admin/drafts/${V}/questions/q1`, "PATCH", { revision: 4, figure: null }],
    ["removeQuestion", () => api.removeQuestion(V, "q1", 4), `/admin/drafts/${V}/questions/q1?revision=4`, "DELETE", undefined],
    ["reorderDraft", () => api.reorderDraft(V, { revision: 5, sections: ["s2", "s1"] }), `/admin/drafts/${V}/order`, "PUT", { revision: 5, sections: ["s2", "s1"] }],
    ["publishQuiz", () => api.publishQuiz("t1", 6), "/admin/tests/t1/publish", "POST", { revision: 6 }],
  ] as const)("%s calls the right route", async (_name, call, path, method, body) => {
    await call()

    expect(lastCall()).toEqual({ path, method, body })
  })

  it("reads versions, validation and exports", async () => {
    await api.getVersion(V)
    expect(lastCall()).toMatchObject({ path: `/admin/versions/${V}`, method: "GET" })
    await api.validateDraft(V)
    expect(lastCall().path).toBe(`/admin/drafts/${V}/validation`)
    await api.exportQuiz("t1")
    expect(lastCall().path).toBe("/admin/tests/t1/export")
    await api.exportQuiz("t1", 2)
    expect(lastCall().path).toBe("/admin/tests/t1/export?version=2")
  })

  it("encodes ids so a stray character cannot change the path", async () => {
    await api.removeGroup(V, "g/../x?y", 1)

    expect(lastCall().path).toBe(`/admin/drafts/${V}/groups/g%2F..%2Fx%3Fy?revision=1`)
  })
})
```

`packages/admin/src/lib/media-api.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from "vitest"
import { MAX_UPLOAD_BYTES, UploadFailure, checkUpload, kindOfFile, uploadMedia } from "./media-api.js"

vi.mock("./api-client.js", () => ({ apiFetch: vi.fn(), authedFetch: () => globalThis.fetch }))

const file = (name: string, type = "", size = 10) => Object.defineProperty(new File(["x"], name, { type }), "size", { value: size })

describe("what may be uploaded", () => {
  it.each([["a.mp3", "audio"], ["A.WAV", "audio"], ["p.png", "image"], ["p.jpeg", "image"], ["p.JPG", "image"], ["p.webp", "image"], ["a.gif", null], ["a", null]])("%s is %s", (name, kind) => {
    expect(kindOfFile(file(name))).toBe(kind)
  })

  it("explains each refusal in plain words", () => {
    expect(checkUpload(file("a.gif"))).toBe("a.gif is not a supported type.")
    expect(checkUpload(file("big.mp3", "", MAX_UPLOAD_BYTES + 1))).toBe("big.mp3 is larger than 20 MB.")
    expect(checkUpload(file("p.png"), "audio")).toBe("This upload expects a recording (MP3 or WAV).")
    expect(checkUpload(file("a.mp3"), "image")).toBe("This upload expects a picture (PNG, JPEG or WebP).")
    expect(checkUpload(file("a.mp3"), "audio")).toBeNull()
  })
})

describe("uploadMedia", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("posts the file, the kind and the ticket id as multipart, and returns the asset", async () => {
    const send = vi.fn().mockResolvedValue(new Response(JSON.stringify({ id: "m1", filename: "f.mp3", duplicate: false }), { status: 201 }))

    vi.stubGlobal("fetch", send)

    const out = await uploadMedia({ file: file("talk.mp3", "audio/mpeg"), kind: "audio", ticketId: "t1" })
    const body = send.mock.calls[0][1].body as FormData

    expect(out).toMatchObject({ id: "m1", duplicate: false })
    expect(send.mock.calls[0][0]).toBe("/api/admin/media")
    expect(body.get("kind")).toBe("audio")
    expect(body.get("ticketId")).toBe("t1")
    expect((body.get("file") as File).name).toBe("talk.mp3")
  })

  it("throws a failure that carries the problem type", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ type: "upload_ticket_expired", title: "This upload ticket has expired.", status: 410 }), { status: 410 })))

    await expect(uploadMedia({ file: file("a.mp3"), kind: "audio" })).rejects.toMatchObject({ status: 410, type: "upload_ticket_expired" })
    await expect(uploadMedia({ file: file("a.mp3"), kind: "audio" })).rejects.toBeInstanceOf(UploadFailure)
  })

  it("a network failure is an UploadFailure with status 0", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("network")))

    await expect(uploadMedia({ file: file("a.mp3"), kind: "audio" })).rejects.toMatchObject({ status: 0, type: "network" })
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/admin && npx vitest run src/lib/problem.test.ts src/lib/quiz-api.test.ts src/lib/media-api.test.ts`
Expected: FAIL (`Failed to resolve import "./problem.js"`).

- [ ] **Step 3: Implement.**

First check the Phase 1b client keeps the whole problem body: `grep -n "problem" packages/admin/src/lib/api-client.ts`. `ApiError.problem` must be the parsed response body (so `revision`, `violations` and `issues` survive). If it copies only `type`, `title`, `status`, `detail`, change that copy to keep the body (`problem: body as ...`) and keep its existing test green.

`packages/admin/src/lib/problem.ts`:

```ts
import type { DraftViolation } from "@pp/common"
import { ApiError } from "./api-client.js"

export interface ProblemInfo {
  type: string
  title: string
  status: number
  revision?: number
  violations?: DraftViolation[]
  issues?: Array<{ message: string }>
}

export function problemOf(error: unknown): ProblemInfo | null {
  if (!(error instanceof ApiError) || typeof error.problem !== "object" || error.problem === null) {
    return null
  }

  return error.problem as unknown as ProblemInfo
}

export const isDraftChanged = (error: unknown): boolean => problemOf(error)?.type === "draft_changed"

export function describeProblem(error: unknown): string {
  const problem = problemOf(error)

  if (problem?.violations?.length) {
    return problem.violations.map((v) => v.detail).join(" ")
  }

  if (problem?.issues?.length) {
    return problem.issues.map((i) => i.message).join(" ")
  }

  return problem?.title ?? "Something went wrong. Try again."
}
```

`packages/admin/src/lib/quiz-api.ts`:

```ts
import type {
  AddQuestionInput,
  AddSectionInput,
  DraftMutation,
  DraftOrder,
  QuizLevel,
  StimulusInput,
  TestDocument,
  UpdateSectionInput,
  ValidationResult,
  VersionDetail,
} from "@pp/common"
import { apiFetch } from "./api-client.js"

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
})
const seg = encodeURIComponent
const draft = (versionId: string) => `/admin/drafts/${seg(versionId)}`

export interface QuizCreated { testId: string; versionId: string; version: number; revision: number; slug: string }
export interface Created { id: string; revision: number }
export type SectionBody = AddSectionInput & { revision: number }

export const createQuiz = (input: { title: string; slug?: string; level?: QuizLevel | null }) =>
  apiFetch<QuizCreated>("/admin/tests", json("POST", input))
export const importQuiz = (document: TestDocument) =>
  apiFetch<{ testId: string; versionId: string; version: number; revision: number }>("/admin/tests/import", json("POST", document))
export const exportQuiz = (testId: string, version?: number) =>
  apiFetch<TestDocument>(`/admin/tests/${seg(testId)}/export${version === undefined ? "" : `?version=${version}`}`)
export const getVersion = (versionId: string) => apiFetch<VersionDetail>(`/admin/versions/${seg(versionId)}`)
export const validateDraft = (versionId: string) => apiFetch<ValidationResult>(`${draft(versionId)}/validation`)
export const reviseQuiz = (testId: string) =>
  apiFetch<{ testId: string; versionId: string; version: number; revision: number }>(`/admin/tests/${seg(testId)}/draft`, json("POST"))
export const deleteDraft = (testId: string, revision: number) =>
  apiFetch<{ testId: string; deletedVersion: number; releasedCandidates: number }>(`/admin/tests/${seg(testId)}/draft?revision=${revision}`, json("DELETE"))
export const deleteQuiz = (testId: string) =>
  apiFetch<{ testId: string; releasedCandidates: number }>(`/admin/tests/${seg(testId)}`, json("DELETE"))
export const setArchived = (testId: string, archived: boolean) =>
  apiFetch<{ testId: string; archived: boolean; archivedAt: string | null }>(`/admin/tests/${seg(testId)}/archive`, json(archived ? "PUT" : "DELETE"))
export const publishQuiz = (testId: string, revision: number) =>
  apiFetch<{ testId: string; versionId: string; version: number; publishedAt: string }>(`/admin/tests/${seg(testId)}/publish`, json("POST", { revision }))

export const patchDraft = (versionId: string, body: { revision: number; title?: string; level?: QuizLevel | null }) =>
  apiFetch<DraftMutation>(draft(versionId), json("PATCH", body))
export const addSection = (versionId: string, body: SectionBody) =>
  apiFetch<Created>(`${draft(versionId)}/sections`, json("POST", body))
export const updateSection = (versionId: string, sectionId: string, body: UpdateSectionInput & { revision: number }) =>
  apiFetch<DraftMutation>(`${draft(versionId)}/sections/${seg(sectionId)}`, json("PATCH", body))
export const removeSection = (versionId: string, sectionId: string, revision: number) =>
  apiFetch<DraftMutation>(`${draft(versionId)}/sections/${seg(sectionId)}?revision=${revision}`, json("DELETE"))
export const addGroup = (versionId: string, body: { revision: number; sectionId: string; stimulus?: StimulusInput }) =>
  apiFetch<Created>(`${draft(versionId)}/groups`, json("POST", body))
export const updateGroup = (versionId: string, groupId: string, body: { revision: number; stimulus: StimulusInput | null }) =>
  apiFetch<DraftMutation>(`${draft(versionId)}/groups/${seg(groupId)}`, json("PATCH", body))
export const removeGroup = (versionId: string, groupId: string, revision: number) =>
  apiFetch<DraftMutation>(`${draft(versionId)}/groups/${seg(groupId)}?revision=${revision}`, json("DELETE"))
export const addQuestion = (versionId: string, body: AddQuestionInput & { revision: number; groupId: string }) =>
  apiFetch<{ id: string; questionKey: string; revision: number }>(`${draft(versionId)}/questions`, json("POST", body))
export const updateQuestion = (versionId: string, questionId: string, body: Record<string, unknown> & { revision: number }) =>
  apiFetch<DraftMutation & { id: string }>(`${draft(versionId)}/questions/${seg(questionId)}`, json("PATCH", body))
export const removeQuestion = (versionId: string, questionId: string, revision: number) =>
  apiFetch<DraftMutation>(`${draft(versionId)}/questions/${seg(questionId)}?revision=${revision}`, json("DELETE"))
export const reorderDraft = (versionId: string, body: DraftOrder & { revision: number }) =>
  apiFetch<DraftMutation>(`${draft(versionId)}/order`, json("PUT", body))
```

(the `apiFetch` mock in the test returns `{ revision: 2 }` for every call, which is all these assertions need.)

`packages/admin/src/lib/media-api.ts`:

```ts
import type { AdminMediaItem, AdminMediaPage, UploadTicketStatus } from "@pp/common"
import { apiFetch, authedFetch } from "./api-client.js"

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024
const KINDS: Record<string, "audio" | "image"> = { mp3: "audio", wav: "audio", png: "image", jpg: "image", jpeg: "image", webp: "image" }

export const kindOfFile = (file: File): "audio" | "image" | null => KINDS[file.name.split(".").pop()?.toLowerCase() ?? ""] ?? null

/** The prototype's wording; null means the file may be sent. */
export function checkUpload(file: File, expected?: "audio" | "image"): string | null {
  const kind = kindOfFile(file)

  if (!kind) {
    return `${file.name} is not a supported type.`
  }

  if (expected && kind !== expected) {
    return expected === "audio" ? "This upload expects a recording (MP3 or WAV)." : "This upload expects a picture (PNG, JPEG or WebP)."
  }

  return file.size > MAX_UPLOAD_BYTES ? `${file.name} is larger than 20 MB.` : null
}

export class UploadFailure extends Error {
  constructor(readonly status: number, readonly type: string, title: string) {
    super(title)
  }
}

export type UploadedMedia = AdminMediaItem & { duplicate: boolean }

export async function uploadMedia(input: { file: File; kind: "audio" | "image"; ticketId?: string }): Promise<UploadedMedia> {
  const body = new FormData()

  body.set("kind", input.kind)

  if (input.ticketId) {
    body.set("ticketId", input.ticketId)
  }

  body.set("file", input.file)

  let response: Response

  try {
    response = await authedFetch()("/api/admin/media", { method: "POST", body })
  } catch {
    throw new UploadFailure(0, "network", "The upload failed. Check your connection and choose the file again.")
  }

  const data = (await response.json().catch(() => null)) as { type?: string; title?: string } | null

  if (!response.ok) {
    throw new UploadFailure(response.status, data?.type ?? "error", data?.title ?? "The upload failed.")
  }

  return data as unknown as UploadedMedia
}

export const listMedia = (query: { kind?: "audio" | "image"; search?: string; cursor?: string | null; limit?: number } = {}) => {
  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") {
      params.set(key, String(value))
    }
  }

  return apiFetch<AdminMediaPage>(`/admin/media${params.size > 0 ? `?${params}` : ""}`)
}
export const previewUrl = (id: string) => apiFetch<{ url: string; expiresAt: string }>(`/admin/media/${encodeURIComponent(id)}/preview-url`)
export const getUploadTicket = (id: string) => apiFetch<UploadTicketStatus>(`/admin/media/upload-tickets/${encodeURIComponent(id)}`)
```

`Icon.tsx`: add to `PATHS` (strings from the prototype `base.js`):

```ts
  plus: '<path d="M12 5v14M5 12h14"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  pen: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  trash: '<path d="M4 7h16M18 7v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V7M9 7V4h6v3M10 11v6M14 11v6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M10 13h4"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m21 16-5-5-9 9"/>',
  headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="5" height="6" rx="1.5"/><rect x="16" y="14" width="5" height="6" rx="1.5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  shapes: '<path d="M8 3 2 13h12z"/><rect x="13" y="12" width="8" height="8" rx="1"/><circle cx="7" cy="18" r="3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 9l5-5 5 5M12 4v12"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 11l5 5 5-5M12 4v12"/>',
  play: '<path d="M7 4.5 19 12 7 19.5z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
```

`renderWithRouter.tsx`: append to `PATHS` the strings `"/quizzes/new"`, `"/quizzes/import"`, `"/quizzes/$testId/edit"`, `"/quizzes/$testId/check"`, `"/quizzes/$testId/export"`, `"/questions"`, `"/questions/$versionId/$questionId"`, `"/media"`.

`packages/admin/src/test/fixtures.ts`:

```ts
import type { VersionDetail, VersionQuestion } from "@pp/common"

export const IDS = {
  test: "00000000-0000-4000-8000-0000000000a0",
  version: "00000000-0000-4000-8000-0000000000a1",
  section: "00000000-0000-4000-8000-0000000000b1",
  group: "00000000-0000-4000-8000-0000000000c1",
  q1: "00000000-0000-4000-8000-0000000000d1",
  q2: "00000000-0000-4000-8000-0000000000d2",
}

export function questionOf(over: Partial<VersionQuestion> = {}): VersionQuestion {
  return {
    id: IDS.q1, questionKey: "q1", ordinal: 1, prompt: "What is the area of this rectangle?", promptBlocks: null,
    type: "single_choice", points: 1, tags: ["area"], figure: { kind: "rect", w: 8, h: 5 }, locked: false, solutionBlocks: null,
    choices: [
      { id: "00000000-0000-4000-8000-0000000000e1", label: "40 cm²", labelBlocks: null, isCorrect: true, imageSvg: null },
      { id: "00000000-0000-4000-8000-0000000000e2", label: "13 cm²", labelBlocks: null, isCorrect: false, imageSvg: null },
    ],
    ...over,
  }
}

/** One geometry section, one group, two questions; draft v2 at revision 3. */
export function versionDetail(over: Partial<VersionDetail> = {}): VersionDetail {
  return {
    versionId: IDS.version, testId: IDS.test, slug: "shapes", version: 2, revision: 3, published: false,
    title: "Shapes and Angles", level: "primary-step-2", durationSeconds: 600,
    sections: [{
      id: IDS.section, ordinal: 1, title: "Geometry", type: "geometry", durationSeconds: 600, navigation: "free",
      allowAnswerChange: true, playback: null, instructions: ["You can move between questions."],
      groups: [{
        id: IDS.group, ordinal: 1, stimulus: null,
        questions: [
          questionOf(),
          questionOf({ id: IDS.q2, questionKey: "q2", ordinal: 2, prompt: "Which picture shows a triangle?", figure: null, tags: [] }),
        ],
      }],
    }],
    ...over,
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/admin && npx vitest run src/lib/problem.test.ts src/lib/quiz-api.test.ts src/lib/media-api.test.ts`
Expected: PASS. Then `pnpm --filter @pp/admin typecheck && pnpm exec oxlint packages/admin && pnpm exec frontend-lint packages/admin/src`.

- [ ] **Step 5: Commit**

```bash
git add packages/admin
git commit -m "feat(admin): quiz and media API clients, problem reading, icons and test fixtures"
```

---

### Task 28: The question form model: form state, checks and payloads (pure)

**Files:**
- Create: `packages/admin/src/lib/question-form.ts`
- Test: `packages/admin/src/lib/question-form.test.ts`

**Interfaces:**
- Consumes: `@pp/common` (`Figure`, `figureSchema`, `figureProblem`, `inlineToPayload`, `formatInlineMath`, `VersionQuestion`).
- Produces:
  - Types `FigureForm` (`{kind:"rect";w;h}`, `{kind:"triangle";a;b}`, `{kind:"circle";r}`, `{kind:"angle";deg}`, all numbers as strings), `ChoiceForm { id?; text; isCorrect; imageSvg: string | null }`, `QuestionForm { prompt; type; points; tags; choices; figure: FigureForm | null }`, `FormProblem { field: string; message: string }`.
  - `FIGURE_KINDS: ReadonlyArray<[kind | "", label]>` (the prototype's labels), `FIGURE_FIELDS: Record<kind, Array<[key, label]>>`, `defaultFigure(kind)`, `figureToForm(figure)`, `figureFromForm(form): Figure | null`.
  - `emptyQuestionForm()`, `formFromQuestion(question)`, `checkQuestionForm(form): FormProblem[]`, `toAddBody(form, groupId, revision)`, `toPatchBody(form, revision)`.

- [ ] **Step 1: Write the failing test** `packages/admin/src/lib/question-form.test.ts`

```ts
import { describe, expect, it } from "vitest"
import { questionOf } from "../test/fixtures.js"
import {
  checkQuestionForm, defaultFigure, emptyQuestionForm, figureFromForm, figureToForm,
  formFromQuestion, toAddBody, toPatchBody, type QuestionForm,
} from "./question-form.js"

const valid = (): QuestionForm => ({
  prompt: "What is $\\frac{1}{4} + \\frac{2}{4}$ ?", type: "single_choice", points: "1", tags: "fractions, add", figure: null,
  choices: [{ text: "$\\frac{3}{4}$", isCorrect: true, imageSvg: null }, { text: "$\\frac{3}{8}$", isCorrect: false, imageSvg: null }],
})

describe("figure fields", () => {
  it("starts each kind from the prototype's sample and converts both ways", () => {
    expect(figureFromForm(defaultFigure("rect"))).toEqual({ kind: "rect", w: 8, h: 5 })
    expect(figureFromForm(defaultFigure("triangle"))).toEqual({ kind: "triangle", a: 50, b: 60 })
    expect(figureFromForm(defaultFigure("circle"))).toEqual({ kind: "circle", r: 6 })
    expect(figureFromForm(defaultFigure("angle"))).toEqual({ kind: "angle", deg: 40 })
    expect(figureToForm({ kind: "angle", deg: "?" })).toEqual({ kind: "angle", deg: "?" })
    expect(figureFromForm({ kind: "angle", deg: "?" })).toEqual({ kind: "angle", deg: "?" })
    expect(figureToForm(null)).toBeNull()
  })

  it.each([
    { kind: "rect", w: "", h: "5" }, { kind: "rect", w: "abc", h: "5" }, { kind: "rect", w: "0", h: "5" },
    { kind: "triangle", a: "100", b: "80" }, { kind: "angle", deg: "180" }, { kind: "angle", deg: "" }, { kind: "circle", r: "-2" },
  ] as const)("%j is not a figure", (form) => {
    expect(figureFromForm(form)).toBeNull()
  })

  it("accepts decimals and spaces", () => {
    expect(figureFromForm({ kind: "rect", w: " 2.5 ", h: "4" })).toEqual({ kind: "rect", w: 2.5, h: 4 })
  })
})

describe("checkQuestionForm", () => {
  it("passes a valid question", () => {
    expect(checkQuestionForm(valid())).toEqual([])
  })

  it("uses the prototype's wording", () => {
    const f = valid()

    expect(checkQuestionForm({ ...f, prompt: "  " }).map((p) => p.message)).toContain("Enter the question.")
    expect(checkQuestionForm({ ...f, points: "0" }).map((p) => p.message)).toContain("Points must be 1 or more.")
    expect(checkQuestionForm({ ...f, choices: [f.choices[0]] }).map((p) => p.message)).toContain("Add at least 2 choices.")
    expect(checkQuestionForm({ ...f, choices: [f.choices[0], { ...f.choices[1], text: " " }] }).map((p) => p.message)).toContain("Every choice needs text.")
    expect(checkQuestionForm({ ...f, choices: f.choices.map((c) => ({ ...c, isCorrect: false })) }).map((p) => p.message)).toContain("Mark exactly one correct answer.")
    expect(checkQuestionForm({ ...f, type: "multi_choice", choices: f.choices.map((c) => ({ ...c, isCorrect: false })) }).map((p) => p.message)).toContain("Mark at least one correct answer.")
  })

  it("refuses a formula that cannot be read, in the prompt or in a choice", () => {
    const f = valid()

    expect(checkQuestionForm({ ...f, prompt: "Costs 5$" })).toEqual([{ field: "prompt", message: "A formula is missing its closing $ sign." }])
    expect(checkQuestionForm({ ...f, choices: [{ ...f.choices[0], text: "$$" }, f.choices[1]] })[0]).toMatchObject({ field: "choices.0", message: "A formula between $ signs is empty." })
  })

  it("checks the figure sizes and that the marked answer fits the figure", () => {
    const f = { ...valid(), prompt: "What is the area of this rectangle?", choices: [{ text: "13 cm²", isCorrect: true, imageSvg: null }, { text: "40 cm²", isCorrect: false, imageSvg: null }] }

    expect(checkQuestionForm({ ...f, figure: { kind: "rect", w: "0", h: "5" } })).toEqual([{ field: "figure", message: "Check the figure sizes. Angles in a triangle must add up to less than 180." }])
    expect(checkQuestionForm({ ...f, figure: { kind: "rect", w: "8", h: "5" } })).toEqual([
      { field: "figure", message: "The marked answer does not match the figure. It should be 40 cm²." },
    ])
    expect(checkQuestionForm({ ...f, figure: { kind: "rect", w: "13", h: "1" } })).toEqual([])
  })
})

describe("payloads", () => {
  it("add: plain text goes as text, a formula also as blocks, tags split, figure parsed", () => {
    const body = toAddBody({ ...valid(), figure: null }, "g1", 4)

    expect(body).toMatchObject({ revision: 4, groupId: "g1", type: "single_choice", points: 1, tags: ["fractions", "add"] })
    expect(body.prompt).toBe("What is \\frac{1}{4} + \\frac{2}{4} ?")
    expect(body.promptBlocks).toEqual([{ kind: "text", value: "What is " }, { kind: "math", tex: "\\frac{1}{4} + \\frac{2}{4}", display: false }, { kind: "text", value: " ?" }])
    expect(body.choices[0]).toMatchObject({ label: "\\frac{3}{4}", isCorrect: true })
    expect("figure" in body).toBe(false)

    const plain = toAddBody({ ...valid(), prompt: "Plain?", choices: [{ text: "a", isCorrect: true, imageSvg: null }, { text: "b", isCorrect: false, imageSvg: null }] }, "g1", 1)
    expect("promptBlocks" in plain).toBe(false)
    expect(plain.choices[0]).toEqual({ label: "a", isCorrect: true })
  })

  it("patch: whole choice list with ids kept, blocks cleared when no formula is left, figure null removes it", () => {
    const q = questionOf()
    const form = formFromQuestion(q)
    const body = toPatchBody({ ...form, prompt: "Plain now", figure: null }, 7)

    expect(body).toMatchObject({ revision: 7, prompt: "Plain now", promptBlocks: [], figure: null, type: "single_choice", points: 1, tags: ["area"] })
    expect(body.choices).toEqual([
      { id: q.choices[0].id, label: "40 cm²", labelBlocks: [], isCorrect: true },
      { id: q.choices[1].id, label: "13 cm²", labelBlocks: [], isCorrect: false },
    ])
  })

  it("formFromQuestion shows formulas as $...$ text and keeps ids and svg", () => {
    const q = questionOf({
      promptBlocks: [{ kind: "text", value: "Add " }, { kind: "math", tex: "1+1", display: false }], prompt: "Add 1+1",
      choices: [{ id: "c1", label: "2", labelBlocks: [{ kind: "math", tex: "2", display: false }], isCorrect: true, imageSvg: "<svg></svg>" }, { id: "c2", label: "3", labelBlocks: null, isCorrect: false, imageSvg: null }],
    })

    expect(formFromQuestion(q)).toMatchObject({ prompt: "Add $1+1$", choices: [{ id: "c1", text: "$2$", imageSvg: "<svg></svg>" }, { id: "c2", text: "3" }], figure: { kind: "rect", w: "8", h: "5" } })
    expect(emptyQuestionForm()).toMatchObject({ type: "single_choice", points: "1", figure: null })
    expect(emptyQuestionForm().choices).toHaveLength(2)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/admin && npx vitest run src/lib/question-form.test.ts`
Expected: FAIL (`Failed to resolve import "./question-form.js"`).

- [ ] **Step 3: Implement** `packages/admin/src/lib/question-form.ts`

```ts
import {
  figureProblem,
  figureSchema,
  formatInlineMath,
  inlineToPayload,
  type ContentBlock,
  type Figure,
  type VersionQuestion,
} from "@pp/common"

export type FigureForm =
  | { kind: "rect"; w: string; h: string }
  | { kind: "triangle"; a: string; b: string }
  | { kind: "circle"; r: string }
  | { kind: "angle"; deg: string }
export type FigureKind = FigureForm["kind"]

export interface ChoiceForm { id?: string; text: string; isCorrect: boolean; imageSvg: string | null }
export interface QuestionForm {
  prompt: string
  type: "single_choice" | "multi_choice"
  points: string
  tags: string
  choices: ChoiceForm[]
  figure: FigureForm | null
}
export interface FormProblem { field: string; message: string }

export const FIGURE_KINDS: ReadonlyArray<readonly [FigureKind | "", string]> = [
  ["", "No figure"],
  ["rect", "Rectangle with two sides"],
  ["triangle", "Triangle with two known angles"],
  ["circle", "Circle with a radius"],
  ["angle", "One angle"],
]

export const FIGURE_FIELDS: Record<FigureKind, ReadonlyArray<readonly [string, string]>> = {
  rect: [["w", "Length (cm)"], ["h", "Width (cm)"]],
  triangle: [["a", "First angle (°)"], ["b", "Second angle (°)"]],
  circle: [["r", "Radius (cm)"]],
  angle: [["deg", "Angle (°), or ? to ask for it"]],
}

export function defaultFigure(kind: FigureKind): FigureForm {
  switch (kind) {
    case "rect": return { kind, w: "8", h: "5" }
    case "triangle": return { kind, a: "50", b: "60" }
    case "circle": return { kind, r: "6" }
    case "angle": return { kind, deg: "40" }
  }
}

export function figureToForm(figure: Figure | null): FigureForm | null {
  if (!figure) {
    return null
  }

  switch (figure.kind) {
    case "rect": return { kind: "rect", w: String(figure.w), h: String(figure.h) }
    case "triangle": return { kind: "triangle", a: String(figure.a), b: String(figure.b) }
    case "circle": return { kind: "circle", r: String(figure.r) }
    case "angle": return { kind: "angle", deg: String(figure.deg) }
  }
}

const num = (value: string): number => (value.trim() === "" ? Number.NaN : Number(value.trim()))

/** The figure the numbers describe, or null when they do not describe one. */
export function figureFromForm(form: FigureForm | null): Figure | null {
  if (!form) {
    return null
  }

  const raw =
    form.kind === "rect" ? { kind: form.kind, w: num(form.w), h: num(form.h) }
    : form.kind === "triangle" ? { kind: form.kind, a: num(form.a), b: num(form.b) }
    : form.kind === "circle" ? { kind: form.kind, r: num(form.r) }
    : { kind: form.kind, deg: form.deg.trim() === "?" ? "?" : num(form.deg) }
  const parsed = figureSchema.safeParse(raw)

  return parsed.success ? parsed.data : null
}

export const emptyQuestionForm = (): QuestionForm => ({
  prompt: "",
  type: "single_choice",
  points: "1",
  tags: "",
  figure: null,
  choices: [{ text: "", isCorrect: true, imageSvg: null }, { text: "", isCorrect: false, imageSvg: null }],
})

export function formFromQuestion(q: VersionQuestion): QuestionForm {
  return {
    prompt: formatInlineMath(q.promptBlocks, q.prompt),
    type: q.type,
    points: String(q.points),
    tags: q.tags.join(", "),
    figure: figureToForm(q.figure),
    choices: q.choices.map((c) => ({ id: c.id, text: formatInlineMath(c.labelBlocks, c.label), isCorrect: c.isCorrect, imageSvg: c.imageSvg })),
  }
}

/** The plain text of a prompt or choice as the server will see it (formulas flattened). */
function plain(text: string): string {
  const out = inlineToPayload(text)

  return out.ok ? out.text : text
}

export function checkQuestionForm(f: QuestionForm): FormProblem[] {
  const problems: FormProblem[] = []
  const add = (field: string, message: string): void => void problems.push({ field, message })

  if (f.prompt.trim() === "") {
    add("prompt", "Enter the question.")
  } else {
    const parsed = inlineToPayload(f.prompt)

    if (!parsed.ok) {
      add("prompt", parsed.message)
    }
  }

  if (f.choices.length < 2) {
    add("choices", "Add at least 2 choices.")
  }

  if (f.choices.some((c) => c.text.trim() === "")) {
    add("choices", "Every choice needs text.")
  }

  f.choices.forEach((c, i) => {
    const parsed = c.text.trim() === "" ? null : inlineToPayload(c.text)

    if (parsed && !parsed.ok) {
      add(`choices.${i}`, parsed.message)
    }
  })

  const marked = f.choices.filter((c) => c.isCorrect).length

  if (f.type === "single_choice" && marked !== 1) {
    add("choices", "Mark exactly one correct answer.")
  }

  if (f.type === "multi_choice" && marked < 1) {
    add("choices", "Mark at least one correct answer.")
  }

  if (!(Number(f.points) >= 1) || !Number.isInteger(Number(f.points))) {
    add("points", "Points must be 1 or more.")
  }

  if (f.figure) {
    const figure = figureFromForm(f.figure)

    if (!figure) {
      add("figure", "Check the figure sizes. Angles in a triangle must add up to less than 180.")
    } else {
      const problem = figureProblem({ prompt: plain(f.prompt), choices: f.choices.map((c) => ({ label: plain(c.text), isCorrect: c.isCorrect })), figure })

      if (problem) {
        add("figure", problem.detail)
      }
    }
  }

  return problems
}

const tagsOf = (text: string): string[] => text.split(",").map((t) => t.trim()).filter(Boolean)

function textPayload(text: string): { text: string; blocks: ContentBlock[] | null } {
  const out = inlineToPayload(text)

  return out.ok ? { text: out.text, blocks: out.blocks } : { text: text.trim(), blocks: null }
}

/** Call only after `checkQuestionForm` found nothing. */
export function toAddBody(f: QuestionForm, groupId: string, revision: number) {
  const prompt = textPayload(f.prompt)
  const figure = figureFromForm(f.figure)
  const tags = tagsOf(f.tags)

  return {
    revision,
    groupId,
    prompt: prompt.text,
    ...(prompt.blocks ? { promptBlocks: prompt.blocks } : {}),
    type: f.type,
    points: Number(f.points),
    ...(tags.length > 0 ? { tags } : {}),
    ...(figure ? { figure } : {}),
    choices: f.choices.map((c) => {
      const label = textPayload(c.text)

      return {
        label: label.text,
        ...(label.blocks ? { labelBlocks: label.blocks } : {}),
        isCorrect: c.isCorrect,
        ...(c.imageSvg ? { imageSvg: c.imageSvg } : {}),
      }
    }),
  }
}

/** The whole question as it should now be: the server replaces the choice list and clears empty blocks. */
export function toPatchBody(f: QuestionForm, revision: number) {
  const prompt = textPayload(f.prompt)

  return {
    revision,
    prompt: prompt.text,
    promptBlocks: prompt.blocks ?? [],
    type: f.type,
    points: Number(f.points),
    tags: tagsOf(f.tags),
    figure: figureFromForm(f.figure),
    choices: f.choices.map((c) => {
      const label = textPayload(c.text)

      return {
        ...(c.id ? { id: c.id } : {}),
        label: label.text,
        labelBlocks: label.blocks ?? [],
        isCorrect: c.isCorrect,
        ...(c.imageSvg ? { imageSvg: c.imageSvg } : {}),
      }
    }),
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/admin && npx vitest run src/lib/question-form.test.ts`
Expected: PASS. In the patch test `figureFromForm(null)` must give `null` (not `undefined`) so the API receives `"figure": null` and removes it.

- [ ] **Step 5: Commit**

```bash
git add packages/admin/src/lib
git commit -m "feat(admin): the question form model with the prototype's checks and API payloads"
```

---

### Task 29: Figure, formula and learner preview components

**Files:**
- Create: `packages/admin/src/lib/formula.ts`, `packages/admin/src/components/{FigureView,FormulaPreview,LearnerPreview}.tsx`
- Test: `packages/admin/src/components/previews.test.tsx`

**Interfaces:**
- Consumes: `figureHtml`, `parseInlineMath` from `@pp/common`; `katex` and its CSS (Part 2 added the dependency).
- Produces: `renderInlineHtml(source): { ok: true; html: string } | { ok: false; message: string }`; `FigureView({ figure: unknown })`; `FormulaPreview({ source: string })` (nothing when the text has no `$`; "Shows as: ..." or the error); `LearnerPreview({ prompt, type, figure, choices, stimulus? })` with `choices: ReadonlyArray<{ text: string }>`, `figure: unknown`, `stimulus?: { title?: string | null; bodyText?: string | null; kind: "audio" | "passage" | "image" | "mixed" | "none" }`.

- [ ] **Step 1: Write the failing test** `packages/admin/src/components/previews.test.tsx`

```tsx
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { renderInlineHtml } from "../lib/formula.js"
import { FigureView } from "./FigureView.js"
import { FormulaPreview } from "./FormulaPreview.js"
import { LearnerPreview } from "./LearnerPreview.js"

afterEach(cleanup)

describe("renderInlineHtml", () => {
  it("renders formulas with KaTeX and escapes the text around them", () => {
    const out = renderInlineHtml("1 < 2 and $\\frac{1}{2}$")

    expect(out.ok && out.html).toContain("1 &lt; 2 and ")
    expect(out.ok && out.html).toContain("katex")
  })

  it.each([["Costs 5$", "A formula is missing its closing $ sign."], ["Empty $$", "A formula between $ signs is empty."], ["Bad $\\frac{1}{$", "This formula cannot be shown. Check the braces and $ signs."], ["Bad $\\href{x}{y}$", "This formula cannot be shown. Check the braces and $ signs."]])("%s is refused", (source, message) => {
    expect(renderInlineHtml(source)).toEqual({ ok: false, message })
  })
})

describe("FormulaPreview", () => {
  it("says nothing about text without a formula", () => {
    const { container } = render(<FormulaPreview source="Plain text" />)

    expect(container).toBeEmptyDOMElement()
  })

  it("shows the rendering, or says why not", () => {
    const { rerender } = render(<FormulaPreview source="Add $1+1$" />)

    expect(screen.getByText(/Shows as/)).toBeInTheDocument()
    rerender(<FormulaPreview source="Add $1+" />)
    expect(screen.getByText("A formula is missing its closing $ sign.")).toBeInTheDocument()
  })
})

describe("FigureView", () => {
  it("draws a valid figure with its description and caption, and nothing for a bad one", () => {
    const { rerender, container } = render(<FigureView figure={{ kind: "circle", r: 6 }} />)

    expect(screen.getByRole("img", { name: "Circle with a radius of 6 cm. Not drawn to scale." })).toBeInTheDocument()
    expect(screen.getByText("Not drawn to scale")).toBeInTheDocument()
    rerender(<FigureView figure={{ kind: "circle", r: 0 }} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe("LearnerPreview", () => {
  it("shows the prompt with its formula, the figure, and lettered choices", () => {
    render(<LearnerPreview prompt="What is $2+2$ ?" type="single_choice" figure={{ kind: "rect", w: 8, h: 5 }} choices={[{ text: "4" }, { text: "$\\frac{8}{2}$" }]} />)

    expect(document.querySelector(".lprompt .katex")).not.toBeNull()
    expect(screen.getByRole("img", { name: /Rectangle, 8 cm long and 5 cm wide/ })).toBeInTheDocument()
    expect(screen.getByText("A")).toBeInTheDocument()
    expect(screen.getByText("B")).toBeInTheDocument()
    expect(screen.queryByText("Select all that apply.")).toBeNull()
  })

  it("says so for a multi-choice question, and shows the material above", () => {
    render(<LearnerPreview prompt="Pick" type="multi_choice" figure={null} choices={[{ text: "a" }, { text: "b" }]} stimulus={{ kind: "passage", title: "The Garden", bodyText: "Beans grow." }} />)

    expect(screen.getByText("Select all that apply.")).toBeInTheDocument()
    expect(screen.getByText("The Garden")).toBeInTheDocument()
    expect(screen.getByText("Beans grow.")).toBeInTheDocument()
  })

  it("an unreadable formula shows as its source, not as a blank", () => {
    render(<LearnerPreview prompt="Bad $\\frac{1}{$" type="single_choice" figure={null} choices={[{ text: "a" }, { text: "b" }]} />)

    expect(screen.getByText(/Bad/)).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/admin && npx vitest run src/components/previews.test.tsx`
Expected: FAIL (`Failed to resolve import "../lib/formula.js"`).

- [ ] **Step 3: Implement.**

`packages/admin/src/lib/formula.ts`:

```ts
import { parseInlineMath } from "@pp/common"
import katex from "katex"

const unsafeCommand = /\\(?:href|url|includegraphics|htmlClass|htmlId|htmlStyle|htmlData|def|gdef|edef|xdef|let|futurelet|newcommand|renewcommand|providecommand|global)(?![a-z])/u
const BAD = "This formula cannot be shown. Check the braces and $ signs."

const escapeHtml = (s: string): string =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")

/** The same KaTeX options the server and the learner app use: what shows here shows there. */
export function renderTex(tex: string, display: boolean): string | null {
  if (tex.length > 4096 || tex.trim() === "" || unsafeCommand.test(tex)) {
    return null
  }

  try {
    return katex.renderToString(tex, { displayMode: display, trust: false, throwOnError: true, strict: "error", maxExpand: 100, maxSize: 10, output: "htmlAndMathml" })
  } catch {
    return null
  }
}

export function renderInlineHtml(source: string): { ok: true; html: string } | { ok: false; message: string } {
  const parsed = parseInlineMath(source)

  if (!parsed.ok) {
    return parsed
  }

  let html = ""

  for (const block of parsed.blocks) {
    if (block.kind === "text") {
      html += escapeHtml(block.value)

      continue
    }

    const markup = renderTex(block.tex, false)

    if (markup === null) {
      return { ok: false, message: BAD }
    }

    html += markup
  }

  return { ok: true, html }
}
```

`components/FigureView.tsx`:

```tsx
import { figureHtml } from "@pp/common"

/** Markup from @pp/common's renderer: validated numbers and fixed tags only. */
export function FigureView({ figure }: { readonly figure: unknown }) {
  const html = figureHtml(figure)

  if (html === null) {
    return null
  }

  // eslint-disable-next-line react/no-danger
  return <div className="fig-wrap" data-testid="question-figure" dangerouslySetInnerHTML={{ __html: html }} />
}
```

`components/FormulaPreview.tsx`:

```tsx
import "katex/dist/katex.min.css"
import { renderInlineHtml } from "../lib/formula.js"

export function FormulaPreview({ source }: { readonly source: string }) {
  if (!source.includes("$")) {
    return null
  }

  const out = renderInlineHtml(source)

  if (!out.ok) {
    return <span className="err">{out.message}</span>
  }

  return (
    <span className="hint">
      Shows as: {/* eslint-disable-next-line react/no-danger */}
      <span dangerouslySetInnerHTML={{ __html: out.html }} />
    </span>
  )
}
```

`components/LearnerPreview.tsx`:

```tsx
import "katex/dist/katex.min.css"
import { renderInlineHtml } from "../lib/formula.js"
import { FigureView } from "./FigureView.js"

export interface PreviewStimulus {
  readonly kind: "audio" | "passage" | "image" | "mixed" | "none"
  readonly title?: string | null
  readonly bodyText?: string | null
}

export interface LearnerPreviewProps {
  readonly prompt: string
  readonly type: "single_choice" | "multi_choice"
  readonly figure: unknown
  readonly choices: ReadonlyArray<{ readonly text: string }>
  readonly stimulus?: PreviewStimulus
}

function Rich({ source, className }: { readonly source: string; readonly className?: string }) {
  const out = renderInlineHtml(source)

  // An unreadable formula shows its source, so the author sees what to fix.
  // eslint-disable-next-line react/no-danger
  return out.ok ? <span className={className} dangerouslySetInnerHTML={{ __html: out.html }} /> : <span className={className}>{source}</span>
}

/** What a learner sees for one question: the material, the prompt, the figure, the choices. */
export function LearnerPreview({ prompt, type, figure, choices, stimulus }: LearnerPreviewProps) {
  return (
    <div className="learner">
      {stimulus?.kind === "audio" ? <div className="btn block" style={{ pointerEvents: "none" }}>Play recording</div> : null}
      {stimulus?.bodyText ? (
        <div className="card">
          <strong>{stimulus.title || "Passage"}</strong>
          <p>{stimulus.bodyText}</p>
        </div>
      ) : null}
      <p className="lprompt"><Rich source={prompt} /></p>
      <FigureView figure={figure} />
      {type === "multi_choice" ? <p className="meta">Select all that apply.</p> : null}
      {choices.map((choice, index) => (
        <div className="lchoice" key={index}>
          <b>{"ABCDEFGH"[index] ?? index + 1}</b>
          <Rich source={choice.text} className="break" />
        </div>
      ))}
    </div>
  )
}
```

(the `stimulus.title || "Passage"` mirrors the prototype's `g.stim.title || "Passage"`; the lint rule against `||` on strings, if any, is satisfied by `??` only when the title is never an empty string: use `||` and add an inline disable if oxlint objects.)

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/admin && npx vitest run src/components/previews.test.tsx && pnpm exec frontend-lint packages/admin/src`
Expected: PASS. If the `previews.test.tsx` CSS import fails, the admin `vitest.config.ts` lacks `css: true` for `.css` imports: copy the app's setting.

- [ ] **Step 5: Commit**

```bash
git add packages/admin/src
git commit -m "feat(admin): figure, formula and learner preview components"
```

---

### Task 30: The figure editor with live preview and text alternative

**Files:**
- Create: `packages/admin/src/components/FigureEditor.tsx`
- Test: `packages/admin/src/components/FigureEditor.test.tsx`

**Interfaces:**
- Consumes: `FIGURE_KINDS`, `FIGURE_FIELDS`, `defaultFigure`, `figureFromForm`, `FigureForm` (Task 28), `FigureView`, `figureAlt` from `@pp/common`, Part 2 `FormField`.
- Produces: `FigureEditor({ figure: FigureForm | null; onChange(next: FigureForm | null): void; error?: string })` (stateless): a "Shape" select (prototype labels), the numeric fields of the chosen kind, and, once the sizes work, the live drawing and "Learners who cannot see it hear: “...”"; otherwise "Enter sizes above zero to see the figure."; the angle field accepts `?`.

- [ ] **Step 1: Write the failing test** `packages/admin/src/components/FigureEditor.test.tsx`

```tsx
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { FigureEditor } from "./FigureEditor.js"

afterEach(cleanup)

describe("FigureEditor", () => {
  it("offers the five shapes and starts a kind from its sample numbers", async () => {
    const onChange = vi.fn()

    render(<FigureEditor figure={null} onChange={onChange} />)

    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["No figure", "Rectangle with two sides", "Triangle with two known angles", "Circle with a radius", "One angle"])
    await userEvent.selectOptions(screen.getByLabelText("Shape"), "triangle")
    expect(onChange).toHaveBeenCalledWith({ kind: "triangle", a: "50", b: "60" })
    await userEvent.selectOptions(screen.getByLabelText("Shape"), "")
    expect(onChange).toHaveBeenLastCalledWith(null)
  })

  it("shows the fields of the kind, and reports each edit with the other numbers kept", async () => {
    const onChange = vi.fn()

    render(<FigureEditor figure={{ kind: "rect", w: "8", h: "5" }} onChange={onChange} />)

    expect(screen.getByLabelText("Length (cm)")).toHaveValue("8")
    expect(screen.getByLabelText("Width (cm)")).toHaveValue("5")
    await userEvent.type(screen.getByLabelText("Width (cm)"), "0")
    expect(onChange).toHaveBeenLastCalledWith({ kind: "rect", w: "8", h: "50" })
  })

  it("draws the figure and reads out what a learner who cannot see it hears", () => {
    render(<FigureEditor figure={{ kind: "rect", w: "8", h: "5" }} onChange={vi.fn()} />)

    expect(screen.getByRole("img", { name: /Rectangle, 8 cm long and 5 cm wide/ })).toBeInTheDocument()
    expect(screen.getByText(/Learners who cannot see it hear/)).toHaveTextContent("Rectangle, 8 cm long and 5 cm wide. Not drawn to scale.")
  })

  it.each([
    { kind: "rect", w: "0", h: "5" },
    { kind: "triangle", a: "100", b: "90" },
    { kind: "angle", deg: "180" },
  ] as const)("shows the hint instead of a drawing for %j", (figure) => {
    render(<FigureEditor figure={figure} onChange={vi.fn()} />)

    expect(screen.getByText("Enter sizes above zero to see the figure.")).toBeInTheDocument()
    expect(screen.queryByRole("img")).toBeNull()
  })

  it("an angle may be asked for with a question mark", () => {
    render(<FigureEditor figure={{ kind: "angle", deg: "?" }} onChange={vi.fn()} />)

    expect(screen.getByRole("img", { name: "An angle to find. Not drawn to scale." })).toBeInTheDocument()
  })

  it("announces an error from the form", () => {
    render(<FigureEditor figure={{ kind: "rect", w: "8", h: "5" }} onChange={vi.fn()} error="The marked answer does not match the figure." />)

    expect(screen.getByRole("alert")).toHaveTextContent("The marked answer does not match the figure.")
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/admin && npx vitest run src/components/FigureEditor.test.tsx`
Expected: FAIL (`Failed to resolve import "./FigureEditor.js"`).

- [ ] **Step 3: Implement** `packages/admin/src/components/FigureEditor.tsx`

```tsx
import { figureAlt, type Figure } from "@pp/common"
import { FIGURE_FIELDS, FIGURE_KINDS, defaultFigure, figureFromForm, type FigureForm, type FigureKind } from "../lib/question-form.js"
import { FigureView } from "./FigureView.js"

export interface FigureEditorProps {
  readonly figure: FigureForm | null
  readonly onChange: (next: FigureForm | null) => void
  readonly error?: string
}

/**
 * Drawn from the numbers, so the picture always matches the question. The sizes are
 * strings while the author types; `figureFromForm` decides whether they describe a figure.
 */
export function FigureEditor({ figure, onChange, error }: FigureEditorProps) {
  const drawn: Figure | null = figureFromForm(figure)

  return (
    <fieldset className="stack">
      <legend className="h2">Figure</legend>
      <p className="hint">Drawn from the numbers, so the picture always matches the question. “Not drawn to scale” is added under it.</p>
      <div className="field">
        <label htmlFor="figure-kind">Shape</label>
        <select
          className="input"
          id="figure-kind"
          value={figure?.kind ?? ""}
          onChange={(event) => {
            const kind = event.target.value as FigureKind | ""

            onChange(kind === "" ? null : defaultFigure(kind))
          }}
        >
          {FIGURE_KINDS.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </div>
      {figure ? (
        <>
          <div className="grid two">
            {FIGURE_FIELDS[figure.kind].map(([key, label]) => (
              <div className="field" key={key}>
                <label htmlFor={`figure-${key}`}>{label}</label>
                <input
                  className="input"
                  id={`figure-${key}`}
                  inputMode="decimal"
                  value={(figure as unknown as Record<string, string>)[key]}
                  onChange={(event) => onChange({ ...figure, [key]: event.target.value } as FigureForm)}
                />
              </div>
            ))}
          </div>
          <div className="stack">
            {drawn ? (
              <>
                <FigureView figure={drawn} />
                <p className="hint">Learners who cannot see it hear: “{figureAlt(drawn)}”</p>
              </>
            ) : (
              <p className="hint">Enter sizes above zero to see the figure.</p>
            )}
          </div>
        </>
      ) : null}
      <p className="err" role="alert">{error ?? ""}</p>
    </fieldset>
  )
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/admin && npx vitest run src/components/FigureEditor.test.tsx && pnpm exec frontend-lint packages/admin/src`
Expected: PASS. (The error paragraph stays mounted so a screen reader announces a message that appears later.)

- [ ] **Step 5: Commit**

```bash
git add packages/admin/src/components
git commit -m "feat(admin): figure editor with live preview and text alternative"
```

---

## Interfaces for later plans (this file's output, used by `-c2` onward)

- Admin libs: `lib/problem.ts` (`problemOf`, `isDraftChanged`, `describeProblem`), `lib/quiz-api.ts` (every draft and lifecycle call, ids URL-encoded), `lib/media-api.ts` (`listMedia`, `previewUrl`, `getUploadTicket`, `uploadMedia`, `checkUpload`, `kindOfFile`, `UploadFailure`), `lib/question-form.ts` (`QuestionForm`, `checkQuestionForm`, `toAddBody`, `toPatchBody`, `formFromQuestion`, `emptyQuestionForm`, figure form helpers), `lib/formula.ts` (`renderInlineHtml`, `renderTex`).
- Components: `FigureView`, `FormulaPreview`, `LearnerPreview`, `FigureEditor`; test fixtures `versionDetail`, `questionOf`, `IDS` in `src/test/fixtures.ts`; icons for every later screen; `renderWithRouter` knows every route this plan adds.
- The Phase 1b API client must keep the whole problem body on `ApiError.problem` (`revision`, `violations`, `issues` survive); Task 27 checks it.

## Self-review

- Spec coverage here: the figure editor with live preview and text alternative, the formula preview and learner preview pieces, the form checks (including `figure_mismatch` before sending) and the clients every later screen uses. The screens themselves are in `-c2` to `-c4`.
- Placeholders: none. Names (`apply`, `problemOf`, `toPatchBody`, `FigureForm`) are used with the same spelling in every later file.
