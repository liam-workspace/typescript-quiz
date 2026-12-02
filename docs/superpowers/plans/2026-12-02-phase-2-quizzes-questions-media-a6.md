# Phase 2 (a6): Quizzes, Questions and Media, Audit Completeness, OpenAPI and the Learner App

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish the server and learner side: every admin change (including the math import and the attempt read) audited with the admin subject and client id, the contract documenting every Phase 2 route and checked against the code, and the learner app drawing geometry figures with their text alternative.

**Architecture:** The two audit writers that bypassed `insertAdminAudit` move to it, and one end-to-end test walks every changing route and proves the set of audit actions and the actor on each row. `openapi.yaml` gets the new operations and schemas, and a test compares the controllers' routes to the contract. The learner app renders `figureHtml` (validated numbers only) through a small stateless `FigureView` and treats `geometry` like reading.

**Tech Stack:** NestJS 11, Vitest 4 with supertest and Testcontainers, `@redocly/cli` (`pnpm lint:api`), React 19 with Testing Library for the learner app.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 2: Lifecycle, Draft editing, Concurrency, Publication checks, API, Media upload, Surfaces, Geometry figures, Data; Errors and audit; Testing). Earlier plans, executed before this one: `2026-12-02-phase-1-security-and-admin-mcp.md` (token policy, guards, `AuditActor`/`insertAdminAudit`, `GET /api/admin/me`, MCP read tools and `defineTool`), `2026-12-02-phase-1b-admin-app-split.md` (`packages/admin` shell and API client) and `2026-12-02-phase-1b-part-2-admin-ui-kit-and-screens.md` (UI kit, quizzes/results/learners screens; read its "Interfaces" section first).

**This plan is split by layer into ordered files** (task numbers are continuous, execute in this order):
  - `2026-12-02-phase-2-quizzes-questions-media-a.md`: Tasks 1-3, the shared figure renderer, interchange schema and draft contract in `@pp/common`
  - `2026-12-02-phase-2-quizzes-questions-media-a2.md`: Tasks 4-8, migration 1018 and the database core: lock and revision, version read, create, archive, delete, revise
  - `2026-12-02-phase-2-quizzes-questions-media-a3.md`: Tasks 9-11, draft editing in the database: settings, sections, groups, questions, reorder
  - `2026-12-02-phase-2-quizzes-questions-media-a4.md`: Tasks 12-15, validation and publish by revision, admin reads, media upload tickets, archived-quiz rules
  - `2026-12-02-phase-2-quizzes-questions-media-a5.md`: Tasks 16-18, the HTTP API: lifecycle, draft content, media library and upload tickets
  - `2026-12-02-phase-2-quizzes-questions-media-a6.md`: Tasks 19-21, audit completeness, OpenAPI and the learner app (geometry and figures) (this file)
  - `2026-12-02-phase-2-quizzes-questions-media-b.md`: Tasks 22-26, the MCP write tools
  - `2026-12-02-phase-2-quizzes-questions-media-c.md`: Tasks 27-30, the admin app foundations: API clients, form model, previews, figure editor
  - `2026-12-02-phase-2-quizzes-questions-media-c2.md`: Tasks 31-33, the admin app: editor shell, create/import/export, quiz page and publish
  - `2026-12-02-phase-2-quizzes-questions-media-c3.md`: Tasks 34-36, the admin app: section, group and question forms, questions list
  - `2026-12-02-phase-2-quizzes-questions-media-c4.md`: Tasks 37-39, the admin app: media, the browser upload page, nav and the final gate

**Earlier file:** `2026-12-02-phase-2-quizzes-questions-media-a5.md` (must be executed first; its "Interfaces for later plans" lists what this file consumes). **This file is continued by `2026-12-02-phase-2-quizzes-questions-media-b.md`.**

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

1. A refused change (stale revision, figure mismatch) writes no audit row; every accepted one writes exactly one, with the admin subject and the client id, including an upload made with only the one-time token. Task 19.
2. An archived quiz is gone from the learner's library and brief and takes no new attempt, yet a learner with an attempt in progress still sees it and resumes it. Task 19.
3. A route added without an OpenAPI entry fails a test, so the contract cannot silently fall behind. Task 20.
4. A cached or hand-edited figure that is not valid draws nothing in the learner app (no broken picture, no thrown error). Task 21 (`FigureView`).
5. The Geometry label exists in all six languages, so the section chip, library card and navigator never show a raw key. Task 21 (`locale-parity`).

## File structure

- `packages/server`: modify `src/admin/{admin.service,admin.controller}.ts`; tests `admin-audit-coverage.e2e.test.ts`, `archived-quiz.e2e.test.ts`, `openapi-routes.e2e.test.ts` (new), `admin.e2e.test.ts` (adapt).
- `packages/db`: `src/repositories/test-import.repository.ts` (math import audit), `test/math-generation.repository.test.ts`.
- `docs/api/openapi.yaml`.
- `packages/app/src`: create `components/FigureView.tsx` (+ test); modify `lib/api-types.ts`, `components/{ReadingRunner,QuestionNavigator,LibraryTestCard,Icon}.tsx`, `pages/attempts.$attemptId.{run,review,result}.tsx`, `index.css`, `locales/*/runner.json` and the tests named in Task 21.

---

### Task 19: Audit completeness: the math import and attempt detail join the actor form; every change proven

**Files:**
- Modify: `packages/db/src/repositories/test-import.repository.ts`, `packages/db/test/math-generation.repository.test.ts`, `packages/server/src/admin/{admin.service,admin.controller}.ts`, `packages/server/test/admin.e2e.test.ts`
- Test: `packages/server/test/admin-audit-coverage.e2e.test.ts`, `packages/server/test/archived-quiz.e2e.test.ts`

**Interfaces:**
- Consumes: `insertAdminAudit`, `AuditActor` (Phase 1), the endpoints of Tasks 16 to 18.
- Produces: `importApprovedMathCandidates(pool, { ...doc, candidateIds, actor })` (the field `adminSubject` is gone) audits `math_candidates_imported` through `insertAdminAudit` in the import transaction; `AdminService.attemptDetail(attemptId, actor)` audits `attempt_detail_viewed` through `insertAdminAudit`. After this task EVERY admin change and the attempt read carry the admin subject and the client id in `admin_audit_log`, written in the same transaction as the change (the attempt read is a read, so its row is written before the answers are returned, as before).

- [ ] **Step 1: Write the failing tests**

`packages/server/test/admin-audit-coverage.e2e.test.ts`:

```ts
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { PgPool } from "@liam-workspace/node-postgres"
import { testDocumentSchema } from "@pp/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { adminApi, MCP_CLIENT, type AdminApi } from "./helpers/admin-api.js"
import { createTestApp, type TestApp } from "./helpers/app.js"

const SUB = "oidc|audit-everything"
const doc = (slug: string) =>
  testDocumentSchema.parse({
    title: "Audited", slug, durationSeconds: 60,
    sections: [{
      title: "S", type: "reading", durationSeconds: 60, navigation: "free", allowAnswerChange: true, playback: null,
      groups: [{ questions: [{ questionKey: "q1", prompt: "Q?", type: "single_choice", points: 1, choices: [{ label: "y", isCorrect: true }, { label: "n", isCorrect: false }] }] }],
    }],
  })
const choices = [{ label: "y", isCorrect: true }, { label: "n", isCorrect: false }]

describe("every admin change is audited with the admin and the client", () => {
  let app: TestApp | undefined
  let a: AdminApi | undefined
  let mediaRoot = ""

  beforeAll(async () => {
    mediaRoot = await mkdtemp(join(tmpdir(), "pp-audit-all-"))
    process.env.MEDIA_ROOT = mediaRoot
    app = await createTestApp()
    a = await adminApi(app, SUB)
  })
  afterAll(async () => {
    await app?.close()
    await rm(mediaRoot, { recursive: true, force: true })
    delete process.env.MEDIA_ROOT
  })

  const sql = () => app!.get<PgPool>(REQUEST_POOL)
  const count = async () => (await sql().query(`SELECT 1 FROM admin_audit_log`)).rowCount

  it("leaves one row per change, naming the subject and the client, and none for a refused change", async () => {
    const api = a!
    const made = (await api.post("/tests").send({ title: "Audit me" }).expect(201)).body
    const s = (await api.post(`/drafts/${made.versionId}/sections`).send({ revision: 1, title: "S", type: "geometry", durationSeconds: 60, navigation: "free", allowAnswerChange: true }).expect(201)).body
    await api.patch(`/drafts/${made.versionId}/sections/${s.id}`).send({ revision: 2, title: "S2" }).expect(200)
    const g = (await api.post(`/drafts/${made.versionId}/groups`).send({ revision: 3, sectionId: s.id }).expect(201)).body
    await api.patch(`/drafts/${made.versionId}/groups/${g.id}`).send({ revision: 4, stimulus: { type: "passage", bodyText: "x" } }).expect(200)
    const q1 = (await api.post(`/drafts/${made.versionId}/questions`).send({ revision: 5, groupId: g.id, prompt: "One?", type: "single_choice", points: 1, choices }).expect(201)).body
    const q2 = (await api.post(`/drafts/${made.versionId}/questions`).send({ revision: 6, groupId: g.id, prompt: "Two?", type: "single_choice", points: 1, choices }).expect(201)).body
    await api.patch(`/drafts/${made.versionId}/questions/${q1.id}`).send({ revision: 7, prompt: "One!" }).expect(200)
    await api.put(`/drafts/${made.versionId}/order`).send({ revision: 8, questions: { [g.id]: [q2.id, q1.id] } }).expect(200)
    await api.patch(`/drafts/${made.versionId}`).send({ revision: 9, title: "Audit me 2" }).expect(200)

    const before = await count()
    await api.patch(`/drafts/${made.versionId}`).send({ revision: 1, title: "stale" }).expect(409)
    await api.post(`/drafts/${made.versionId}/questions`).send({ revision: 10, groupId: g.id, prompt: "What is the area?", type: "single_choice", points: 1, choices, figure: { kind: "rect", w: 2, h: 2 } }).expect(422)
    expect(await count()).toBe(before)

    await api.del(`/drafts/${made.versionId}/questions/${q2.id}?revision=10`).expect(200)
    await api.del(`/drafts/${made.versionId}/groups/${g.id}?revision=11`).expect(200)
    await api.del(`/drafts/${made.versionId}/sections/${s.id}?revision=12`).expect(200)
    await api.put(`/tests/${made.testId}/archive`).expect(200)
    await api.del(`/tests/${made.testId}/archive`).expect(200)
    await api.del(`/tests/${made.testId}`).expect(200)

    const imported = (await api.post("/tests/import").send(doc("audited-import")).expect(201)).body
    await api.post(`/tests/${imported.testId}/publish`).send({ revision: 1 }).expect(200)
    const revised = (await api.post(`/tests/${imported.testId}/draft`).expect(201)).body
    await api.del(`/tests/${imported.testId}/draft?revision=${revised.revision}`).expect(200)

    const t = (await api.post("/media/upload-tickets").send({ kind: "audio", mimeType: "audio/mpeg" }).expect(201)).body
    await request(app!.http.getHttpServer() as App).post("/api/media-uploads").set("Authorization", `Upload ${t.token}`)
      .attach("file", Buffer.from(`audit-${Date.now()}`), { filename: "a.mp3", contentType: "audio/mpeg" }).expect(201)

    const rows = await sql().query<{ action: string; admin_subject: string; metadata: { clientId?: string } }>(
      `SELECT action, admin_subject, metadata FROM admin_audit_log`,
    )

    expect([...new Set(rows.rows.map((r) => r.action))].sort()).toEqual([
      "draft_deleted", "draft_question_updated", "draft_reordered", "draft_revised", "draft_updated",
      "group_added", "group_removed", "group_updated", "media_upload_ticket_completed", "media_upload_ticket_created",
      "media_uploaded", "question_added", "question_removed", "section_added", "section_removed", "section_updated",
      "test_archived", "test_created", "test_deleted", "test_imported", "test_published", "test_unarchived",
    ])
    expect(rows.rows.every((r) => r.admin_subject === SUB && r.metadata.clientId === MCP_CLIENT)).toBe(true)
  })
})
```

`packages/server/test/archived-quiz.e2e.test.ts`:

```ts
import { testDocumentSchema } from "@pp/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { adminApi, type AdminApi } from "./helpers/admin-api.js"
import { createTestApp, type TestApp } from "./helpers/app.js"
import { provisionStudent } from "./helpers/write-fixture.js"

describe("an archived quiz, seen by a learner", () => {
  let app: TestApp | undefined
  let a: AdminApi | undefined

  beforeAll(async () => {
    app = await createTestApp()
    a = await adminApi(app)
  })
  afterAll(async () => {
    await app?.close()
  })

  it("leaves the library, takes no new attempt, and lets a started attempt carry on", async () => {
    const slug = "archive-visible"
    const imported = (await a!.post("/tests/import").send(testDocumentSchema.parse({
      title: "Archive me", slug, durationSeconds: 60,
      sections: [{ title: "R", type: "reading", durationSeconds: 60, navigation: "free", allowAnswerChange: true, playback: null,
        groups: [{ questions: [{ questionKey: "q1", prompt: "Q?", type: "single_choice", points: 1, choices: [{ label: "y", isCorrect: true }, { label: "n", isCorrect: false }] }] }] }],
    })).expect(201)).body

    await a!.post(`/tests/${imported.testId}/publish`).send({ revision: 1 }).expect(200)

    const { token } = await provisionStudent(app!, "oidc|archive-learner")
    const http = () => app!.http.getHttpServer() as App
    const learner = (verb: "get" | "post", path: string) => request(http())[verb](`/api/${path}`).set("Authorization", `Bearer ${token}`)
    const listed = async () => ((await learner("get", "tests").expect(200)).body.tests as Array<{ slug: string }>).map((t) => t.slug)

    expect(await listed()).toContain(slug)
    await a!.put(`/tests/${imported.testId}/archive`).expect(200)
    expect(await listed()).not.toContain(slug)
    expect((await learner("get", `tests/${slug}`).expect(404)).body.type).toBe("test_not_found")
    await learner("post", "attempts").send({ slug }).expect(404)

    await a!.del(`/tests/${imported.testId}/archive`).expect(200)
    const started = await learner("post", "attempts").send({ slug }).expect(201)
    await a!.put(`/tests/${imported.testId}/archive`).expect(200)

    expect(await listed()).not.toContain(slug)
    expect((await learner("get", `tests/${slug}`).expect(200)).body.inProgressAttemptId).toBe(started.body.id)

    const resumed = await learner("post", "attempts").send({ slug }).expect(200)

    expect(resumed.body).toMatchObject({ id: started.body.id, resumed: true })
  })
})
```

Also adapt (they run in the same command):
- `packages/db/test/math-generation.repository.test.ts` line ~98: `adminSubject: "admin"` becomes `actor: { subject: "admin", clientId: null }`; any assertion on that audit row's `metadata` becomes `toMatchObject` (it now also holds `clientId`).
- `packages/server/test/admin.e2e.test.ts`: the math import tests that read `math_candidates_imported` rows and the attempt-detail audit test (`attempt_detail_viewed`, around line 1246) keep their `admin_subject`, `action`, `resource_type`, `resource_id` assertions; where they compare `metadata`, use `toMatchObject` (the rows now also carry `clientId`), and the "rolls back every import row when the final audit insert fails" test is unchanged (it intercepts `INSERT INTO admin_audit_log`, which `insertAdminAudit` still runs).

Also tighten the math-import audit assertion in `packages/db/test/math-generation.repository.test.ts` (or the server e2e test that reads the `math_candidates_imported` row) to expect `metadata` to contain `clientId`, and the `attempt_detail_viewed` assertion in `admin.e2e.test.ts` to expect `metadata: { clientId: expect.any(String) }`: those two rows are the ones still written without a client id.

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/math-generation.repository.test.ts`
Expected: FAIL (`actor` is not an input yet: the import still reads `adminSubject` and writes its audit row without a client id). The two new server tests (`admin-audit-coverage`, `archived-quiz`) pass already, since Tasks 15 to 18 made their changes audited and archived quizzes invisible; they are here as the proof that nothing is missing, and they must stay green through this task.

- [ ] **Step 3: Implement.**

`test-import.repository.ts`: import `insertAdminAudit, type AuditActor` from `./admin-audit.repository.js` (already imported if Phase 1 added it); change `MathImportInput`'s `adminSubject: string` to `actor: AuditActor`; replace the final audit statement (`INSERT INTO admin_audit_log (admin_subject,action,resource_type,resource_id,metadata) VALUES ($1,'math_candidates_imported','test_version',$2,$3::jsonb)` and its parameter array) with:

```ts
    await insertAdminAudit(tx, input.actor, {
      action: "math_candidates_imported",
      resourceType: "test_version",
      resourceId: result.versionId,
      metadata: { candidateIds: input.candidateIds },
    })
```

`admin.service.ts`: `importApprovedMathCandidates(body: unknown, actor: AuditActor)` passes `{ ...parsed.data, actor }` and returns `{ ...result, revision: 1 }`; `attemptDetail(attemptId: string, actor: AuditActor)` replaces its raw insert with

```ts
    await insertAdminAudit(this.readPool, actor, {
      action: "attempt_detail_viewed",
      resourceType: "attempt",
      resourceId: attemptId,
    })
```

(import `insertAdminAudit` from `@pp/db/admin`; Phase 1 exports it). `admin.controller.ts`: pass `actorOf(request)` in both handlers instead of `request.claims.sub`.

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/db build && cd packages/db && npx vitest run test/math-generation.repository.test.ts && cd ../server && npx vitest run test/admin-audit-coverage.e2e.test.ts test/archived-quiz.e2e.test.ts test/admin.e2e.test.ts`
Expected: PASS. The coverage test's final assertion is the one that proves "admin subject and client id on every row, including the ticket upload made with only the token".

- [ ] **Step 5: Commit**

```bash
git add packages/db packages/server
git commit -m "feat: math import and attempt detail audit through the actor form; every admin change proven audited"
```

---

### Task 20: OpenAPI for every Phase 2 change, with a route-versus-contract test

**Files:**
- Modify: `docs/api/openapi.yaml`
- Test: `packages/server/test/openapi-routes.e2e.test.ts`

**Interfaces:**
- Consumes: the routes of Tasks 16 to 18, `SectionType` (already has `geometry`, Task 4).
- Produces: every new route as an operation; schemas `Figure`, `RevisionResult`, `DraftViolation`, `ValidationResult`, `VersionDetail`, `CreateQuizRequest`, `PatchDraftRequest`, `SectionFields`, `AddSectionRequest`, `UpdateSectionRequest`, `AddGroupRequest`, `UpdateGroupRequest`, `AddQuestionRequest`, `ReorderRequest`, `PublishRequest`, `AdminMediaItem`, `AdminMediaPage`, `UploadTicketRequest`, `UploadTicketCreated`, `UploadTicketStatus`, `TicketUploadResult`; the changed `DraftQuestionPatch`, `AdminTestSummary`, `AdminTestDetail`, `AdminQuestion`, `ImportResult`, `MediaAsset`, `Question`, `ReviewItem`, `TestDocument`; the publish and upload operations. The MCP tools of file b cite these path keys as their `contractPath`.

- [ ] **Step 1: Write the failing test** `packages/server/test/openapi-routes.e2e.test.ts`

```ts
import "reflect-metadata"
import { readFileSync } from "node:fs"
import { ModulesContainer } from "@nestjs/core"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createTestApp, type TestApp } from "./helpers/app.js"

const PATH_METADATA = "path"
const METHOD_METADATA = "method"
const VERBS = ["get", "post", "put", "delete", "patch"]
// The controllers this phase added or changed. Older admin routes are covered by their own plans.
const OWNED = new Set(["DraftsController", "AdminMediaController", "MediaUploadController"])

const spec = readFileSync(new URL("../../../docs/api/openapi.yaml", import.meta.url), "utf8")

/** `/admin/tests/{testId}/draft` and `/admin/tests/{}/draft` are the same shape. */
const shape = (path: string) => path.replace(/\{[^}]+\}/gu, "{}").replace(/:[A-Za-z]+/gu, "{}")

function specOperations(): Set<string> {
  const ops = new Set<string>()
  let current = ""

  for (const line of spec.split("\n")) {
    const path = /^ {2}(\/[^\s:]*):\s*$/u.exec(line)
    const verb = /^ {4}(get|post|put|delete|patch):\s*$/u.exec(line)

    if (path) {
      current = shape(path[1])
    } else if (verb && current) {
      ops.add(`${verb[1]} ${current}`)
    }
  }

  return ops
}

describe("openapi.yaml covers the routes this phase added", () => {
  let app: TestApp | undefined

  beforeAll(async () => {
    app = await createTestApp()
  })
  afterAll(async () => {
    await app?.close()
  })

  it("lists every route of the owned controllers", () => {
    const documented = specOperations()
    const missing: string[] = []
    let seen = 0

    for (const module of app!.http.get(ModulesContainer).values()) {
      for (const wrapper of module.controllers.values()) {
        const controller = wrapper.metatype as (new () => object) | null

        if (!controller || !OWNED.has(controller.name)) {
          continue
        }

        const base = String(Reflect.getMetadata(PATH_METADATA, controller) ?? "")
        const prototype = controller.prototype as Record<string, unknown>

        for (const name of Object.getOwnPropertyNames(prototype)) {
          const handler = prototype[name]

          if (typeof handler !== "function" || Reflect.getMetadata(METHOD_METADATA, handler) === undefined) {
            continue
          }

          const verb = VERBS[Reflect.getMetadata(METHOD_METADATA, handler) as number]
          const sub = String(Reflect.getMetadata(PATH_METADATA, handler) ?? "")
          const path = shape(`/${[base, sub].filter(Boolean).join("/")}`)

          seen += 1

          if (!documented.has(`${verb} ${path}`)) {
            missing.push(`${verb} ${path}`)
          }
        }
      }
    }

    expect(seen).toBeGreaterThan(20)
    expect(missing).toEqual([])
  })
})
```

(`/media-uploads` has no `/admin` prefix; the controller path `media-uploads` becomes `/media-uploads`, which the spec below declares.)

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/server && npx vitest run test/openapi-routes.e2e.test.ts`
Expected: FAIL with the list of undocumented operations (`post /admin/tests`, `delete /admin/tests/{}`, ...).

- [ ] **Step 3: Edit `docs/api/openapi.yaml`.** Every block below is inserted or replaces text at the named anchor (use the editor's find; each anchor occurs once).

**3a. Paths.** Insert immediately BEFORE the line `components:` (a blank line separates it from the last path). The first operation (`get`) belongs to the existing `/admin/media:` item, so it is indented four spaces and must directly follow the existing `post` block:

```yaml
    get:
      tags: [Admin]
      operationId: listMedia
      summary: List the media library
      parameters:
        - { $ref: "#/components/parameters/AdminLimit" }
        - { $ref: "#/components/parameters/Cursor" }
        - { $ref: "#/components/parameters/AdminSearch" }
        - name: kind
          in: query
          schema: { $ref: "#/components/schemas/MediaKind" }
      responses:
        "200":
          description: Newest first. `usedBy` counts the stimuli that cite the file.
          content: { application/json: { schema: { $ref: "#/components/schemas/AdminMediaPage" } } }
        "400": { $ref: "#/components/responses/InvalidBody" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }

  /admin/media/{id}/preview-url:
    get:
      tags: [Admin]
      operationId: previewMedia
      summary: A signed, ten-minute URL to play or show one file
      parameters:
        - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
      responses:
        "200":
          description: Relative to the API host.
          content:
            application/json:
              schema:
                type: object
                required: [url, expiresAt]
                properties:
                  url: { type: string }
                  expiresAt: { type: string, format: date-time }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }

  /admin/media/upload-tickets:
    post:
      tags: [Admin]
      operationId: createUploadTicket
      summary: Start an upload that another client (Claude, a shell) completes
      description: |
        Returns the one-time token ONCE. Only its SHA-256 is stored; the ticket expires after ten
        minutes, works once, and is bound to the kind and MIME type. Two ways to send the file:
        `curl` with `Authorization: Upload <token>` to `POST /media-uploads`, or the browser page at
        `browserUrl` (the admin signs in and chooses the file).
      requestBody:
        required: true
        content: { application/json: { schema: { $ref: "#/components/schemas/UploadTicketRequest" } } }
      responses:
        "201":
          description: Ticket created.
          content: { application/json: { schema: { $ref: "#/components/schemas/UploadTicketCreated" } } }
        "400": { $ref: "#/components/responses/InvalidBody" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }

  /admin/media/upload-tickets/{ticketId}:
    get:
      tags: [Admin]
      operationId: getUploadTicket
      summary: Check an upload ticket and, once used, the media it produced
      parameters:
        - { name: ticketId, in: path, required: true, schema: { type: string, format: uuid } }
      responses:
        "200":
          description: Status is derived: `used` wins over `expired`.
          content: { application/json: { schema: { $ref: "#/components/schemas/UploadTicketStatus" } } }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }

  /media-uploads:
    post:
      tags: [Admin]
      operationId: uploadWithTicket
      summary: Add one media file with a one-time upload token
      description: |
        `Authorization: Upload <token>` (not a bearer token). Checked by a guard BEFORE the body is
        read. The ticket is marked used in the same transaction as the media row, so a failed upload can
        be retried. Identical bytes resolve the ticket to the existing asset (`duplicate: true`). The
        token can add one media file and nothing else.
      security: [{ uploadTicket: [] }]
      requestBody:
        required: true
        content:
          multipart/form-data:
            schema:
              type: object
              required: [file]
              properties:
                file: { type: string, format: binary }
      responses:
        "201":
          description: Stored, or resolved to the existing identical file.
          content: { application/json: { schema: { $ref: "#/components/schemas/TicketUploadResult" } } }
        "401": { description: Missing or unknown upload token (invalid_upload_token)., content: { application/problem+json: { schema: { $ref: "#/components/schemas/Problem" } } } }
        "409": { description: The ticket was already used (upload_ticket_used)., content: { application/problem+json: { schema: { $ref: "#/components/schemas/Problem" } } } }
        "410": { description: The ticket expired (upload_ticket_expired)., content: { application/problem+json: { schema: { $ref: "#/components/schemas/Problem" } } } }
        "413": { description: File too large (file_too_large)., content: { application/problem+json: { schema: { $ref: "#/components/schemas/Problem" } } } }
        "415": { description: The file type does not match the ticket (mime_kind_mismatch); the ticket stays usable., content: { application/problem+json: { schema: { $ref: "#/components/schemas/Problem" } } } }

  /admin/versions/{versionId}:
    get:
      tags: [Admin]
      operationId: getVersion
      summary: One version with every id, the answer key and the draft revision
      parameters:
        - { $ref: "#/components/parameters/VersionId" }
      responses:
        "200":
          description: Published or draft.
          content: { application/json: { schema: { $ref: "#/components/schemas/VersionDetail" } } }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }

  /admin/tests/{testId}/draft:
    post:
      tags: [Admin]
      operationId: reviseTest
      summary: Clone the published version into a new draft
      description: One draft per quiz. Copies sections, instructions, stimuli, groups, questions with the same `question_key`, choices, tags, worked solutions and figures, in the database.
      parameters:
        - { $ref: "#/components/parameters/TestIdPath" }
      responses:
        "201":
          description: The new draft, at revision 1.
          content:
            application/json:
              schema:
                type: object
                required: [testId, versionId, version, revision]
                properties:
                  testId: { type: string, format: uuid }
                  versionId: { type: string, format: uuid }
                  version: { type: integer }
                  revision: { type: integer }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
        "409": { description: A draft already exists (draft_exists) or the quiz was never published (no_published_version)., content: { application/problem+json: { schema: { $ref: "#/components/schemas/Problem" } } } }
    delete:
      tags: [Admin]
      operationId: deleteDraft
      summary: Delete the draft (only beside a published version)
      description: Releases math candidates that point at the removed draft so they can be imported again.
      parameters:
        - { $ref: "#/components/parameters/TestIdPath" }
        - { $ref: "#/components/parameters/RevisionQuery" }
      responses:
        "200":
          description: Deleted.
          content:
            application/json:
              schema:
                type: object
                required: [testId, deletedVersion, releasedCandidates]
                properties:
                  testId: { type: string }
                  deletedVersion: { type: integer }
                  releasedCandidates: { type: integer }
        "400": { $ref: "#/components/responses/InvalidBody" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
        "409": { $ref: "#/components/responses/DraftConflict" }

  /admin/tests/{testId}/archive:
    put:
      tags: [Admin]
      operationId: archiveTest
      summary: Hide the quiz from the library and stop new attempts
      description: Past results stay visible and attempts in progress can finish. Idempotent.
      parameters:
        - { $ref: "#/components/parameters/TestIdPath" }
      responses:
        "200": { $ref: "#/components/responses/Archived" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
    delete:
      tags: [Admin]
      operationId: unarchiveTest
      summary: Put the quiz back in the library
      parameters:
        - { $ref: "#/components/parameters/TestIdPath" }
      responses:
        "200": { $ref: "#/components/responses/Archived" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }

  /admin/drafts/{versionId}:
    patch:
      tags: [Admin]
      operationId: patchDraft
      summary: Change the draft's title or level
      parameters:
        - { $ref: "#/components/parameters/VersionId" }
      requestBody:
        required: true
        content: { application/json: { schema: { $ref: "#/components/schemas/PatchDraftRequest" } } }
      responses:
        "200": { $ref: "#/components/responses/Revised" }
        "400": { $ref: "#/components/responses/InvalidBody" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
        "409": { $ref: "#/components/responses/DraftConflict" }

  /admin/drafts/{versionId}/validation:
    get:
      tags: [Admin]
      operationId: validateDraft
      summary: Dry run of the publication checks
      parameters:
        - { $ref: "#/components/parameters/VersionId" }
      responses:
        "200":
          description: The same violations `publish` would refuse with.
          content: { application/json: { schema: { $ref: "#/components/schemas/ValidationResult" } } }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }

  /admin/drafts/{versionId}/sections:
    post:
      tags: [Admin]
      operationId: addSection
      summary: Add a section at the end
      parameters:
        - { $ref: "#/components/parameters/VersionId" }
      requestBody:
        required: true
        content: { application/json: { schema: { $ref: "#/components/schemas/AddSectionRequest" } } }
      responses:
        "201":
          description: Added.
          content: { application/json: { schema: { $ref: "#/components/schemas/CreatedRevision" } } }
        "400": { $ref: "#/components/responses/InvalidBody" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
        "409": { $ref: "#/components/responses/DraftConflict" }

  /admin/drafts/{versionId}/sections/{sectionId}:
    patch:
      tags: [Admin]
      operationId: updateSection
      summary: Change a section (the playback rules may only stay as tight as its stimuli)
      parameters:
        - { $ref: "#/components/parameters/VersionId" }
        - { name: sectionId, in: path, required: true, schema: { type: string, format: uuid } }
      requestBody:
        required: true
        content: { application/json: { schema: { $ref: "#/components/schemas/UpdateSectionRequest" } } }
      responses:
        "200": { $ref: "#/components/responses/Revised" }
        "400": { $ref: "#/components/responses/InvalidBody" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
        "409": { $ref: "#/components/responses/DraftConflict" }
        "422": { $ref: "#/components/responses/DraftRefused" }
    delete:
      tags: [Admin]
      operationId: removeSection
      summary: Remove a section and everything in it
      parameters:
        - { $ref: "#/components/parameters/VersionId" }
        - { name: sectionId, in: path, required: true, schema: { type: string, format: uuid } }
        - { $ref: "#/components/parameters/RevisionQuery" }
      responses:
        "200": { $ref: "#/components/responses/Revised" }
        "400": { $ref: "#/components/responses/InvalidBody" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
        "409": { $ref: "#/components/responses/DraftConflict" }

  /admin/drafts/{versionId}/groups:
    post:
      tags: [Admin]
      operationId: addGroup
      summary: Add a question group (with its stimulus) at the end of a section
      parameters:
        - { $ref: "#/components/parameters/VersionId" }
      requestBody:
        required: true
        content: { application/json: { schema: { $ref: "#/components/schemas/AddGroupRequest" } } }
      responses:
        "201":
          description: Added.
          content: { application/json: { schema: { $ref: "#/components/schemas/CreatedRevision" } } }
        "400": { $ref: "#/components/responses/InvalidBody" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
        "409": { $ref: "#/components/responses/DraftConflict" }
        "422": { $ref: "#/components/responses/DraftRefused" }

  /admin/drafts/{versionId}/groups/{groupId}:
    patch:
      tags: [Admin]
      operationId: updateGroup
      summary: Replace a group's stimulus (null removes it)
      parameters:
        - { $ref: "#/components/parameters/VersionId" }
        - { name: groupId, in: path, required: true, schema: { type: string, format: uuid } }
      requestBody:
        required: true
        content: { application/json: { schema: { $ref: "#/components/schemas/UpdateGroupRequest" } } }
      responses:
        "200": { $ref: "#/components/responses/Revised" }
        "400": { $ref: "#/components/responses/InvalidBody" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
        "409": { $ref: "#/components/responses/DraftConflict" }
        "422": { $ref: "#/components/responses/DraftRefused" }
    delete:
      tags: [Admin]
      operationId: removeGroup
      summary: Remove a group and its questions
      parameters:
        - { $ref: "#/components/parameters/VersionId" }
        - { name: groupId, in: path, required: true, schema: { type: string, format: uuid } }
        - { $ref: "#/components/parameters/RevisionQuery" }
      responses:
        "200": { $ref: "#/components/responses/Revised" }
        "400": { $ref: "#/components/responses/InvalidBody" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
        "409": { $ref: "#/components/responses/DraftConflict" }

  /admin/drafts/{versionId}/questions:
    post:
      tags: [Admin]
      operationId: addQuestion
      summary: Add a question to a group
      description: '`questionKey` is generated when omitted and never changes. A `figure` must agree with the marked answer for the recognised prompts (`figure_mismatch`, `invalid_figure`: 422).'
      parameters:
        - { $ref: "#/components/parameters/VersionId" }
      requestBody:
        required: true
        content: { application/json: { schema: { $ref: "#/components/schemas/AddQuestionRequest" } } }
      responses:
        "201":
          description: Added.
          content:
            application/json:
              schema:
                type: object
                required: [id, questionKey, revision]
                properties:
                  id: { type: string, format: uuid }
                  questionKey: { type: string }
                  revision: { type: integer }
        "400": { $ref: "#/components/responses/InvalidBody" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
        "409": { $ref: "#/components/responses/DraftConflict" }
        "422": { $ref: "#/components/responses/DraftRefused" }

  /admin/drafts/{versionId}/questions/{questionId}:
    delete:
      tags: [Admin]
      operationId: removeQuestion
      summary: Remove a question (a question with a verified solution may be removed)
      parameters:
        - { $ref: "#/components/parameters/VersionId" }
        - { name: questionId, in: path, required: true, schema: { type: string, format: uuid } }
        - { $ref: "#/components/parameters/RevisionQuery" }
      responses:
        "200": { $ref: "#/components/responses/Revised" }
        "400": { $ref: "#/components/responses/InvalidBody" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
        "409": { $ref: "#/components/responses/DraftConflict" }

  /admin/drafts/{versionId}/order:
    put:
      tags: [Admin]
      operationId: reorderDraft
      summary: Reorder sections, the groups of a section, or the questions of a group
      description: Each list is the complete new order of its container. A question may move to another group by appearing in that group's list. Nothing is written unless the whole request is valid.
      parameters:
        - { $ref: "#/components/parameters/VersionId" }
      requestBody:
        required: true
        content: { application/json: { schema: { $ref: "#/components/schemas/ReorderRequest" } } }
      responses:
        "200": { $ref: "#/components/responses/Revised" }
        "400": { $ref: "#/components/responses/InvalidBody" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
        "409": { $ref: "#/components/responses/DraftConflict" }

```

**3b. `/admin/tests` and `/admin/tests/{testId}` gain operations.** Replace the text `  /admin/tests/{testId}:\n    get:` with:

```yaml
    post:
      tags: [Admin]
      operationId: createTest
      summary: Create a quiz with an empty draft
      requestBody:
        required: true
        content: { application/json: { schema: { $ref: "#/components/schemas/CreateQuizRequest" } } }
      responses:
        "201":
          description: Created. The slug comes from the title when omitted.
          content:
            application/json:
              schema:
                type: object
                required: [testId, versionId, version, revision, slug]
                properties:
                  testId: { type: string, format: uuid }
                  versionId: { type: string, format: uuid }
                  version: { type: integer }
                  revision: { type: integer }
                  slug: { type: string }
        "400": { $ref: "#/components/responses/InvalidBody" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "409": { description: The slug is taken (slug_taken)., content: { application/problem+json: { schema: { $ref: "#/components/schemas/Problem" } } } }
  /admin/tests/{testId}:
    get:
```

and replace `  /admin/questions:\n    get:` with:

```yaml
    delete:
      tags: [Admin]
      operationId: deleteTest
      summary: Delete a quiz that was never published
      description: Removes its draft too and releases math candidates that point at it.
      parameters:
        - { $ref: "#/components/parameters/TestIdPath" }
      responses:
        "200":
          description: Deleted.
          content:
            application/json:
              schema:
                type: object
                required: [testId, releasedCandidates]
                properties:
                  testId: { type: string }
                  releasedCandidates: { type: integer }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
        "404": { $ref: "#/components/responses/NotFound" }
        "409": { description: The quiz was published (quiz_published); archive it instead., content: { application/problem+json: { schema: { $ref: "#/components/schemas/Problem" } } } }
  /admin/questions:
    get:
```

**3c. Publish operation.** Replace `      responses:\n        "200":\n          description: Published.` with:

```yaml
      requestBody:
        required: true
        content: { application/json: { schema: { $ref: "#/components/schemas/PublishRequest" } } }
      responses:
        "200":
          description: Published.
```

add (inside the same operation, next to its `"404"`) `        "409": { $ref: "#/components/responses/DraftConflict" }` by replacing `        "404": { $ref: "#/components/responses/NotFound" }\n        "422":\n          description: Content validation failed; the version stays a draft.` with the same text preceded by that 409 line; and replace the violation `rule` enum and its neighbours:

```
                          properties:
                            questionId: { type: string }
                            sectionId: { type: string }
                            rule:
                              type: string
                              enum:
                                [
                                  too_few_choices,
                                  wrong_correct_count,
                                  missing_media_asset,
                                  duration_mismatch,
                                  capped_image_unviewable,
                                ]
                            detail: { type: string }
```

with

```
                          properties:
                            questionId: { type: string }
                            sectionId: { type: string }
                            groupId: { type: string }
                            rule: { $ref: "#/components/schemas/ViolationRule" }
                            detail: { type: string }
```

**3d. Existing operations.** In `/admin/drafts/{versionId}/questions/{questionId}` (`patchDraftQuestion`): replace `description: Invalid patch (invalid_draft_question_patch) or changed choice IDs (invalid_draft_choices).` with `description: Invalid patch (invalid_draft_question_patch) or a choice id that is not this question's (invalid_draft_choices).`; replace the `"409"` description `Published content (published_version_immutable) or ambiguous rich text (ambiguous_draft_text).` with `The draft changed (draft_changed, with the current revision), published content (published_version_immutable), a verified-solution question (math_question_locked) or ambiguous rich text (ambiguous_draft_text).` and add after that `"409"` block a `"422": { $ref: "#/components/responses/DraftRefused" }` line. In `/admin/media` `post` replace the `kind` property line `                kind: { $ref: "#/components/schemas/MediaKind" }` with that line followed by `                ticketId: { type: string, format: uuid, description: "The browser upload of an upload ticket: completes it, resolving identical bytes to the existing file." }` and change `required: [file, kind]` to `required: [file]` (the kind is the ticket's when `ticketId` is sent; without it `kind` is still required by the service, answered 415).

**3e. Components.** Insert after `  parameters:\n` (directly above `    AdminLimit:`):

```yaml
    VersionId: { name: versionId, in: path, required: true, schema: { type: string, format: uuid } }
    TestIdPath: { name: testId, in: path, required: true, schema: { type: string, format: uuid } }
    RevisionQuery:
      name: revision
      in: query
      required: true
      description: The draft revision you read. A different current revision answers 409 `draft_changed`.
      schema: { type: integer, minimum: 1 }
```

Insert after `  responses:\n` (directly above `    InvalidBody:`):

```yaml
    DraftConflict:
      description: The draft changed since you read it (draft_changed, with the current `revision`), it is published (published_version_immutable), or another rule of the change failed (draft_exists, only_version, math_question_locked, question_key_taken, slug_taken).
      content:
        application/problem+json:
          schema:
            allOf:
              - { $ref: "#/components/schemas/Problem" }
              - type: object
                properties:
                  revision: { type: integer, description: The current revision, on draft_changed. }
    DraftRefused:
      description: The change was refused and nothing was written (validation_failed). Each violation names a rule.
      content:
        application/problem+json:
          schema:
            allOf:
              - { $ref: "#/components/schemas/Problem" }
              - type: object
                required: [violations]
                properties:
                  violations:
                    type: array
                    items: { $ref: "#/components/schemas/DraftViolation" }
    Revised:
      description: Done. `revision` is the draft's new revision.
      content: { application/json: { schema: { $ref: "#/components/schemas/RevisionResult" } } }
    Archived:
      description: The archive state after the call.
      content:
        application/json:
          schema:
            type: object
            required: [testId, archived, archivedAt]
            properties:
              testId: { type: string }
              archived: { type: boolean }
              archivedAt: { type: [string, "null"], format: date-time }
```

Add under `components.securitySchemes` (after `bearerAuth`'s block) `    uploadTicket: { type: apiKey, in: header, name: Authorization, description: "`Upload <token>` from POST /admin/media/upload-tickets." }`.

Insert before `    TestDocument:` (the schema whose description starts "The JSON interchange format"):

```yaml
    Figure:
      description: A geometry figure drawn from numbers (cm). Triangle `a + b < 180`; angle `0 < deg < 180` or `"?"`.
      oneOf:
        - { type: object, required: [kind, w, h], additionalProperties: false, properties: { kind: { const: rect }, w: { type: number, exclusiveMinimum: 0 }, h: { type: number, exclusiveMinimum: 0 } } }
        - { type: object, required: [kind, a, b], additionalProperties: false, properties: { kind: { const: triangle }, a: { type: number, exclusiveMinimum: 0 }, b: { type: number, exclusiveMinimum: 0 } } }
        - { type: object, required: [kind, r], additionalProperties: false, properties: { kind: { const: circle }, r: { type: number, exclusiveMinimum: 0 } } }
        - { type: object, required: [kind, deg], additionalProperties: false, properties: { kind: { const: angle }, deg: { oneOf: [{ type: number, exclusiveMinimum: 0, exclusiveMaximum: 180 }, { const: "?" }] } } }
    ViolationRule:
      type: string
      enum: [too_few_choices, wrong_correct_count, missing_media_asset, duration_mismatch, capped_image_unviewable, no_sections, empty_section, empty_group, invalid_formula, invalid_figure, figure_mismatch, playback_loosened]
    DraftViolation:
      type: object
      required: [rule, detail]
      properties:
        rule: { $ref: "#/components/schemas/ViolationRule" }
        detail: { type: string }
        questionId: { type: string }
        sectionId: { type: string }
        groupId: { type: string }
    RevisionResult:
      type: object
      required: [revision]
      properties:
        revision: { type: integer }
    CreatedRevision:
      type: object
      required: [id, revision]
      properties:
        id: { type: string, format: uuid }
        revision: { type: integer }
    ValidationResult:
      type: object
      required: [versionId, revision, valid, violations]
      properties:
        versionId: { type: string, format: uuid }
        revision: { type: integer }
        valid: { type: boolean }
        violations: { type: array, items: { $ref: "#/components/schemas/DraftViolation" } }
    VersionDetail:
      type: object
      description: Every row of one version with ids, in display order, answer key included.
      required: [versionId, testId, slug, version, revision, published, title, level, durationSeconds, sections]
      properties:
        versionId: { type: string, format: uuid }
        testId: { type: string, format: uuid }
        slug: { type: string }
        version: { type: integer }
        revision: { type: integer }
        published: { type: boolean }
        title: { type: string }
        level: { oneOf: [{ $ref: "#/components/schemas/StudentLevel" }, { type: "null" }] }
        durationSeconds: { type: integer, description: The sum of the section durations, kept by the server. }
        sections:
          type: array
          items:
            type: object
            required: [id, ordinal, title, type, durationSeconds, navigation, allowAnswerChange, playback, instructions, groups]
            properties:
              id: { type: string, format: uuid }
              ordinal: { type: integer }
              title: { type: string }
              type: { $ref: "#/components/schemas/SectionType" }
              durationSeconds: { type: integer }
              navigation: { $ref: "#/components/schemas/NavigationMode" }
              allowAnswerChange: { type: boolean }
              playback: { oneOf: [{ $ref: "#/components/schemas/Playback" }, { type: "null" }] }
              instructions: { type: array, items: { type: string } }
              groups:
                type: array
                items:
                  type: object
                  required: [id, ordinal, stimulus, questions]
                  properties:
                    id: { type: string, format: uuid }
                    ordinal: { type: integer }
                    stimulus:
                      oneOf:
                        - type: object
                          required: [id, type, title, bodyText, mediaFilename, mediaKind, imageSvg, maxPlays, allowPause, allowSeek]
                          properties:
                            id: { type: string, format: uuid }
                            type: { $ref: "#/components/schemas/StimulusType" }
                            title: { type: [string, "null"] }
                            bodyText: { type: [string, "null"] }
                            mediaFilename: { type: [string, "null"] }
                            mediaKind: { oneOf: [{ $ref: "#/components/schemas/MediaKind" }, { type: "null" }] }
                            imageSvg: { type: [string, "null"] }
                            maxPlays: { type: [integer, "null"] }
                            allowPause: { type: [boolean, "null"] }
                            allowSeek: { type: [boolean, "null"] }
                        - { type: "null" }
                    questions:
                      type: array
                      items:
                        type: object
                        required: [id, questionKey, ordinal, prompt, promptBlocks, type, points, tags, figure, locked, solutionBlocks, choices]
                        properties:
                          id: { type: string, format: uuid }
                          questionKey: { type: string }
                          ordinal: { type: integer }
                          prompt: { type: string }
                          promptBlocks: { oneOf: [{ type: array, items: { $ref: "#/components/schemas/ContentBlock" } }, { type: "null" }] }
                          type: { $ref: "#/components/schemas/QuestionType" }
                          points: { type: integer }
                          tags: { type: array, items: { type: string } }
                          figure: { oneOf: [{ $ref: "#/components/schemas/Figure" }, { type: "null" }] }
                          locked: { type: boolean, description: A verified worked solution exists; the text cannot be edited. }
                          solutionBlocks: { oneOf: [{ type: array, items: { $ref: "#/components/schemas/ContentBlock" } }, { type: "null" }] }
                          choices:
                            type: array
                            items:
                              type: object
                              required: [id, label, labelBlocks, isCorrect, imageSvg]
                              properties:
                                id: { type: string, format: uuid }
                                label: { type: string }
                                labelBlocks: { oneOf: [{ type: array, items: { $ref: "#/components/schemas/ContentBlock" } }, { type: "null" }] }
                                isCorrect: { type: boolean }
                                imageSvg: { type: [string, "null"] }
    CreateQuizRequest:
      type: object
      required: [title]
      additionalProperties: false
      properties:
        title: { type: string, minLength: 1, maxLength: 200 }
        slug: { type: string, pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$", maxLength: 80 }
        level: { oneOf: [{ $ref: "#/components/schemas/StudentLevel" }, { type: "null" }] }
    PatchDraftRequest:
      type: object
      required: [revision]
      additionalProperties: false
      minProperties: 2
      properties:
        revision: { type: integer, minimum: 1 }
        title: { type: string, minLength: 1, maxLength: 200 }
        level: { oneOf: [{ $ref: "#/components/schemas/StudentLevel" }, { type: "null" }] }
    SectionFields:
      type: object
      properties:
        title: { type: string, minLength: 1, maxLength: 200 }
        type: { $ref: "#/components/schemas/SectionType" }
        durationSeconds: { type: integer, minimum: 1, maximum: 86400 }
        navigation: { $ref: "#/components/schemas/NavigationMode" }
        allowAnswerChange: { type: boolean }
        playback: { oneOf: [{ $ref: "#/components/schemas/Playback" }, { type: "null" }] }
        instructions: { type: array, maxItems: 20, items: { type: string, minLength: 1, maxLength: 500 } }
    AddSectionRequest:
      allOf:
        - { $ref: "#/components/schemas/SectionFields" }
        - type: object
          required: [revision, title, type, durationSeconds, navigation, allowAnswerChange]
          properties:
            revision: { type: integer, minimum: 1 }
    UpdateSectionRequest:
      allOf:
        - { $ref: "#/components/schemas/SectionFields" }
        - type: object
          required: [revision]
          properties:
            revision: { type: integer, minimum: 1 }
    StimulusInput:
      type: object
      required: [type]
      properties:
        type: { $ref: "#/components/schemas/StimulusType" }
        title: { type: string, minLength: 1 }
        bodyText: { type: string, minLength: 1 }
        mediaFilename: { type: string, minLength: 1, description: The `filename` of a media asset. }
        imageSvg: { type: string, minLength: 1 }
        maxPlays: { type: integer, minimum: 1 }
        allowPause: { type: boolean }
        allowSeek: { type: boolean }
    AddGroupRequest:
      type: object
      required: [revision, sectionId]
      additionalProperties: false
      properties:
        revision: { type: integer, minimum: 1 }
        sectionId: { type: string, format: uuid }
        stimulus: { $ref: "#/components/schemas/StimulusInput" }
    UpdateGroupRequest:
      type: object
      required: [revision, stimulus]
      additionalProperties: false
      properties:
        revision: { type: integer, minimum: 1 }
        stimulus: { oneOf: [{ $ref: "#/components/schemas/StimulusInput" }, { type: "null" }] }
    AddQuestionRequest:
      type: object
      required: [revision, groupId, prompt, type, points, choices]
      additionalProperties: false
      properties:
        revision: { type: integer, minimum: 1 }
        groupId: { type: string, format: uuid }
        questionKey: { type: string, minLength: 1, maxLength: 64 }
        prompt: { type: string, minLength: 1 }
        promptBlocks: { type: array, items: { $ref: "#/components/schemas/ContentBlock" } }
        type: { $ref: "#/components/schemas/QuestionType" }
        points: { type: integer, minimum: 1 }
        tags: { type: array, items: { type: string, minLength: 1 } }
        figure: { $ref: "#/components/schemas/Figure" }
        choices:
          type: array
          minItems: 2
          maxItems: 20
          items:
            type: object
            required: [label, isCorrect]
            properties:
              label: { type: string, minLength: 1 }
              labelBlocks: { type: array, items: { $ref: "#/components/schemas/ContentBlock" } }
              isCorrect: { type: boolean }
              imageSvg: { type: string, minLength: 1 }
    ReorderRequest:
      type: object
      required: [revision]
      additionalProperties: false
      properties:
        revision: { type: integer, minimum: 1 }
        sections: { type: array, items: { type: string, format: uuid }, description: Every section id once, in the new order. }
        groups: { type: object, additionalProperties: { type: array, items: { type: string, format: uuid } }, description: Section id to that section's group ids, complete. }
        questions: { type: object, additionalProperties: { type: array, items: { type: string, format: uuid } }, description: Group id to that group's complete new question list; a question listed under another group moves there. }
    PublishRequest:
      type: object
      required: [revision]
      additionalProperties: false
      properties:
        revision: { type: integer, minimum: 1, description: The draft revision you read. }
    AdminMediaItem:
      allOf:
        - { $ref: "#/components/schemas/MediaAsset" }
        - type: object
          required: [createdAt, usedBy]
          properties:
            createdAt: { type: string, format: date-time }
            usedBy: { type: integer, description: Stimuli citing this file, across all versions. }
    AdminMediaPage:
      type: object
      required: [items, nextCursor]
      properties:
        items: { type: array, items: { $ref: "#/components/schemas/AdminMediaItem" } }
        nextCursor: { type: [string, "null"] }
    UploadTicketRequest:
      type: object
      required: [kind, mimeType]
      additionalProperties: false
      properties:
        kind: { $ref: "#/components/schemas/MediaKind" }
        mimeType: { type: string, enum: [audio/mpeg, audio/wav, image/png, image/jpeg, image/webp] }
    UploadTicketCreated:
      type: object
      required: [id, token, expiresAt, uploadUrl, browserUrl, curl]
      properties:
        id: { type: string, format: uuid }
        token: { type: string, description: Shown once; only its SHA-256 is stored. }
        expiresAt: { type: string, format: date-time }
        uploadUrl: { type: string }
        browserUrl: { type: string }
        curl: { type: string }
    UploadTicketStatus:
      type: object
      required: [id, kind, mimeType, status, expiresAt, usedAt, media]
      properties:
        id: { type: string, format: uuid }
        kind: { $ref: "#/components/schemas/MediaKind" }
        mimeType: { type: string }
        status: { type: string, enum: [pending, used, expired] }
        expiresAt: { type: string, format: date-time }
        usedAt: { type: [string, "null"], format: date-time }
        media: { oneOf: [{ $ref: "#/components/schemas/AdminMediaItem" }, { type: "null" }] }
    TicketUploadResult:
      allOf:
        - { $ref: "#/components/schemas/MediaAsset" }
        - type: object
          required: [duplicate]
          properties:
            duplicate: { type: boolean, description: The same bytes were already stored; the ticket now points at that file. }
```

**3f. Changed schemas.** (1) Replace the whole `DraftQuestionPatch:` schema (from `    DraftQuestionPatch:` through its `      minProperties: 1` line) with:

```yaml
    DraftQuestionPatch:
      type: object
      required: [revision]
      additionalProperties: false
      minProperties: 2
      properties:
        revision: { type: integer, minimum: 1 }
        prompt: { type: string, minLength: 1, maxLength: 20000 }
        promptBlocks: { oneOf: [{ type: array, items: { $ref: "#/components/schemas/ContentBlock" } }, { type: "null" }], description: "[] or null clears the formula blocks." }
        type: { $ref: "#/components/schemas/QuestionType" }
        points: { type: integer, minimum: 1 }
        tags: { type: array, items: { type: string, minLength: 1 } }
        figure: { oneOf: [{ $ref: "#/components/schemas/Figure" }, { type: "null" }], description: null removes the figure. }
        choices:
          type: array
          minItems: 2
          maxItems: 20
          description: The question's WHOLE new choice list, in order. An entry with an `id` keeps that row; an entry without one is new; ids left out are deleted.
          items:
            type: object
            required: [label, isCorrect]
            properties:
              id: { type: string }
              label: { type: string, minLength: 1 }
              labelBlocks: { type: array, items: { $ref: "#/components/schemas/ContentBlock" } }
              isCorrect: { type: boolean }
              imageSvg: { type: string, minLength: 1 }
```

(2) In `AdminTestSummary` replace `        updatedAt: { type: string, format: date-time }\n    AdminTestDetail:` with the same two lines but with these properties between them: `slug`, `level`, `archived`, `publishedVersion`, `draftVersionId`, `draftVersion`, `draftRevision`, `questionCount`, `durationSeconds`:

```yaml
        updatedAt: { type: string, format: date-time }
        slug: { type: string }
        level: { oneOf: [{ $ref: "#/components/schemas/StudentLevel" }, { type: "null" }] }
        archived: { type: boolean }
        publishedVersion: { type: [integer, "null"] }
        draftVersionId: { type: [string, "null"], format: uuid }
        draftVersion: { type: [integer, "null"] }
        draftRevision: { type: [integer, "null"] }
        questionCount: { type: integer }
        durationSeconds: { type: integer }
    AdminTestDetail:
```

(3) In `AdminTestDetail` add to its `properties` (after `durationSeconds: { type: integer }`): `            revision: { type: integer }` and `            versions: { type: array, items: { type: object, required: [versionId, version, publishedAt, revision, attemptCount], properties: { versionId: { type: string, format: uuid }, version: { type: integer }, publishedAt: { type: [string, "null"], format: date-time }, revision: { type: integer }, attemptCount: { type: integer } } } }`. (4) `AdminQuestion`: add property `revision: { type: integer, description: "Returned by the draft patch." }`. (5) `ImportResult`: add `revision: { type: integer }` to its properties. (6) `MediaAsset`: add `originalName: { type: [string, "null"] }`. (7) Learner `Question` and `ReviewItem`: add `figure: { $ref: "#/components/schemas/Figure" }` to each `properties` (the runner `Question` after `promptBlocks`, `ReviewItem` after `promptBlocks`). (8) `TestDocument` question `properties`: add `figure: { $ref: "#/components/schemas/Figure" }` after `points: { type: integer }`.

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm lint:api && cd packages/server && npx vitest run test/openapi-routes.e2e.test.ts && cd ../db && npx vitest run test/enum-parity.test.ts`
Expected: PASS (`redocly` reports no errors; the route test lists nothing missing; enum parity holds). If redocly flags a `description` that starts with a backtick or contains `: `, quote it.

- [ ] **Step 5: Commit**

```bash
git add docs/api/openapi.yaml packages/server/test/openapi-routes.e2e.test.ts
git commit -m "docs(api): every phase 2 route and schema, and a test that the routes are documented"
```

---

### Task 21: Learner app: geometry sections and question figures

**Files:**
- Create: `packages/app/src/components/FigureView.tsx`, `packages/app/src/components/FigureView.test.tsx`
- Modify: `packages/app/src/lib/api-types.ts`, `packages/app/src/components/{ReadingRunner,QuestionNavigator,LibraryTestCard,Icon}.tsx`, `packages/app/src/pages/attempts.$attemptId.{run,review,result}.tsx`, `packages/app/src/index.css`, `packages/app/src/locales/{en,de,es,fr,it,ja}/runner.json`, and the tests named in Step 1
- Test: `packages/app/src/components/FigureView.test.tsx`, additions to `ReadingRunner.test.tsx`, `pages/attempts.$attemptId.review.test.tsx`, `pages/attempts.$attemptId.run.test.tsx`

**Interfaces:**
- Consumes: `figureHtml`, `Figure` from `@pp/common` (file a); the runner and review payloads now carry `figure`.
- Produces: `FigureView({ figure: unknown })` (renders the SVG with its text alternative and the caption "Not drawn to scale", or nothing for an invalid figure); a `geometry` section type that runs like reading (no passage numbering, free navigation Previous) and appears with a label, icon and colour in the library, navigator, result and review; question figures in the runner and in the review. Archived quizzes need no app change: the server stops listing and starting them (Task 15), and the app already treats a 404 `test_not_found` on start as "not available".

- [ ] **Step 1: Write the failing tests**

`packages/app/src/components/FigureView.test.tsx`:

```tsx
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { FigureView } from "./FigureView.js"

afterEach(cleanup)

describe("FigureView", () => {
  it("draws the figure with its text alternative and the caption", () => {
    render(<FigureView figure={{ kind: "rect", w: 8, h: 5 }} />)

    expect(
      screen.getByRole("img", { name: "Rectangle, 8 cm long and 5 cm wide. Not drawn to scale." }),
    ).toBeInTheDocument()
    expect(screen.getByText("Not drawn to scale")).toBeInTheDocument()
    expect(screen.getByTestId("question-figure").querySelector("script")).toBeNull()
  })

  it.each([
    { kind: "rect", w: 0, h: 5 },
    { kind: "triangle", a: 100, b: 100 },
    "rect",
    null,
    undefined,
  ])("draws nothing for %j", (figure) => {
    const { container } = render(<FigureView figure={figure} />)

    expect(container).toBeEmptyDOMElement()
  })
})
```

Append to `packages/app/src/components/ReadingRunner.test.tsx` (it already has `baseProps`, `question`, `render`, `screen`):

```tsx
describe("ReadingRunner geometry", () => {
  it("shows a question's figure under its prompt and names the section Geometry", () => {
    render(
      <ReadingRunner
        {...baseProps}
        stimulus={undefined}
        passageOrdinal={null}
        sectionType="geometry"
        question={{ ...question, prompt: "What is the area of this rectangle?", figure: { kind: "rect", w: 8, h: 5 } }}
      />,
    )

    expect(screen.getByRole("img", { name: /Rectangle, 8 cm long and 5 cm wide/ })).toBeInTheDocument()
    expect(screen.getByText(/Geometry/)).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "What is the area of this rectangle?" })).toBeInTheDocument()
  })

  it("shows no figure when the question has none", () => {
    render(<ReadingRunner {...baseProps} sectionType="geometry" />)

    expect(screen.queryByTestId("question-figure")).toBeNull()
  })
})
```

In `packages/app/src/pages/attempts.$attemptId.review.test.tsx`: copy the smallest existing test that renders one review item and add a case `shows the figure under the prompt`: the same render with the item changed to `figure: { kind: "circle", r: 6 }` and `sectionType: "geometry"`, asserting `screen.getByRole("img", { name: /Circle with a radius of 6 cm/ })` and that the section chip reads "Geometry". In `packages/app/src/pages/attempts.$attemptId.run.test.tsx`: copy an existing `type: "math"` case (grep `type: "math"`) as `renders a geometry section like reading, with its figure`: change the section type to `"geometry"`, give the question `figure: { kind: "rect", w: 8, h: 5 }` and assert the same `img` role name and that "Previous" is present on a `free` section.

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/app && npx vitest run src/components/FigureView.test.tsx src/components/ReadingRunner.test.tsx`
Expected: FAIL (`./FigureView.js` does not exist).

- [ ] **Step 3: Implement.**

`packages/app/src/components/FigureView.tsx`:

```tsx
import { figureHtml } from "@pp/common"

export interface FigureViewProps {
  readonly figure: unknown
}

/**
 * A geometry figure with its text alternative (the svg's accessible name) and the
 * caption "Not drawn to scale". The markup is built by `figureHtml` from validated
 * numbers only, never from stored text, so injecting it is safe.
 */
export function FigureView({ figure }: FigureViewProps) {
  const html = figureHtml(figure)

  if (html === null) {
    return null
  }

  return (
    <div
      className="fig-wrap"
      data-testid="question-figure"
      // Markup from @pp/common's renderer: numbers and fixed tags only.
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
```

`lib/api-types.ts`: add `Figure` to the type import from `@pp/common` (the first import block: `ContentBlock, SectionType, ...`); add `figure?: Figure` after `promptBlocks?: ContentBlock[]` in `RunnerQuestion` and in `ReviewItem`.

`components/ReadingRunner.tsx`: `import { FigureView } from "./FigureView.js"`; change `readonly sectionType: "reading" | "math"` to `"reading" | "math" | "geometry"`; directly after the closing `</h1>` of the prompt and before `<ChoiceList` add `{question.figure ? <FigureView figure={question.figure} /> : null}`.

`pages/attempts.$attemptId.run.tsx`: replace

```ts
    (section.type === "reading" || section.type === "math") &&
    section.navigation === "free"
```

with

```ts
    (section.type === "reading" ||
      section.type === "math" ||
      section.type === "geometry") &&
    section.navigation === "free"
```

and `  } else if (section.type === "reading" || section.type === "math") {` with `  } else if (\n    section.type === "reading" ||\n    section.type === "math" ||\n    section.type === "geometry"\n  ) {`; update the comment above the final `else` to name only vocabulary and grammar.

`pages/attempts.$attemptId.review.tsx`: add `"geometry",` after `"math",` in `sectionTypes`; `import { FigureView } from "../components/FigureView.js"`; after the closing `</h1>` of the prompt and before the `current.outcome === "unanswered"` block add `{current.figure ? <FigureView figure={current.figure} /> : null}`.

`pages/attempts.$attemptId.result.tsx`: add `geometry: "shapes",` to `SECTION_ICON`. `components/Icon.tsx`: add `| "shapes"` to `IconName` and, in `GEOMETRY`, after `calc`:

```tsx
  shapes: (
    <>
      <path d="M8 3 2 13h12z" />
      <rect x="13" y="12" width="8" height="8" rx="1" />
      <circle cx="7" cy="18" r="3" />
    </>
  ),
```

`components/QuestionNavigator.tsx`: add `geometry: "library.section.geometry",` to `SECTION_LABEL_KEY`. `components/LibraryTestCard.tsx`: replace the `isMath` line and the icon line with

```tsx
  const only = test.sections.length === 1 ? test.sections[0]?.type : undefined
  const isMath = only === "math" || only === "geometry"
```

and `<Icon name={isMath ? "calc" : "headphones"} />` with `<Icon name={only === "geometry" ? "shapes" : isMath ? "calc" : "headphones"} />` (if the repo's lint forbids nested ternaries, compute `const iconName = ...` with an `if` chain above the return).

`index.css`: in `@layer components`, directly above the `.section-chip[data-section="other"],` rule insert:

```css
  .section-chip[data-section="geometry"],
  .section-chip--geometry {
    background: var(--color-clay-bg);
    color: var(--color-clay);
  }
  .fig-wrap {
    display: flex;
    justify-content: center;
    margin: 12px 0;
  }
  .fig {
    width: min(100%, 340px);
    color: var(--color-ink);
    background: var(--color-paper);
    border: 1.5px solid var(--color-line);
    border-radius: 14px;
    padding: 8px 10px 4px;
  }
  .fig .figsvg {
    display: block;
    width: 100%;
    height: auto;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .fig .sh {
    fill: var(--color-teal-bg);
    stroke: var(--color-teal);
  }
  .fig .mk {
    stroke-width: 1.4;
    stroke: var(--color-teal);
  }
  .fig .dot {
    fill: currentColor;
    stroke: none;
  }
  .fig text {
    fill: currentColor;
    stroke: none;
    font: 800 15px/1 system-ui, sans-serif;
  }
  .fig figcaption {
    text-align: center;
    font-size: 12px;
    color: var(--color-ink-2);
    padding: 2px 0 6px;
  }
```

Locale strings (all six `runner.json`), by script:

```bash
node -e '
const fs = require("node:fs")
const names = { en: "Geometry", de: "Geometrie", es: "Geometría", fr: "Géométrie", it: "Geometria", ja: "図形" }
for (const [locale, name] of Object.entries(names)) {
  const file = `packages/app/src/locales/${locale}/runner.json`
  let text = fs.readFileSync(file, "utf8")
  text = text.replace(/^(\s*)"runner\.sectionChip\.grammar": .*,\n/m, (line, indent) => `${line}${indent}"runner.sectionChip.geometry": ${JSON.stringify(name)},\n`)
  text = text.replace(/^(\s*)"library\.section\.grammar": .*,\n/m, (line, indent) => `${line}${indent}"library.section.geometry": ${JSON.stringify(name)},\n`)
  fs.writeFileSync(file, text)
}'
grep -c geometry packages/app/src/locales/*/runner.json
```

(each file must print `2`).

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/common build && cd packages/app && npx vitest run src/components src/pages src/locales src/lib`
Then `pnpm --filter @pp/app typecheck && pnpm exec frontend-lint packages/app/src && pnpm lint:i18n`.
Expected: PASS everywhere; `locale-parity.test.ts` proves the six languages stay in step.

- [ ] **Step 5: Commit**

```bash
git add packages/app
git commit -m "feat(app): geometry sections and question figures in the runner, review, library and results"
```

---

## Interfaces for later plans (this file's output, used by `-b` and `-c`)

- The OpenAPI path keys MCP tools cite as `contractPath` (all under `/admin/...`): `/admin/tests` (post), `/admin/tests/{testId}` (delete), `/admin/tests/{testId}/draft` (post, delete), `/admin/tests/{testId}/archive` (put, delete), `/admin/tests/{testId}/publish` (post), `/admin/tests/import` (post), `/admin/versions/{versionId}` (get), `/admin/drafts/{versionId}` (patch), `/admin/drafts/{versionId}/validation` (get), `/admin/drafts/{versionId}/sections` (post), `.../sections/{sectionId}` (patch, delete), `.../groups` (post), `.../groups/{groupId}` (patch, delete), `.../questions` (post), `.../questions/{questionId}` (patch, delete), `.../order` (put), `/admin/media` (get, post), `/admin/media/upload-tickets` (post), `/admin/media/upload-tickets/{ticketId}` (get).
- Learner app: `FigureView` (`packages/app/src/components/FigureView.tsx`) and the `.fig` styles; the admin app copies the same `.fig` rules (or reuses its prototype CSS) and imports `figureHtml` from `@pp/common`.
- Every draft-changing response carries `revision`; clients must send the latest one on the next change (the MCP tools and the admin editor both rely on it).

## Self-review

- Spec coverage here: audit rows (same transaction, admin subject and client id) for every admin change including the question patch, the math import and the attempt read; archive behaviour proven end to end for a learner; OpenAPI for every route and the changed schemas, with a test that fails when a route is undocumented; the learner app renders geometry sections and figures with their text alternative in the runner, review, library, navigator and results, in six locales.
- Not here: MCP tools (b), admin screens (c, c2).
- Placeholders: none. The learner test additions for the run and review pages name the existing case to copy because their fixtures are page-local.
