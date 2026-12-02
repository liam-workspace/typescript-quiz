# Phase 2 (a5): Quizzes, Questions and Media, the HTTP API

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expose the database layer through the admin API: quiz lifecycle, version read, validation, publish by revision, every draft edit, reorder, the media library, preview URLs and upload tickets with the ticket upload route.

**Architecture:** Three controllers on the existing guards: `DraftsController` (lifecycle and draft content, `AdminGuard`), the extended `AdminMediaController` (library, tickets, the browser upload) and `MediaUploadController` whose only authentication is `UploadTicketGuard` (a guard, so it answers before the body is read). One module, `draft-problems.ts`, turns every database error into a problem-format answer; services parse bodies with the shared `@pp/common` schemas.

**Tech Stack:** NestJS 11, Zod 4, Multer (existing `FileInterceptor`), Vitest 4 with supertest and Testcontainers (Docker must run), the Phase 1 `createTestApp` helper and its token factory.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 2: Lifecycle, Draft editing, Concurrency, Publication checks, API, Media upload, Surfaces, Geometry figures, Data; Errors and audit; Testing). Earlier plans, executed before this one: `2026-12-02-phase-1-security-and-admin-mcp.md` (token policy, guards, `AuditActor`/`insertAdminAudit`, `GET /api/admin/me`, MCP read tools and `defineTool`), `2026-12-02-phase-1b-admin-app-split.md` (`packages/admin` shell and API client) and `2026-12-02-phase-1b-part-2-admin-ui-kit-and-screens.md` (UI kit, quizzes/results/learners screens; read its "Interfaces" section first).

**This plan is split by layer into ordered files** (task numbers are continuous, execute in this order):
  - `2026-12-02-phase-2-quizzes-questions-media-a.md`: Tasks 1-3, the shared figure renderer, interchange schema and draft contract in `@pp/common`
  - `2026-12-02-phase-2-quizzes-questions-media-a2.md`: Tasks 4-8, migration 1018 and the database core: lock and revision, version read, create, archive, delete, revise
  - `2026-12-02-phase-2-quizzes-questions-media-a3.md`: Tasks 9-11, draft editing in the database: settings, sections, groups, questions, reorder
  - `2026-12-02-phase-2-quizzes-questions-media-a4.md`: Tasks 12-15, validation and publish by revision, admin reads, media upload tickets, archived-quiz rules
  - `2026-12-02-phase-2-quizzes-questions-media-a5.md`: Tasks 16-18, the HTTP API: lifecycle, draft content, media library and upload tickets (this file)
  - `2026-12-02-phase-2-quizzes-questions-media-a6.md`: Tasks 19-21, audit completeness, OpenAPI and the learner app (geometry and figures)
  - `2026-12-02-phase-2-quizzes-questions-media-b.md`: Tasks 22-26, the MCP write tools
  - `2026-12-02-phase-2-quizzes-questions-media-c.md`: Tasks 27-30, the admin app foundations: API clients, form model, previews, figure editor
  - `2026-12-02-phase-2-quizzes-questions-media-c2.md`: Tasks 31-33, the admin app: editor shell, create/import/export, quiz page and publish
  - `2026-12-02-phase-2-quizzes-questions-media-c3.md`: Tasks 34-36, the admin app: section, group and question forms, questions list
  - `2026-12-02-phase-2-quizzes-questions-media-c4.md`: Tasks 37-39, the admin app: media, the browser upload page, nav and the final gate

**Earlier file:** `2026-12-02-phase-2-quizzes-questions-media-a4.md` (must be executed first; its "Interfaces for later plans" lists what this file consumes). **This file is continued by `2026-12-02-phase-2-quizzes-questions-media-a6.md`.**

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

1. The wrong kind of token on an admin route: a learner token is `403 wrong_client`, an admin-client token without the admin role is `403 admin_required`, no token is 401; an admin bearer on the upload route is 401 (the upload route accepts only an upload token). Tasks 16 and 18.
2. A stale revision on any draft change is `409 draft_changed` whose body carries the CURRENT revision, so an MCP client or the admin app can recover without guessing. Tasks 16 and 17.
3. Malformed ids, bodies and queries (`/versions/not-a-uuid`, a section id of another draft, a missing `revision`, an unknown key) are 400 or 404 problems with a type, never a 500. Task 17.
4. The upload guard decides before the body is read: no header, `Upload`, a short token, a well-formed unknown token, `upload <token>` in the wrong case and an admin bearer are all 401 and write nothing. Task 18.
5. Two uploads racing on one ticket give one 201 and one 409 and one media row; identical bytes on a second ticket resolve to the existing file. Task 18.

## File structure

- `packages/server/src/admin`: create `draft-problems.ts`, `drafts.service.ts`, `drafts.controller.ts`, `media-library.service.ts`, `media-upload.service.ts`, `media-upload.controller.ts`; modify `admin.service.ts`, `admin.controller.ts`, `admin.module.ts`. `packages/server/src/media/media-files.ts` (moved helpers), `src/auth/upload-ticket.guard.ts`, `src/config.ts`.
- `packages/server/test`: create `helpers/admin-api.ts`, `drafts-lifecycle.e2e.test.ts`, `drafts-content.e2e.test.ts`, `media-tickets.e2e.test.ts`; modify `admin.e2e.test.ts`, Phase 1's `admin-audit.e2e.test.ts` and `route-inventory.e2e.test.ts`.

---

### Task 16: HTTP: problems, lifecycle, version read, validation, publish by revision

**Files:**
- Create: `packages/server/src/admin/{draft-problems,drafts.service,drafts.controller}.ts`, `packages/server/test/helpers/admin-api.ts`
- Modify: `packages/server/src/admin/{admin.service,admin.controller,admin.module}.ts`, `packages/server/src/config.ts`
- Test: `packages/server/test/drafts-lifecycle.e2e.test.ts`; adapt `test/admin.e2e.test.ts` and Phase 1's `test/admin-audit.e2e.test.ts` (publish bodies)

**Interfaces:**
- Consumes: everything from `@pp/db/admin` (files a2 to a4), `@pp/common` contracts (file a), `AuditActor`, `AdminGuard`/`JwksGuard`, `ProblemException`.
- Produces (all under `/api/admin`, `AdminGuard`, problem format):

| Route | Success | Problems |
| --- | --- | --- |
| `POST /tests` `{ title, slug?, level? }` | 201 `{ testId, versionId, version: 1, revision: 1, slug }` | 400 `invalid_quiz`, 409 `slug_taken` |
| `POST /tests/:testId/draft` | 201 `{ testId, versionId, version, revision: 1 }` | 404 `test_not_found`, 409 `draft_exists`, 409 `no_published_version` |
| `DELETE /tests/:testId/draft?revision=n` | 200 `{ testId, deletedVersion, releasedCandidates }` | 400 `invalid_revision`, 404 `draft_not_found`, 409 `draft_changed` (+`revision`), 409 `only_version` |
| `DELETE /tests/:testId` | 200 `{ testId, releasedCandidates }` | 404, 409 `quiz_published` |
| `PUT` / `DELETE /tests/:testId/archive` | 200 `{ testId, archived, archivedAt }` | 404 `test_not_found` |
| `GET /versions/:versionId` | 200 `VersionDetail` | 404 `version_not_found` |
| `GET /drafts/:versionId/validation` | 200 `ValidationResult` | 404 `draft_not_found` |
| `POST /tests/:testId/publish` `{ revision }` | 200 `PublishResult` | 400 `invalid_publish`, 404, 409 `draft_changed`, 422 `validation_failed` (+`violations` with `rule`, `detail`, `questionId?`, `sectionId?`, `groupId?`) |
| `POST /tests/import` | 201 now also `revision: 1` | 409 `draft_exists` |

  Also exported for later tasks: `toProblem(error): ProblemException | null`, `mapErrors(run)`, `parseBody(schema, body, type, title)`, `requireUuid(id, problem)`, `notFound(type, title)`, `actorOf(request)` and `AdminRequest` (exported from `admin.controller.ts`), `adminApi(app, sub?, clientId?)` test helper, `ServerConfig.publicBaseUrl` (`PUBLIC_BASE_URL`, default `https://quiz.icovn.me`).

- [ ] **Step 1: Write the helper and the failing test**

`packages/server/test/helpers/admin-api.ts`:

```ts
import request from "supertest"
import type { App } from "supertest/types.js"
import type { TestApp } from "./app.js"

export const MCP_CLIENT = "quiz-admin-mcp"

/** An admin bearer plus thin verb helpers rooted at `/api/admin`. */
export async function adminApi(app: TestApp, sub = "oidc|admin-e2e", clientId = MCP_CLIENT) {
  const token = await app.mint({ sub, email: "admin@example.com", isAdmin: true, clientId })
  const http = () => app.http.getHttpServer() as App
  const auth = (req: request.Test) => req.set("Authorization", `Bearer ${token}`)

  return {
    token,
    sub,
    clientId,
    get: (path: string) => auth(request(http()).get(`/api/admin${path}`)),
    post: (path: string) => auth(request(http()).post(`/api/admin${path}`)),
    put: (path: string) => auth(request(http()).put(`/api/admin${path}`)),
    patch: (path: string) => auth(request(http()).patch(`/api/admin${path}`)),
    del: (path: string) => auth(request(http()).delete(`/api/admin${path}`)),
  }
}

export type AdminApi = Awaited<ReturnType<typeof adminApi>>
```

`packages/server/test/drafts-lifecycle.e2e.test.ts`:

```ts
import type { PgPool } from "@liam-workspace/node-postgres"
import { testDocumentSchema } from "@pp/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { adminApi, type AdminApi } from "./helpers/admin-api.js"
import { createTestApp, type TestApp } from "./helpers/app.js"

const doc = (slug: string) =>
  testDocumentSchema.parse({
    title: "Lifecycle quiz", slug, durationSeconds: 60,
    sections: [{
      title: "Reading", type: "reading", durationSeconds: 60, navigation: "free", allowAnswerChange: true, playback: null,
      groups: [{ questions: [{ questionKey: "q1", prompt: "Q?", type: "single_choice", points: 1, choices: [{ label: "y", isCorrect: true }, { label: "n", isCorrect: false }] }] }],
    }],
  })

describe("quiz lifecycle over HTTP", () => {
  let app: TestApp | undefined
  let a: AdminApi | undefined

  beforeAll(async () => {
    app = await createTestApp()
    a = await adminApi(app)
  })
  afterAll(async () => {
    await app?.close()
  })

  const api = () => a!
  const sql = () => app!.get<PgPool>(REQUEST_POOL)
  const importQuiz = async (slug: string) =>
    (await api().post("/tests/import").send(doc(slug)).expect(201)).body as { testId: string; versionId: string; version: number; revision: number }

  it("creates an empty draft with a slug from the title; the same title again is slug_taken", async () => {
    const res = await api().post("/tests").send({ title: "Practice Test 4!", level: "primary-step-2" }).expect(201)

    expect(res.body).toMatchObject({ slug: "practice-test-4", version: 1, revision: 1 })
    expect(res.body.testId).toMatch(/^[0-9a-f-]{36}$/)

    const again = await api().post("/tests").send({ title: "Practice Test 4" }).expect(409)

    expect(again.body).toMatchObject({ type: "slug_taken", status: 409 })
    expect(again.headers["content-type"]).toMatch(/application\/problem\+json/)
  })

  it("a title with no latin letters gets a generated slug; bad bodies are 400 with issues", async () => {
    const res = await api().post("/tests").send({ title: "数学" }).expect(201)

    expect(res.body.slug).toMatch(/^quiz-[0-9a-f]{8}$/)

    const bad = await api().post("/tests").send({ title: "" }).expect(400)

    expect(bad.body).toMatchObject({ type: "invalid_quiz", status: 400 })
    expect(bad.body.issues).toBeInstanceOf(Array)
    await api().post("/tests").send({ title: "x", extra: true }).expect(400)
  })

  it("reads a version with ids, and validates a new quiz as having no sections", async () => {
    const made = (await api().post("/tests").send({ title: "Reads" }).expect(201)).body

    const version = await api().get(`/versions/${made.versionId}`).expect(200)
    expect(version.body).toMatchObject({ versionId: made.versionId, testId: made.testId, published: false, revision: 1, durationSeconds: 0, sections: [] })

    const check = await api().get(`/drafts/${made.versionId}/validation`).expect(200)
    expect(check.body).toEqual({
      versionId: made.versionId, revision: 1, valid: false,
      violations: [{ rule: "no_sections", detail: "The quiz has no sections" }],
    })

    await api().get("/versions/00000000-0000-4000-8000-000000000000").expect(404)
    await api().get("/versions/not-a-uuid").expect(404)
    expect((await api().get("/drafts/not-a-uuid/validation").expect(404)).body.type).toBe("draft_not_found")
  })

  it("publishing needs the revision; a stale one is 409 with the current one; an empty quiz is 422", async () => {
    const q = await importQuiz("publish-rev")

    expect(q.revision).toBe(1)
    expect((await api().post(`/tests/${q.testId}/publish`).send({}).expect(400)).body.type).toBe("invalid_publish")
    await api().post(`/tests/${q.testId}/publish`).expect(400)

    const stale = await api().post(`/tests/${q.testId}/publish`).send({ revision: 4 }).expect(409)
    expect(stale.body).toMatchObject({ type: "draft_changed", status: 409, revision: 1 })

    const empty = (await api().post("/tests").send({ title: "Empty publish" }).expect(201)).body
    const refused = await api().post(`/tests/${empty.testId}/publish`).send({ revision: 1 }).expect(422)
    expect(refused.body).toMatchObject({ type: "validation_failed", violations: [{ rule: "no_sections" }] })

    await api().post(`/tests/${q.testId}/publish`).send({ revision: 1 }).expect(200)
  })

  it("revise, delete the draft, then archive and unarchive; a published quiz cannot be deleted", async () => {
    const q = await importQuiz("full-cycle")

    await api().post(`/tests/${q.testId}/publish`).send({ revision: 1 }).expect(200)

    const revised = await api().post(`/tests/${q.testId}/draft`).expect(201)
    expect(revised.body).toMatchObject({ testId: q.testId, version: 2, revision: 1 })
    expect((await api().post(`/tests/${q.testId}/draft`).expect(409)).body.type).toBe("draft_exists")

    expect((await api().del(`/tests/${q.testId}/draft`).expect(400)).body.type).toBe("invalid_revision")
    expect((await api().del(`/tests/${q.testId}/draft?revision=9`).expect(409)).body).toMatchObject({ type: "draft_changed", revision: 1 })
    expect((await api().del(`/tests/${q.testId}/draft?revision=1`).expect(200)).body).toEqual({ testId: q.testId, deletedVersion: 2, releasedCandidates: 0 })
    expect((await api().del(`/tests/${q.testId}/draft?revision=1`).expect(404)).body.type).toBe("draft_not_found")

    expect((await api().put(`/tests/${q.testId}/archive`).expect(200)).body).toMatchObject({ testId: q.testId, archived: true })
    expect((await api().get(`/tests/${q.testId}`).expect(200)).body.status).toBe("archived")
    expect((await api().del(`/tests/${q.testId}/archive`).expect(200)).body).toMatchObject({ archived: false, archivedAt: null })

    expect((await api().del(`/tests/${q.testId}`).expect(409)).body.type).toBe("quiz_published")
    await api().put("/tests/00000000-0000-4000-8000-000000000000/archive").expect(404)
  })

  it("a never-published quiz: no revise, no draft delete, but the quiz can be deleted", async () => {
    const q = await importQuiz("never-published")

    expect((await api().post(`/tests/${q.testId}/draft`).expect(409)).body.type).toBe("no_published_version")
    expect((await api().del(`/tests/${q.testId}/draft?revision=1`).expect(409)).body.type).toBe("only_version")
    expect((await api().del(`/tests/${q.testId}`).expect(200)).body).toEqual({ testId: q.testId, releasedCandidates: 0 })
    await api().get(`/tests/${q.testId}`).expect(404)
    expect((await sql().query(`SELECT 1 FROM test_version WHERE test_id = $1`, [q.testId])).rowCount).toBe(0)
  })

  it("importing into a quiz that already has a draft is 409 draft_exists", async () => {
    await importQuiz("import-twice")

    expect((await api().post("/tests/import").send(doc("import-twice")).expect(409)).body.type).toBe("draft_exists")
  })

  it.each([
    ["post", "/tests"], ["post", "/tests/00000000-0000-4000-8000-000000000000/draft"],
    ["del", "/tests/00000000-0000-4000-8000-000000000000"], ["put", "/tests/00000000-0000-4000-8000-000000000000/archive"],
    ["get", "/versions/00000000-0000-4000-8000-000000000000"], ["get", "/drafts/00000000-0000-4000-8000-000000000000/validation"],
  ] as const)("%s %s needs a token and an admin", async (verb, path) => {
    const http = app!.http.getHttpServer() as App
    const method = verb === "del" ? "delete" : verb
    // An admin-client token whose holder has no admin role: 403 admin_required.
    const plain = await app!.mint({ sub: "oidc|plain", email: "p@example.com", clientId: "quiz-admin-web" })

    await request(http)[method](`/api/admin${path}`).expect(401)
    expect((await request(http)[method](`/api/admin${path}`).set("Authorization", `Bearer ${plain}`).expect(403)).body.type).toBe("admin_required")
  })
})
```

Adapt existing tests that call publish or read the import body: in `test/admin.e2e.test.ts` every `.post(\`/api/admin/tests/${testId}/publish\`)` gets `.send({ revision: 1 })` (grep `publish`; the 404 test sends it too); where a test pins the exact import response, add `revision: 1`. In Phase 1's `test/admin-audit.e2e.test.ts` the publish call likewise gets `.send({ revision: 1 })`.

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/common --filter @pp/db build && cd packages/server && npx vitest run test/drafts-lifecycle.e2e.test.ts`
Expected: FAIL (404 on `POST /api/admin/tests`).

- [ ] **Step 3: Implement.**

`packages/server/src/config.ts`: add `publicBaseUrl: string` to `ServerConfig` and in `loadServerConfig` return `publicBaseUrl: (env.PUBLIC_BASE_URL?.trim() || "https://quiz.icovn.me").replace(/\/+$/u, ""),`. (If Phase 1b's `adminHost` is not there yet, stop and finish that plan first.)

`packages/server/src/admin/draft-problems.ts`:

```ts
import { HttpStatus } from "@nestjs/common"
import {
  AmbiguousDraftTextError,
  DraftChangedError,
  DraftExistsError,
  DraftNodeNotFoundError,
  DraftQuestionNotFoundError,
  DraftRuleError,
  DraftVersionNotFoundError,
  InvalidDraftChoicesError,
  InvalidOrderError,
  MathQuestionLockedError,
  MediaNotFoundError,
  NoPublishedVersionError,
  OnlyVersionError,
  PublishedVersionMutationError,
  QuestionKeyTakenError,
  QuizNotFoundError,
  QuizPublishedError,
  SlugTakenError,
  UploadTicketError,
} from "@pp/db/admin"
import type { ZodType } from "zod"
import { ProblemException } from "../attempts/problem.exception.js"

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu

const problem = (status: number, type: string, title: string, extra: Record<string, unknown> = {}) =>
  new ProblemException({ type, title, status, ...extra })

export const notFound = (type: string, title: string): ProblemException => problem(HttpStatus.NOT_FOUND, type, title)

export function requireUuid(id: string, missing: ProblemException): void {
  if (!UUID_PATTERN.test(id)) {
    throw missing
  }
}

export function parseBody<T>(schema: ZodType<T>, body: unknown, type: string, title: string): T {
  const parsed = schema.safeParse(body)

  if (!parsed.success) {
    throw problem(HttpStatus.BAD_REQUEST, type, title, { issues: parsed.error.issues })
  }

  return parsed.data
}

const TICKET_PROBLEMS = {
  not_found: [HttpStatus.NOT_FOUND, "upload_ticket_not_found", "No such upload ticket."],
  used: [HttpStatus.CONFLICT, "upload_ticket_used", "This upload ticket was already used."],
  expired: [HttpStatus.GONE, "upload_ticket_expired", "This upload ticket has expired."],
  not_yours: [HttpStatus.FORBIDDEN, "upload_ticket_not_yours", "This upload ticket belongs to another admin."],
  mime_mismatch: [HttpStatus.UNSUPPORTED_MEDIA_TYPE, "mime_kind_mismatch", "The file type does not match the ticket."],
} as const

/** The one place a database error becomes an API problem. Null: not one of ours. */
export function toProblem(error: unknown): ProblemException | null {
  if (error instanceof DraftChangedError) {
    return problem(HttpStatus.CONFLICT, "draft_changed", "The draft changed since you read it.", { revision: error.revision })
  }

  if (error instanceof DraftRuleError) {
    return problem(HttpStatus.UNPROCESSABLE_ENTITY, "validation_failed", "The change was refused; the draft is unchanged.", { violations: error.violations })
  }

  if (error instanceof UploadTicketError) {
    const [status, type, title] = TICKET_PROBLEMS[error.code]

    return problem(status, type, title)
  }

  const table: Array<[Function, number, string, string]> = [
    [PublishedVersionMutationError, HttpStatus.CONFLICT, "published_version_immutable", "Published versions cannot be edited."],
    [DraftVersionNotFoundError, HttpStatus.NOT_FOUND, "draft_not_found", "No such draft exists."],
    [DraftQuestionNotFoundError, HttpStatus.NOT_FOUND, "draft_question_not_found", "No such draft question exists in this version."],
    [QuizNotFoundError, HttpStatus.NOT_FOUND, "test_not_found", "No such test exists."],
    [MathQuestionLockedError, HttpStatus.CONFLICT, "math_question_locked", "This question has a verified solution and cannot be edited. Move it, or remove it and add a new one."],
    [InvalidOrderError, HttpStatus.BAD_REQUEST, "invalid_order", "The new order does not name each item exactly once."],
    [QuestionKeyTakenError, HttpStatus.CONFLICT, "question_key_taken", "Another question in this draft already has this key."],
    [SlugTakenError, HttpStatus.CONFLICT, "slug_taken", "A quiz with this slug already exists."],
    [DraftExistsError, HttpStatus.CONFLICT, "draft_exists", "This quiz already has a draft. Edit or delete it first."],
    [NoPublishedVersionError, HttpStatus.CONFLICT, "no_published_version", "This quiz was never published, so there is nothing to revise."],
    [OnlyVersionError, HttpStatus.CONFLICT, "only_version", "This draft is the quiz's only version. Delete the quiz instead."],
    [QuizPublishedError, HttpStatus.CONFLICT, "quiz_published", "A published quiz keeps its results. Archive it instead."],
    [MediaNotFoundError, HttpStatus.BAD_REQUEST, "media_not_found", "No media file has this filename."],
    [InvalidDraftChoicesError, HttpStatus.BAD_REQUEST, "invalid_draft_choices", "Each choice id must belong to this question and appear once."],
    [AmbiguousDraftTextError, HttpStatus.CONFLICT, "ambiguous_draft_text", "Flat editing cannot safely modify rich content with multiple text blocks."],
  ]

  if (error instanceof DraftNodeNotFoundError) {
    return notFound(`${error.kind}_not_found`, `No such ${error.kind} exists in this draft.`)
  }

  const hit = table.find(([type]) => error instanceof type)

  return hit ? problem(hit[1], hit[2], hit[3]) : null
}

export async function mapErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    throw toProblem(error) ?? error
  }
}
```

`packages/server/src/admin/drafts.service.ts`:

```ts
import { randomUUID } from "node:crypto"
import type { PgPool } from "@liam-workspace/node-postgres"
import { Inject, Injectable } from "@nestjs/common"
import {
  createQuizSchema,
  revisionQuerySchema,
  slugify,
  type ValidationResult,
  type VersionDetail,
} from "@pp/common"
import {
  createQuiz,
  deleteDraft,
  deleteNeverPublishedQuiz,
  loadVersionDetail,
  reviseQuiz,
  setQuizArchived,
  validateDraft,
  type AuditActor,
} from "@pp/db/admin"
import { JOB_POOL, REQUEST_POOL } from "../database/tokens.js"
import { mapErrors, notFound, parseBody, requireUuid } from "./draft-problems.js"

const TEST_MISSING = () => notFound("test_not_found", "No such test exists.")
const DRAFT_MISSING = () => notFound("draft_not_found", "No such draft exists.")

@Injectable()
export class DraftsService {
  constructor(
    @Inject(JOB_POOL) readonly pool: PgPool,
    @Inject(REQUEST_POOL) private readonly readPool: PgPool,
  ) {}

  createQuiz(body: unknown, actor: AuditActor) {
    const input = parseBody(createQuizSchema, body, "invalid_quiz", "The new quiz failed validation.")
    const slug = input.slug ?? (slugify(input.title) || `quiz-${randomUUID().slice(0, 8)}`)

    return mapErrors(() => createQuiz(this.pool, { title: input.title, slug, level: input.level ?? null, actor }))
  }

  reviseQuiz(testId: string, actor: AuditActor) {
    requireUuid(testId, TEST_MISSING())

    return mapErrors(() => reviseQuiz(this.pool, { testId, actor }))
  }

  deleteDraft(testId: string, query: unknown, actor: AuditActor) {
    requireUuid(testId, TEST_MISSING())

    const { revision } = parseBody(revisionQuerySchema, query, "invalid_revision", "Send the draft revision you read as ?revision=.")

    return mapErrors(() => deleteDraft(this.pool, { testId, revision, actor }))
  }

  deleteQuiz(testId: string, actor: AuditActor) {
    requireUuid(testId, TEST_MISSING())

    return mapErrors(() => deleteNeverPublishedQuiz(this.pool, { testId, actor }))
  }

  setArchived(testId: string, archived: boolean, actor: AuditActor) {
    requireUuid(testId, TEST_MISSING())

    return mapErrors(() => setQuizArchived(this.pool, { testId, archived, actor }))
  }

  async version(versionId: string): Promise<VersionDetail> {
    requireUuid(versionId, notFound("version_not_found", "No such version exists."))

    const detail = await loadVersionDetail(this.readPool, versionId)

    if (!detail) {
      throw notFound("version_not_found", "No such version exists.")
    }

    return detail
  }

  async validation(versionId: string): Promise<ValidationResult> {
    requireUuid(versionId, DRAFT_MISSING())

    const result = await validateDraft(this.readPool, versionId)

    if (!result) {
      throw DRAFT_MISSING()
    }

    return { ...result, valid: result.violations.length === 0 }
  }
}
```

`packages/server/src/admin/drafts.controller.ts`:

```ts
import { Controller, Delete, Get, HttpCode, Param, Post, Put, Query, Req, UseFilters, UseGuards } from "@nestjs/common"
import type { ValidationResult, VersionDetail } from "@pp/common"
import { ProblemExceptionFilter } from "../attempts/problem.filter.js"
import { AdminGuard } from "../auth/admin.guard.js"
import { JwksGuard } from "../auth/jwks.guard.js"
import { actorOf, type AdminRequest } from "./admin.controller.js"
import { DraftsService } from "./drafts.service.js"

@Controller("admin")
@UseGuards(JwksGuard, AdminGuard)
@UseFilters(ProblemExceptionFilter)
export class DraftsController {
  constructor(private readonly drafts: DraftsService) {}

  @Post("tests")
  @HttpCode(201)
  create(@Body() body: unknown, @Req() request: AdminRequest) {
    return this.drafts.createQuiz(body, actorOf(request))
  }

  @Post("tests/:testId/draft")
  @HttpCode(201)
  revise(@Param("testId") testId: string, @Req() request: AdminRequest) {
    return this.drafts.reviseQuiz(testId, actorOf(request))
  }

  @Delete("tests/:testId/draft")
  deleteDraft(@Param("testId") testId: string, @Query() query: Record<string, unknown>, @Req() request: AdminRequest) {
    return this.drafts.deleteDraft(testId, query, actorOf(request))
  }

  @Delete("tests/:testId")
  deleteQuiz(@Param("testId") testId: string, @Req() request: AdminRequest) {
    return this.drafts.deleteQuiz(testId, actorOf(request))
  }

  @Put("tests/:testId/archive")
  archive(@Param("testId") testId: string, @Req() request: AdminRequest) {
    return this.drafts.setArchived(testId, true, actorOf(request))
  }

  @Delete("tests/:testId/archive")
  unarchive(@Param("testId") testId: string, @Req() request: AdminRequest) {
    return this.drafts.setArchived(testId, false, actorOf(request))
  }

  @Get("versions/:versionId")
  version(@Param("versionId") versionId: string): Promise<VersionDetail> {
    return this.drafts.version(versionId)
  }

  @Get("drafts/:versionId/validation")
  validation(@Param("versionId") versionId: string): Promise<ValidationResult> {
    return this.drafts.validation(versionId)
  }
}
```

(add `Body` to the `@nestjs/common` import list.)

`admin.controller.ts`: export `AdminRequest` and `actorOf` (Phase 1 declares them without `export`); change the publish handler to

```ts
  @Post("tests/:testId/publish")
  @HttpCode(200)
  publish(@Param("testId") testId: string, @Body() body: unknown, @Req() request: AdminRequest): Promise<PublishResult> {
    return this.admin.publish(testId, body, actorOf(request))
  }
```

`admin.service.ts`: add imports `publishSchema` (from `@pp/common`) and `mapErrors`, `parseBody`, `toProblem` (from `./draft-problems.js`); add `revision: number` to `ImportResult`; replace `import(...)` so it ends with

```ts
    return mapErrors(async () => ({ ...(await importTestDocument(this.pool, parsed.data, actor)), revision: 1 }))
```

(and likewise wrap the return of `importApprovedMathCandidates` with `{ ...result, revision: 1 }`); replace `publish` and `runPublish` with

```ts
  async publish(testId: string, body: unknown, actor: AuditActor): Promise<PublishResult> {
    const { revision } = parseBody(publishSchema, body, "invalid_publish", "Publishing needs the draft revision you read.")
    const result = await this.runPublish(testId, revision, actor)

    if (!result.ok) {
      throw new ProblemException({
        type: "validation_failed",
        title: "Content validation failed; the version stays a draft.",
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        violations: result.violations.map((v) => ({
          rule: v.code,
          ...(v.questionId ? { questionId: v.questionId } : {}),
          ...(v.sectionId ? { sectionId: v.sectionId } : {}),
          ...(v.groupId ? { groupId: v.groupId } : {}),
          detail: v.detail,
        })),
      })
    }

    return { testId, versionId: result.versionId, version: result.version, publishedAt: result.publishedAt }
  }
```

```ts
  private async runPublish(testId: string, revision: number, actor: AuditActor) {
    try {
      return await publishDraftVersion(this.pool, { testId, now: this.clock.now(), actor, revision })
    } catch (error) {
      if (error instanceof DraftNotFoundError) {
        throw new ProblemException({ type: "draft_not_found", title: "No such resource, or it is not published.", status: HttpStatus.NOT_FOUND })
      }

      throw toProblem(error) ?? error
    }
  }
```

`admin.module.ts`: add `DraftsController` to `controllers` and `DraftsService` to `providers`.

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/common --filter @pp/db build && cd packages/server && npx vitest run test/drafts-lifecycle.e2e.test.ts test/admin.e2e.test.ts test/admin-audit.e2e.test.ts`
Expected: PASS. `GET /api/admin/tests/:id` in the full-cycle test returns `status: "archived"` thanks to Task 13.

- [ ] **Step 5: Commit**

```bash
git add packages/server
git commit -m "feat(server): quiz lifecycle, version read, validation and publish-by-revision endpoints"
```

---

### Task 17: HTTP: edit a draft (settings, sections, groups, questions, order)

**Files:**
- Modify: `packages/server/src/admin/{drafts.service,drafts.controller,admin.service,admin.controller}.ts`, `packages/server/test/admin.e2e.test.ts`
- Test: `packages/server/test/drafts-content.e2e.test.ts`

**Interfaces:**
- Consumes: Task 16 helpers, db editing functions (file a3), request schemas (file a).
- Produces (revision required in every body, or `?revision=` on `DELETE`; every success returns the new `revision`):
  - `PATCH /drafts/:versionId` `{ revision, title?, level? }` 200 `{ revision }`
  - `POST /drafts/:versionId/sections` 201 `{ id, revision }`; `PATCH .../sections/:sectionId` 200; `DELETE .../sections/:sectionId?revision=` 200
  - `POST /drafts/:versionId/groups` `{ revision, sectionId, stimulus? }` 201 `{ id, revision }`; `PATCH .../groups/:groupId` `{ revision, stimulus | null }`; `DELETE`
  - `POST /drafts/:versionId/questions` `{ revision, groupId, prompt, promptBlocks?, type, points, tags?, choices, figure?, questionKey? }` 201 `{ id, questionKey, revision }`; `PATCH .../questions/:questionId` (existing route, new contract) 200 `AdminQuestion & { revision }`; `DELETE .../questions/:questionId?revision=` 200 `{ revision }`
  - `PUT /drafts/:versionId/order` `{ revision, sections?, groups?, questions? }` 200 `{ revision }`
  - Problems: 400 `invalid_draft_*` with `issues` (Zod), 404 per node (`section_not_found`, `group_not_found`, `draft_question_not_found`, `draft_not_found`), 409 `draft_changed` (+`revision`), `published_version_immutable`, `math_question_locked`, `question_key_taken`, 400 `invalid_order`, `media_not_found`, `invalid_draft_choices`, 422 `validation_failed` (+`violations`) for `figure_mismatch`, `invalid_figure`, `playback_loosened`.

- [ ] **Step 1: Write the failing test** `packages/server/test/drafts-content.e2e.test.ts`

```ts
import type { PgPool } from "@liam-workspace/node-postgres"
import type { VersionDetail } from "@pp/common"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { adminApi, type AdminApi } from "./helpers/admin-api.js"
import { createTestApp, type TestApp } from "./helpers/app.js"

const section = { title: "Geometry", type: "geometry", durationSeconds: 600, navigation: "free", allowAnswerChange: true }
const rect = (label = "40 cm²") => ({
  prompt: "What is the area of this rectangle?", type: "single_choice", points: 1,
  figure: { kind: "rect", w: 8, h: 5 },
  choices: [{ label, isCorrect: true }, { label: "13 cm²", isCorrect: false }],
})

describe("draft editing over HTTP", () => {
  let app: TestApp | undefined
  let a: AdminApi | undefined

  beforeAll(async () => {
    app = await createTestApp()
    a = await adminApi(app)
  })
  afterAll(async () => {
    await app?.close()
  })

  const api = () => a!
  const sql = () => app!.get<PgPool>(REQUEST_POOL)

  /** A fresh quiz with one section and one group; returns ids and the revision to use next. */
  async function scaffold(title: string) {
    const made = (await api().post("/tests").send({ title }).expect(201)).body
    const s = (await api().post(`/drafts/${made.versionId}/sections`).send({ revision: 1, ...section }).expect(201)).body
    const g = (await api().post(`/drafts/${made.versionId}/groups`).send({ revision: 2, sectionId: s.id }).expect(201)).body

    return { ...made, sectionId: s.id as string, groupId: g.id as string, revision: g.revision as number }
  }

  it("authors a figure question end to end, validates it and publishes it", async () => {
    const q = await scaffold("Shapes")
    const added = (await api().post(`/drafts/${q.versionId}/questions`).send({ revision: q.revision, groupId: q.groupId, ...rect() }).expect(201)).body

    expect(added).toMatchObject({ revision: 4 })
    expect(added.questionKey).toMatch(/^q-[0-9a-f]{12}$/)

    const check = (await api().get(`/drafts/${q.versionId}/validation`).expect(200)).body
    expect(check).toMatchObject({ valid: true, revision: 4, violations: [] })

    const version = (await api().get(`/versions/${q.versionId}`).expect(200)).body as VersionDetail
    expect(version.durationSeconds).toBe(600)
    expect(version.sections[0].groups[0].questions[0].figure).toEqual({ kind: "rect", w: 8, h: 5 })

    expect((await api().post(`/tests/${q.testId}/publish`).send({ revision: 4 }).expect(200)).body.version).toBe(1)
    const exported = (await api().get(`/tests/${q.testId}/export`).expect(200)).body
    expect(exported.sections[0]).toMatchObject({ type: "geometry" })
    expect(exported.sections[0].groups[0].questions[0].figure).toEqual({ kind: "rect", w: 8, h: 5 })
  })

  it("two editors with the same revision: the second gets 409 draft_changed with the new revision and changes nothing", async () => {
    const q = await scaffold("Conflict")

    await api().patch(`/drafts/${q.versionId}`).send({ revision: q.revision, title: "First" }).expect(200)
    const lost = await api().patch(`/drafts/${q.versionId}`).send({ revision: q.revision, title: "Second" }).expect(409)

    expect(lost.body).toMatchObject({ type: "draft_changed", status: 409, revision: q.revision + 1 })
    expect(((await api().get(`/versions/${q.versionId}`)).body as VersionDetail).title).toBe("First")
  })

  it("refuses a question whose answer disagrees with its figure, or whose figure is bad, with violations", async () => {
    const q = await scaffold("Mismatch")

    const wrong = await api().post(`/drafts/${q.versionId}/questions`).send({ revision: q.revision, groupId: q.groupId, ...rect("13 cm²") }).expect(422)
    expect(wrong.body).toMatchObject({ type: "validation_failed", violations: [{ rule: "figure_mismatch" }] })

    const bad = await api().post(`/drafts/${q.versionId}/questions`).send({ revision: q.revision, groupId: q.groupId, ...rect(), figure: { kind: "rect", w: 0, h: 5 } }).expect(422)
    expect(bad.body.violations[0].rule).toBe("invalid_figure")

    expect(((await api().get(`/versions/${q.versionId}`)).body as VersionDetail).revision).toBe(q.revision)
  })

  it("edits a question: whole choice list replaced, revision returned; a locked math question is 409 but removable", async () => {
    const q = await scaffold("Question edits")
    const added = (await api().post(`/drafts/${q.versionId}/questions`).send({ revision: q.revision, groupId: q.groupId, prompt: "Pick one", type: "single_choice", points: 1, choices: [{ label: "a", isCorrect: true }, { label: "b", isCorrect: false }] }).expect(201)).body
    const before = ((await api().get(`/versions/${q.versionId}`)).body as VersionDetail).sections[0].groups[0].questions[0]

    const patched = await api().patch(`/drafts/${q.versionId}/questions/${added.id}`).send({
      revision: added.revision,
      choices: [{ id: before.choices[0].id, label: "A!", isCorrect: true }, { label: "c", isCorrect: false }, { label: "d", isCorrect: false }],
    }).expect(200)

    expect(patched.body).toMatchObject({ id: added.id, revision: added.revision + 1 })
    expect(patched.body.choices.map((c: { label: string }) => c.label)).toEqual(["A!", "c", "d"])

    await sql().query(`INSERT INTO question_math (question_id, canonical_spec, answer_spec, solution_blocks, verification_version, content_hash) VALUES ($1,'{}','{}','[]','v1','h')`, [added.id])
    const locked = await api().patch(`/drafts/${q.versionId}/questions/${added.id}`).send({ revision: patched.body.revision, prompt: "Changed?" }).expect(409)
    expect(locked.body.type).toBe("math_question_locked")

    const removed = await api().del(`/drafts/${q.versionId}/questions/${added.id}?revision=${patched.body.revision}`).expect(200)
    expect(removed.body.revision).toBe(patched.body.revision + 1)
  })

  it("reorders, and a bad order is 400 invalid_order", async () => {
    const q = await scaffold("Order")
    const second = (await api().post(`/drafts/${q.versionId}/sections`).send({ revision: q.revision, ...section, title: "Second" }).expect(201)).body
    const ok = await api().put(`/drafts/${q.versionId}/order`).send({ revision: second.revision, sections: [second.id, q.sectionId] }).expect(200)

    expect(ok.body.revision).toBe(second.revision + 1)
    expect(((await api().get(`/versions/${q.versionId}`)).body as VersionDetail).sections.map((s) => s.title)).toEqual(["Second", "Geometry"])

    const bad = await api().put(`/drafts/${q.versionId}/order`).send({ revision: ok.body.revision, sections: [second.id] }).expect(400)
    expect(bad.body.type).toBe("invalid_order")
    await api().put(`/drafts/${q.versionId}/order`).send({ revision: ok.body.revision }).expect(400)
  })

  it("stimulus rules: an unknown media file is 400, a loosening playback is 422, a bad shape is 400", async () => {
    const q = await scaffold("Stimulus")

    expect((await api().post(`/drafts/${q.versionId}/groups`).send({ revision: q.revision, sectionId: q.sectionId, stimulus: { type: "audio", mediaFilename: "nope.mp3" } }).expect(400)).body.type).toBe("media_not_found")
    expect((await api().post(`/drafts/${q.versionId}/groups`).send({ revision: q.revision, sectionId: q.sectionId, stimulus: { type: "audio" } }).expect(400)).body.type).toBe("invalid_draft_group")

    const withCap = await api().post(`/drafts/${q.versionId}/groups`).send({ revision: q.revision, sectionId: q.sectionId, stimulus: { type: "passage", bodyText: "x", maxPlays: 3 } }).expect(201)
    const loosened = await api().patch(`/drafts/${q.versionId}/sections/${q.sectionId}`).send({ revision: withCap.body.revision, playback: { maxPlays: 2, allowPause: true, allowSeek: true } }).expect(422)

    expect(loosened.body.violations[0]).toMatchObject({ rule: "playback_loosened", sectionId: q.sectionId })
  })

  it("a published version cannot be edited; unknown ids are 404; malformed bodies are 400", async () => {
    const q = await scaffold("Frozen")
    const added = (await api().post(`/drafts/${q.versionId}/questions`).send({ revision: q.revision, groupId: q.groupId, ...rect() }).expect(201)).body

    await api().post(`/tests/${q.testId}/publish`).send({ revision: added.revision }).expect(200)
    expect((await api().patch(`/drafts/${q.versionId}`).send({ revision: added.revision, title: "No" }).expect(409)).body.type).toBe("published_version_immutable")

    const open = await scaffold("Open")
    const zero = "00000000-0000-4000-8000-000000000000"

    expect((await api().patch(`/drafts/${open.versionId}/sections/${zero}`).send({ revision: open.revision, title: "x" }).expect(404)).body.type).toBe("section_not_found")
    expect((await api().del(`/drafts/${open.versionId}/groups/${zero}?revision=${open.revision}`).expect(404)).body.type).toBe("group_not_found")
    expect((await api().patch(`/drafts/${open.versionId}/questions/${zero}`).send({ revision: open.revision, prompt: "x" }).expect(404)).body.type).toBe("draft_question_not_found")
    expect((await api().patch("/drafts/not-a-uuid").send({ revision: 1, title: "x" }).expect(404)).body.type).toBe("draft_not_found")
    expect((await api().patch(`/drafts/${open.versionId}`).send({ title: "no revision" }).expect(400)).body.type).toBe("invalid_draft")
    expect((await api().post(`/drafts/${open.versionId}/sections`).send({ revision: open.revision, title: "x" }).expect(400)).body.issues).toBeInstanceOf(Array)
    expect((await api().post(`/drafts/${open.versionId}/questions`).send({ revision: open.revision, groupId: open.groupId, prompt: "x", type: "single_choice", points: 1, choices: [{ label: "only", isCorrect: true }] }).expect(400)).body.type).toBe("invalid_draft_question")
  })
})
```

In `packages/server/test/admin.e2e.test.ts` adapt the draft-edit tests (grep `draft-edit`): every patch `.send({...})` gains `revision: 1`; "edits a draft prompt and stable choices, then appends its audit row" expects `updated` to equal `{ id, prompt: "Edited prompt?", choices, revision: 2 }`, compares the persisted list with `{ id, prompt, choices }` of `updated` minus `revision`, and the audit `metadata` to `{ versionId: f.versionId, revision: 2, clientId: expect.any(String) }`; "returns 500 when the post-commit audit fails, with the edit already committed" becomes "returns 500 and rolls the edit back when the audit fails": same request, then `expect(stored.rows[0].prompt).toBe(f.question.prompt)` (unchanged) and still no audit row.

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/server && npx vitest run test/drafts-content.e2e.test.ts`
Expected: FAIL (404 on `POST .../sections`).

- [ ] **Step 3: Implement.**

Add to `DraftsService` (add the imports `addGroupSchema`, `addQuestionSchema`, `addSectionSchema`, `patchDraftSchema`, `reorderSchema`, `updateGroupSchema`, `updateSectionSchema` from `@pp/common`; `addGroup`, `addQuestion`, `addSection`, `patchDraftSettings`, `removeGroup`, `removeQuestion`, `removeSection`, `reorderDraft`, `updateGroup`, `updateSection` from `@pp/db/admin`):

```ts
  private draft(versionId: string): void {
    requireUuid(versionId, DRAFT_MISSING())
  }

  private node(id: string, type: string, title: string): void {
    requireUuid(id, notFound(type, title))
  }

  private revisionOf(query: unknown): number {
    return parseBody(revisionQuerySchema, query, "invalid_revision", "Send the draft revision you read as ?revision=.").revision
  }

  patchSettings(versionId: string, body: unknown, actor: AuditActor) {
    this.draft(versionId)

    const { revision, ...changes } = parseBody(patchDraftSchema, body, "invalid_draft", "The draft settings failed validation.")

    return mapErrors(() => patchDraftSettings(this.pool, { versionId, revision, ...changes, actor }))
  }

  addSection(versionId: string, body: unknown, actor: AuditActor) {
    this.draft(versionId)

    const { revision, ...section } = parseBody(addSectionSchema, body, "invalid_draft_section", "The section failed validation.")

    return mapErrors(() => addSection(this.pool, { versionId, revision, section, actor }))
  }

  updateSection(versionId: string, sectionId: string, body: unknown, actor: AuditActor) {
    this.draft(versionId)
    this.node(sectionId, "section_not_found", "No such section exists in this draft.")

    const { revision, ...changes } = parseBody(updateSectionSchema, body, "invalid_draft_section", "The section failed validation.")

    return mapErrors(() => updateSection(this.pool, { versionId, sectionId, revision, changes, actor }))
  }

  removeSection(versionId: string, sectionId: string, query: unknown, actor: AuditActor) {
    this.draft(versionId)
    this.node(sectionId, "section_not_found", "No such section exists in this draft.")

    return mapErrors(() => removeSection(this.pool, { versionId, sectionId, revision: this.revisionOf(query), actor }))
  }

  addGroup(versionId: string, body: unknown, actor: AuditActor) {
    this.draft(versionId)

    const input = parseBody(addGroupSchema, body, "invalid_draft_group", "The question group failed validation.")

    return mapErrors(() => addGroup(this.pool, { versionId, ...input, actor }))
  }

  updateGroup(versionId: string, groupId: string, body: unknown, actor: AuditActor) {
    this.draft(versionId)
    this.node(groupId, "group_not_found", "No such question group exists in this draft.")

    const input = parseBody(updateGroupSchema, body, "invalid_draft_group", "The question group failed validation.")

    return mapErrors(() => updateGroup(this.pool, { versionId, groupId, ...input, actor }))
  }

  removeGroup(versionId: string, groupId: string, query: unknown, actor: AuditActor) {
    this.draft(versionId)
    this.node(groupId, "group_not_found", "No such question group exists in this draft.")

    return mapErrors(() => removeGroup(this.pool, { versionId, groupId, revision: this.revisionOf(query), actor }))
  }

  addQuestion(versionId: string, body: unknown, actor: AuditActor) {
    this.draft(versionId)

    const { revision, groupId, ...question } = parseBody(addQuestionSchema, body, "invalid_draft_question", "The question failed validation.")

    return mapErrors(() => addQuestion(this.pool, { versionId, revision, groupId, question, actor }))
  }

  removeQuestion(versionId: string, questionId: string, query: unknown, actor: AuditActor) {
    this.draft(versionId)
    this.node(questionId, "draft_question_not_found", "No such draft question exists in this version.")

    return mapErrors(() => removeQuestion(this.pool, { versionId, questionId, revision: this.revisionOf(query), actor }))
  }

  reorder(versionId: string, body: unknown, actor: AuditActor) {
    this.draft(versionId)

    const { revision, ...order } = parseBody(reorderSchema, body, "invalid_order", "The new order failed validation.")

    return mapErrors(() => reorderDraft(this.pool, { versionId, revision, order, actor }))
  }
```

Add to `DraftsController` (imports `Patch` from `@nestjs/common`):

```ts
  @Patch("drafts/:versionId")
  patchSettings(@Param("versionId") id: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.drafts.patchSettings(id, body, actorOf(request))
  }

  @Post("drafts/:versionId/sections")
  @HttpCode(201)
  addSection(@Param("versionId") id: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.drafts.addSection(id, body, actorOf(request))
  }

  @Patch("drafts/:versionId/sections/:sectionId")
  updateSection(@Param("versionId") id: string, @Param("sectionId") sectionId: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.drafts.updateSection(id, sectionId, body, actorOf(request))
  }

  @Delete("drafts/:versionId/sections/:sectionId")
  removeSection(@Param("versionId") id: string, @Param("sectionId") sectionId: string, @Query() query: Record<string, unknown>, @Req() request: AdminRequest) {
    return this.drafts.removeSection(id, sectionId, query, actorOf(request))
  }

  @Post("drafts/:versionId/groups")
  @HttpCode(201)
  addGroup(@Param("versionId") id: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.drafts.addGroup(id, body, actorOf(request))
  }

  @Patch("drafts/:versionId/groups/:groupId")
  updateGroup(@Param("versionId") id: string, @Param("groupId") groupId: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.drafts.updateGroup(id, groupId, body, actorOf(request))
  }

  @Delete("drafts/:versionId/groups/:groupId")
  removeGroup(@Param("versionId") id: string, @Param("groupId") groupId: string, @Query() query: Record<string, unknown>, @Req() request: AdminRequest) {
    return this.drafts.removeGroup(id, groupId, query, actorOf(request))
  }

  @Post("drafts/:versionId/questions")
  @HttpCode(201)
  addQuestion(@Param("versionId") id: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.drafts.addQuestion(id, body, actorOf(request))
  }

  @Delete("drafts/:versionId/questions/:questionId")
  removeQuestion(@Param("versionId") id: string, @Param("questionId") questionId: string, @Query() query: Record<string, unknown>, @Req() request: AdminRequest) {
    return this.drafts.removeQuestion(id, questionId, query, actorOf(request))
  }

  @Put("drafts/:versionId/order")
  reorder(@Param("versionId") id: string, @Body() body: unknown, @Req() request: AdminRequest) {
    return this.drafts.reorder(id, body, actorOf(request))
  }
```

Rewrite `AdminService.patchDraftQuestion` (replace the whole method, and its caller in `admin.controller.ts` to pass `actorOf(request)` instead of `request.claims.sub`):

```ts
  async patchDraftQuestion(versionId: string, questionId: string, body: unknown, actor: AuditActor): Promise<AdminQuestion & { revision: number }> {
    if (!UUID_PATTERN.test(versionId) || !UUID_PATTERN.test(questionId)) {
      throw new ProblemException({ type: "draft_question_not_found", title: "No such draft question exists in this version.", status: HttpStatus.NOT_FOUND })
    }

    const patch = parseBody(draftQuestionPatchSchema, body, "invalid_draft_question_patch", "The draft question patch failed validation.")

    // The edit and its audit row commit together: a change that cannot be audited does not happen.
    return mapErrors(() => patchDraftQuestion(this.pool, { versionId, questionId, patch, actor }))
  }
```

(then delete the now-unused imports `AmbiguousDraftTextError`, `InvalidDraftChoicesError`, `DraftQuestionNotFoundError`, `PublishedVersionMutationError` if the linter reports them.)

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/server && npx vitest run test/drafts-content.e2e.test.ts test/admin.e2e.test.ts`
Expected: PASS. If the figure test reports `revision: 3` instead of 4 for the first question, the scaffold uses two writes (section, group) after creation: revisions are 1 (create), 2 (section), 3 (group), so the first question lands on 4: check the assertion order, not the server.

- [ ] **Step 5: Commit**

```bash
git add packages/server
git commit -m "feat(server): draft editing endpoints with revision conflicts, figure and playback rules"
```

---

### Task 18: HTTP: media library, preview URLs, upload tickets and the ticket upload route

**Files:**
- Create: `packages/server/src/media/media-files.ts`, `packages/server/src/admin/{media-library.service,media-upload.service,media-upload.controller}.ts`, `packages/server/src/auth/upload-ticket.guard.ts`
- Modify: `packages/server/src/admin/{admin.service,admin.controller,admin.module}.ts`, Phase 1's `packages/server/test/route-inventory.e2e.test.ts`
- Test: `packages/server/test/media-tickets.e2e.test.ts`

**Interfaces:**
- Consumes: ticket functions (a4), `signMediaUrl`, `ServerConfig.publicBaseUrl` / `adminHost` / `mediaRoot`.
- Produces:
  - `GET /api/admin/media?kind&search&limit&cursor` 200 `AdminMediaPage`; `GET /api/admin/media/:id/preview-url` 200 `{ url, expiresAt }` (a signed `/api/media/<filename>?exp&sig`, valid 10 minutes); 404 `media_not_found`.
  - `POST /api/admin/media/upload-tickets` `{ kind, mimeType }` 201 `UploadTicketCreated`; `GET /api/admin/media/upload-tickets/:ticketId` 200 `UploadTicketStatus`.
  - `POST /api/admin/media` multipart gains the optional field `ticketId` (the browser upload): completes the ticket, requires the same admin subject, resolves identical bytes to the existing asset (`duplicate: true`); without `ticketId` the old behaviour (409 `duplicate_filename`) is unchanged.
  - `POST /api/media-uploads` multipart `file`, header `Authorization: Upload <token>`, guarded by `UploadTicketGuard` BEFORE the body is read: 401 `invalid_upload_token`, 410 `upload_ticket_expired`, 409 `upload_ticket_used`, 415 `mime_kind_mismatch` (ticket stays usable), 413 `file_too_large`; 201 `{ id, kind, filename, originalName, mimeType, byteSize, checksum, duplicate }`.
  - `media-files.ts`: `EXTENSION_BY_MIME`, `checksumOf(buffer)`, `storedNameFor(checksum, extension)`, `writeMediaFile(root, storedName, buffer)`, `cleanOriginalName(name)`.

- [ ] **Step 1: Write the failing test** `packages/server/test/media-tickets.e2e.test.ts`

```ts
import { existsSync } from "node:fs"
import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { PgPool } from "@liam-workspace/node-postgres"
import type { UploadTicketCreated, UploadTicketStatus } from "@pp/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { adminApi, type AdminApi } from "./helpers/admin-api.js"
import { createTestApp, type TestApp } from "./helpers/app.js"

describe("media library and upload tickets over HTTP", () => {
  let app: TestApp | undefined
  let a: AdminApi | undefined
  let mediaRoot = ""

  beforeAll(async () => {
    mediaRoot = await mkdtemp(join(tmpdir(), "pp-tickets-"))
    process.env.MEDIA_ROOT = mediaRoot
    process.env.MEDIA_MAX_BYTES = "1000"
    app = await createTestApp()
    a = await adminApi(app)
  })
  afterAll(async () => {
    await app?.close()
    await rm(mediaRoot, { recursive: true, force: true })
    delete process.env.MEDIA_ROOT
    delete process.env.MEDIA_MAX_BYTES
  })

  const api = () => a!
  const http = () => app!.http.getHttpServer() as App
  const sql = () => app!.get<PgPool>(REQUEST_POOL)
  const ticket = async (mimeType = "audio/mpeg", kind = "audio") =>
    (await api().post("/media/upload-tickets").send({ kind, mimeType }).expect(201)).body as UploadTicketCreated
  const send = (token: string, bytes: Buffer, contentType = "audio/mpeg", name = "talk.mp3") =>
    request(http()).post("/api/media-uploads").set("Authorization", `Upload ${token}`).attach("file", bytes, { filename: name, contentType })
  const mediaRows = async () => (await sql().query(`SELECT 1 FROM media_asset`)).rowCount

  it("creates a ticket whose answer carries everything needed to upload, and shows it pending", async () => {
    const t = await ticket()

    expect(t.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(t.uploadUrl).toBe("https://quiz.icovn.me/api/media-uploads")
    expect(t.browserUrl).toBe(`https://quiz-admin.icovn.me/media?upload=${t.id}`)
    expect(t.curl).toContain(`-H "Authorization: Upload ${t.token}"`)
    expect(t.curl).toContain("type=audio/mpeg")

    const status = (await api().get(`/media/upload-tickets/${t.id}`).expect(200)).body as UploadTicketStatus
    expect(status).toMatchObject({ id: t.id, kind: "audio", mimeType: "audio/mpeg", status: "pending", usedAt: null, media: null })
    expect(JSON.stringify(status)).not.toContain(t.token)
  })

  it("refuses a kind that does not match the MIME type, and anyone but an admin", async () => {
    await api().post("/media/upload-tickets").send({ kind: "audio", mimeType: "image/png" }).expect(400)
    await api().post("/media/upload-tickets").send({ kind: "audio", mimeType: "text/html" }).expect(400)

    const plain = await app!.mint({ sub: "oidc|plain", email: "p@example.com", clientId: "quiz-admin-web" })
    await request(http()).post("/api/admin/media/upload-tickets").set("Authorization", `Bearer ${plain}`).send({ kind: "audio", mimeType: "audio/mpeg" }).expect(403)
  })

  it("uploads with the token alone, stores the bytes, and the ticket then reads used with the media; a second upload is 409", async () => {
    const t = await ticket()
    const bytes = Buffer.from(`ticket-bytes-${Date.now()}`)
    const res = await send(t.token, bytes).expect(201)

    expect(res.body).toMatchObject({ kind: "audio", mimeType: "audio/mpeg", byteSize: bytes.length, originalName: "talk.mp3", duplicate: false })
    expect(res.body.filename).toMatch(/^[0-9a-f]{64}\.mp3$/)
    expect(await readdir(mediaRoot)).toContain(res.body.filename)

    const status = (await api().get(`/media/upload-tickets/${t.id}`).expect(200)).body as UploadTicketStatus
    expect(status).toMatchObject({ status: "used", media: { id: res.body.id, filename: res.body.filename } })
    expect((await send(t.token, Buffer.from("again")).expect(409)).body.type).toBe("upload_ticket_used")

    const audit = await sql().query(`SELECT admin_subject, metadata FROM admin_audit_log WHERE action = 'media_uploaded' AND resource_id = $1`, [res.body.id])
    expect(audit.rows).toEqual([{ admin_subject: api().sub, metadata: expect.objectContaining({ clientId: api().clientId }) }])
  })

  it("checks the token before reading the body: no token, a wrong one and an admin bearer all fail 401 and write nothing", async () => {
    const before = (await readdir(mediaRoot)).length
    const huge = Buffer.alloc(900, "x")
    const t = await ticket()

    for (const header of [undefined, "Upload", "Upload short", `Upload ${"A".repeat(43)}`, `Bearer ${api().token}`, `upload ${t.token}`]) {
      const req = request(http()).post("/api/media-uploads").attach("file", huge, { filename: "a.mp3", contentType: "audio/mpeg" })
      const res = await (header === undefined ? req : req.set("Authorization", header)).expect(401)

      expect(res.body.type).toBe("invalid_upload_token")
    }

    expect((await readdir(mediaRoot)).length).toBe(before)
    expect((await api().get(`/media/upload-tickets/${t.id}`)).body.status).toBe("pending")
  })

  it("an expired ticket is 410", async () => {
    const t = await ticket()

    await sql().query(`UPDATE media_upload_ticket SET expires_at = now() - interval '1 minute' WHERE id = $1`, [t.id])
    expect((await send(t.token, Buffer.from("late")).expect(410)).body.type).toBe("upload_ticket_expired")
    expect((await api().get(`/media/upload-tickets/${t.id}`)).body.status).toBe("expired")
  })

  it("a wrong content type is 415 and leaves the ticket usable; an oversized file is 413", async () => {
    const t = await ticket()

    expect((await send(t.token, Buffer.from("wav"), "audio/wav").expect(415)).body.type).toBe("mime_kind_mismatch")
    expect((await send(t.token, Buffer.alloc(2000, "x")).expect(413)).body.type).toBe("file_too_large")
    expect((await api().get(`/media/upload-tickets/${t.id}`)).body.status).toBe("pending")
    await send(t.token, Buffer.from(`ok-${Date.now()}`)).expect(201)
  })

  it("identical bytes resolve a second ticket to the existing asset: one row, one file", async () => {
    const bytes = Buffer.from(`dup-bytes-${Date.now()}`)
    const first = await send((await ticket()).token, bytes).expect(201)
    const rows = await mediaRows()
    const files = (await readdir(mediaRoot)).length
    const second = await send((await ticket()).token, bytes).expect(201)

    expect(second.body).toMatchObject({ id: first.body.id, duplicate: true })
    expect(await mediaRows()).toBe(rows)
    expect((await readdir(mediaRoot)).length).toBe(files)
  })

  it("two uploads racing on one ticket: one 201, one 409, one row", async () => {
    const t = await ticket()
    const rows = await mediaRows()
    const results = await Promise.all([send(t.token, Buffer.from("race-one")), send(t.token, Buffer.from("race-two"))])

    expect(results.map((r) => r.status).sort()).toEqual([201, 409])
    expect(await mediaRows()).toBe(rows! + 1)
  })

  it("the browser path completes the ticket with the admin bearer; another admin cannot; duplicates resolve instead of 409", async () => {
    const t = await ticket()
    const bytes = Buffer.from(`browser-${Date.now()}`)
    const post = (token: string, ticketId: string, buf: Buffer) =>
      request(http()).post("/api/admin/media").set("Authorization", `Bearer ${token}`).field("ticketId", ticketId).attach("file", buf, { filename: "b.mp3", contentType: "audio/mpeg" })
    const other = await adminApi(app!, "oidc|someone-else", "quiz-admin-web")

    expect((await post(other.token, t.id, bytes).expect(403)).body.type).toBe("upload_ticket_not_yours")

    const done = await post(api().token, t.id, bytes).expect(201)
    expect(done.body).toMatchObject({ duplicate: false })
    expect((await api().get(`/media/upload-tickets/${t.id}`)).body.status).toBe("used")

    const again = await post(api().token, (await ticket()).id, bytes).expect(201)
    expect(again.body).toMatchObject({ id: done.body.id, duplicate: true })
  })

  it("lists the library, searches by the original name, and previews through a signed URL that serves the file", async () => {
    const bytes = Buffer.from(`library-${Date.now()}`)
    const up = await send((await ticket()).token, bytes, "audio/mpeg", "Library Book.mp3").expect(201)

    const list = (await api().get("/media").query({ search: "library book", kind: "audio" }).expect(200)).body
    expect(list.items).toEqual([expect.objectContaining({ id: up.body.id, originalName: "Library Book.mp3", usedBy: 0 })])
    await api().get("/media").query({ limit: "500" }).expect(400)

    const preview = (await api().get(`/media/${up.body.id}/preview-url`).expect(200)).body
    expect(preview.url).toMatch(/^\/api\/media\/[0-9a-f]{64}\.mp3\?exp=\d+&sig=[0-9a-f]+$/)
    expect(existsSync(join(mediaRoot, up.body.filename))).toBe(true)
    await request(http()).get(preview.url).expect(200)
    await api().get("/media/00000000-0000-4000-8000-000000000000/preview-url").expect(404)
  })

  it("the old direct upload still works and still refuses duplicates with 409", async () => {
    const bytes = Buffer.from(`legacy-${Date.now()}`)
    const post = () => request(http()).post("/api/admin/media").set("Authorization", `Bearer ${api().token}`).field("kind", "audio").attach("file", bytes, { filename: "old.mp3", contentType: "audio/mpeg" })

    await post().expect(201)
    expect((await post().expect(409)).body.type).toBe("duplicate_filename")
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/server && npx vitest run test/media-tickets.e2e.test.ts`
Expected: FAIL (`POST /api/admin/media/upload-tickets` is 404).

- [ ] **Step 3: Implement.**

`packages/server/src/media/media-files.ts` (moved out of `admin.service.ts`, whose private `EXTENSION_BY_MIME` and `writeMediaFile` are deleted and imported from here):

```ts
import { createHash } from "node:crypto"
import { mkdir, writeFile } from "node:fs/promises"
import { resolve, sep } from "node:path"
import type { MediaKind } from "@pp/db/admin"

/**
 * The inverse of `media.controller.ts`'s MIME_TYPES: the serving route picks a
 * Content-Type from the stored file's EXTENSION, so an unknown extension would be
 * served as application/octet-stream and `<audio>` would refuse it.
 */
export const EXTENSION_BY_MIME: Record<string, { kind: MediaKind; extension: string } | undefined> = {
  "audio/mpeg": { kind: "audio", extension: "mp3" },
  "audio/wav": { kind: "audio", extension: "wav" },
  "image/png": { kind: "image", extension: "png" },
  "image/jpeg": { kind: "image", extension: "jpg" },
  "image/webp": { kind: "image", extension: "webp" },
}

export const checksumOf = (buffer: Buffer): string => createHash("sha256").update(buffer).digest("hex")

/** Content-addressed: the same bytes always get the same name. */
export const storedNameFor = (checksum: string, extension: string): string => `${checksum}.${extension}`

/** The path comes only from the server-chosen name; the resolve-and-prefix check is insurance. */
export async function writeMediaFile(mediaRootResolved: string, storedName: string, buffer: Buffer): Promise<void> {
  const target = resolve(mediaRootResolved, storedName)

  if (!target.startsWith(mediaRootResolved + sep)) {
    throw new Error(`resolved media path escaped mediaRoot: ${target}`)
  }

  await mkdir(mediaRootResolved, { recursive: true })
  await writeFile(target, buffer)
}

/** What the uploader called the file, for display only: no path parts, no control characters. */
export function cleanOriginalName(name: unknown): string | null {
  if (typeof name !== "string") {
    return null
  }

  const base = name.replace(/[\u0000-\u001f\u007f]/gu, "").split(/[\\/]/u).pop()?.trim() ?? ""

  return base === "" ? null : base.slice(0, 200)
}
```

`admin.service.ts`: import `{ EXTENSION_BY_MIME, checksumOf, cleanOriginalName, storedNameFor, writeMediaFile }` from `../media/media-files.js`; delete the local `EXTENSION_BY_MIME` and `writeMediaFile`; in `uploadMedia` use `const checksum = checksumOf(file.buffer)` and `const storedName = storedNameFor(checksum, rules.extension)` and add `originalName: cleanOriginalName(file.originalname)` to the `recordMediaAsset` input; add `originalName: row.originalName` to `toUploadResult` and `UploadMediaResult`; export `pageQueryShape`, `parseAdminQuery` and `UUID_PATTERN` (delete the duplicate `UUID_PATTERN` in `draft-problems.ts` and import this one if you prefer one copy).

`packages/server/src/auth/upload-ticket.guard.ts`:

```ts
import { type CanActivate, type ExecutionContext, HttpStatus, Inject, Injectable } from "@nestjs/common"
import type { Clock } from "@pp/common"
import { findTicketByToken, ticketState, type UploadTicketRow } from "@pp/db/admin"
import type { PgPool } from "@liam-workspace/node-postgres"
import { ProblemException } from "../attempts/problem.exception.js"
import { CLOCK, REQUEST_POOL } from "../database/tokens.js"

const TOKEN = /^Upload ([A-Za-z0-9_-]{43})$/u

/**
 * Authenticates `POST /api/media-uploads` by its one-time ticket token. It runs
 * as a guard, so it answers before multer reads a byte of the body. The token is
 * never logged or put in an error.
 */
@Injectable()
export class UploadTicketGuard implements CanActivate {
  constructor(
    @Inject(REQUEST_POOL) private readonly pool: PgPool,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<{ headers: Record<string, string | undefined>; uploadTicket?: UploadTicketRow }>()
    const match = TOKEN.exec(req.headers.authorization ?? "")
    const ticket = match ? await findTicketByToken(this.pool, match[1]) : null

    if (!ticket) {
      throw new ProblemException({ type: "invalid_upload_token", title: "Missing or unknown upload token.", status: HttpStatus.UNAUTHORIZED })
    }

    const state = ticketState(ticket, this.clock.now())

    if (state === "used") {
      throw new ProblemException({ type: "upload_ticket_used", title: "This upload ticket was already used.", status: HttpStatus.CONFLICT })
    }

    if (state === "expired") {
      throw new ProblemException({ type: "upload_ticket_expired", title: "This upload ticket has expired.", status: HttpStatus.GONE })
    }

    req.uploadTicket = ticket

    return true
  }
}
```

`packages/server/src/admin/media-upload.service.ts`:

```ts
import { resolve } from "node:path"
import type { PgPool } from "@liam-workspace/node-postgres"
import { HttpStatus, Inject, Injectable } from "@nestjs/common"
import type { Clock } from "@pp/common"
import { completeUploadTicket, type AuditActor } from "@pp/db/admin"
import { ProblemException } from "../attempts/problem.exception.js"
import { loadServerConfig } from "../config.js"
import { CLOCK, JOB_POOL } from "../database/tokens.js"
import { EXTENSION_BY_MIME, checksumOf, cleanOriginalName, storedNameFor, writeMediaFile } from "../media/media-files.js"
import { mapErrors } from "./draft-problems.js"
import type { MulterFile } from "./admin.service.js"

export interface TicketUploadResult {
  id: string
  kind: "audio" | "image"
  filename: string
  originalName: string | null
  mimeType: string
  byteSize: number
  checksum: string
  duplicate: boolean
}

@Injectable()
export class MediaUploadService {
  constructor(
    @Inject(JOB_POOL) private readonly pool: PgPool,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** One path for the token route and the browser path: lock the ticket, store or resolve, mark used. */
  async redeem(input: { ticketId: string; file: MulterFile | undefined; actor: AuditActor; requireSubject?: string }): Promise<TicketUploadResult> {
    const { file } = input
    const mimeType = file?.mimetype.toLowerCase() ?? ""
    const rules = EXTENSION_BY_MIME[mimeType]

    if (!file || !rules) {
      throw new ProblemException({ type: "mime_kind_mismatch", title: "Unsupported media type.", status: HttpStatus.UNSUPPORTED_MEDIA_TYPE })
    }

    const checksum = checksumOf(file.buffer)
    const filename = storedNameFor(checksum, rules.extension)
    const root = resolve(loadServerConfig().mediaRoot)
    const out = await mapErrors(() =>
      completeUploadTicket(this.pool, {
        ticketId: input.ticketId,
        now: this.clock.now(),
        actor: input.actor,
        ...(input.requireSubject === undefined ? {} : { requireSubject: input.requireSubject }),
        file: { mimeType, byteSize: file.buffer.length, checksum, filename, originalName: cleanOriginalName(file.originalname) },
        write: () => writeMediaFile(root, filename, file.buffer),
      }),
    )

    return {
      id: out.asset.id, kind: out.asset.kind, filename: out.asset.filename, originalName: out.asset.originalName,
      mimeType: out.asset.mimeType, byteSize: out.asset.byteSize, checksum: out.asset.checksum, duplicate: out.duplicate,
    }
  }
}
```

`packages/server/src/admin/media-upload.controller.ts`:

```ts
import { Controller, HttpCode, Post, Req, UploadedFile, UseFilters, UseGuards, UseInterceptors } from "@nestjs/common"
import { FileInterceptor } from "@nestjs/platform-express"
import type { UploadTicketRow } from "@pp/db/admin"
import { ProblemExceptionFilter } from "../attempts/problem.filter.js"
import { UploadTicketGuard } from "../auth/upload-ticket.guard.js"
import type { MulterFile } from "./admin.service.js"
import { MediaUploadService, type TicketUploadResult } from "./media-upload.service.js"
import { MulterPayloadTooLargeFilter } from "./multer-payload-too-large.filter.js"

/**
 * Authenticated only by the one-time ticket token (`Authorization: Upload <token>`).
 * No JwksGuard: this token can add exactly one media file and nothing else.
 */
@Controller("media-uploads")
@UseGuards(UploadTicketGuard)
@UseFilters(ProblemExceptionFilter, MulterPayloadTooLargeFilter)
export class MediaUploadController {
  constructor(private readonly uploads: MediaUploadService) {}

  @Post()
  @HttpCode(201)
  @UseInterceptors(FileInterceptor("file"))
  upload(@UploadedFile() file: MulterFile | undefined, @Req() request: { uploadTicket: UploadTicketRow }): Promise<TicketUploadResult> {
    const { uploadTicket: ticket } = request

    return this.uploads.redeem({
      ticketId: ticket.id,
      file,
      actor: { subject: ticket.createdBy, clientId: ticket.createdClientId },
    })
  }
}
```

`packages/server/src/admin/media-library.service.ts`:

```ts
import type { PgPool } from "@liam-workspace/node-postgres"
import { Inject, Injectable } from "@nestjs/common"
import { uploadTicketRequestSchema, type AdminMediaPage, type Clock, type UploadTicketCreated, type UploadTicketStatus } from "@pp/common"
import { createUploadTicket, listAdminMedia, loadAdminMedia, loadUploadTicket, ticketState, type AuditActor } from "@pp/db/admin"
import { z } from "zod"
import { loadServerConfig } from "../config.js"
import { CLOCK, JOB_POOL, REQUEST_POOL } from "../database/tokens.js"
import { signMediaUrl } from "../media/media-signing.js"
import { pageQueryShape, parseAdminQuery, readAdminPage } from "./admin.service.js"
import { mapErrors, notFound, parseBody, requireUuid } from "./draft-problems.js"

const mediaQuerySchema = z.strictObject({
  ...pageQueryShape,
  kind: z.enum(["audio", "image"]).optional(),
  search: z.string().trim().max(200).optional(),
})
const PREVIEW_MS = 10 * 60 * 1000
const MISSING = () => notFound("media_not_found", "No such media file exists.")

@Injectable()
export class MediaLibraryService {
  constructor(
    @Inject(JOB_POOL) private readonly pool: PgPool,
    @Inject(REQUEST_POOL) private readonly readPool: PgPool,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  list(query: Record<string, unknown>): Promise<AdminMediaPage> {
    const parsed = parseAdminQuery(mediaQuerySchema, query)

    return readAdminPage(() => listAdminMedia(this.readPool, parsed))
  }

  async previewUrl(id: string): Promise<{ url: string; expiresAt: string }> {
    requireUuid(id, MISSING())

    const media = await loadAdminMedia(this.readPool, id)

    if (!media) {
      throw MISSING()
    }

    const expiresAt = new Date(this.clock.now().getTime() + PREVIEW_MS)

    return { url: signMediaUrl(media.filename, expiresAt, loadServerConfig().mediaSigningSecret), expiresAt: expiresAt.toISOString() }
  }

  async createTicket(body: unknown, actor: AuditActor): Promise<UploadTicketCreated> {
    const { kind, mimeType } = parseBody(uploadTicketRequestSchema, body, "invalid_upload_ticket", "The upload ticket request failed validation.")
    const made = await mapErrors(() => createUploadTicket(this.pool, { kind, mimeType, now: this.clock.now(), actor }))
    const config = loadServerConfig()
    const uploadUrl = `${config.publicBaseUrl}/api/media-uploads`

    return {
      id: made.id,
      token: made.token,
      expiresAt: made.expiresAt.toISOString(),
      uploadUrl,
      browserUrl: `https://${config.adminHost}/media?upload=${made.id}`,
      curl: `curl -sS -X POST ${uploadUrl} -H "Authorization: Upload ${made.token}" -F "file=@/path/to/file;type=${mimeType}"`,
    }
  }

  async ticket(id: string): Promise<UploadTicketStatus> {
    requireUuid(id, notFound("upload_ticket_not_found", "No such upload ticket."))

    const found = await loadUploadTicket(this.readPool, id)

    if (!found) {
      throw notFound("upload_ticket_not_found", "No such upload ticket.")
    }

    const media = found.ticket.mediaAssetId ? await loadAdminMedia(this.readPool, found.ticket.mediaAssetId) : null

    return {
      id: found.ticket.id,
      kind: found.ticket.kind,
      mimeType: found.ticket.mimeType,
      status: ticketState(found.ticket, this.clock.now()),
      expiresAt: found.ticket.expiresAt.toISOString(),
      usedAt: found.ticket.usedAt?.toISOString() ?? null,
      media,
    }
  }
}
```

`admin.controller.ts`: change `AdminMediaController` to inject `MediaLibraryService` and `MediaUploadService` next to `AdminService` and add, in this order (the two-segment static route before the parameter route):

```ts
  @Get()
  list(@Query() query: Record<string, unknown>) {
    return this.library.list(query)
  }

  @Post("upload-tickets")
  @HttpCode(201)
  createTicket(@Body() body: unknown, @Req() request: AdminRequest) {
    return this.library.createTicket(body, actorOf(request))
  }

  @Get("upload-tickets/:ticketId")
  ticket(@Param("ticketId") ticketId: string) {
    return this.library.ticket(ticketId)
  }

  @Get(":id/preview-url")
  preview(@Param("id") id: string) {
    return this.library.previewUrl(id)
  }
```

and change `upload` to

```ts
  @Post()
  @HttpCode(201)
  @UseInterceptors(FileInterceptor("file"))
  upload(@Body("kind") kind: unknown, @Body("ticketId") ticketId: unknown, @UploadedFile() file: MulterFile | undefined, @Req() request: AdminRequest) {
    const actor = actorOf(request)

    return typeof ticketId === "string" && ticketId !== ""
      ? this.uploads.redeem({ ticketId, file, actor, requireSubject: actor.subject })
      : this.admin.uploadMedia(kind, file, actor)
  }
```

(a non-UUID `ticketId` reaches the database as an unknown ticket: `completeUploadTicket` selects with a uuid parameter, so guard it in `redeem` with `if (!UUID_PATTERN.test(input.ticketId)) throw notFound("upload_ticket_not_found", ...)` before the call.)

`admin.module.ts`: add `MediaUploadController` to `controllers`; `MediaLibraryService`, `MediaUploadService`, `UploadTicketGuard` to `providers`.

Phase 1's `test/route-inventory.e2e.test.ts`: (1) change `type Decision = "student" | "admin" | "public" | "none"` to also allow `"upload"`; (2) at the top of `decide` add `if (guards.includes("UploadTicketGuard")) { return "upload" }`; (3) in the test "puts exactly one role guard on a guarded route, behind JwksGuard" filter with `r.decision !== "public" && r.decision !== "upload"`; (4) add a test:

```ts
  it("lists the one route authenticated by an upload ticket, which has no JwksGuard", () => {
    const upload = inventory(app!).filter((route) => route.decision === "upload")

    expect(upload.map((route) => route.route)).toEqual(["POST media-uploads"])
    expect(upload[0].guards).toEqual(["UploadTicketGuard"])
  })
```

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/server && npx vitest run test/media-tickets.e2e.test.ts test/admin-media.e2e.test.ts test/route-inventory.e2e.test.ts`
Expected: PASS. If the race test returns `[201, 201]`, `completeUploadTicket` is not locking (Task 14); if `[201, 500]`, the second request failed on the unique filename: `recordMediaAssetOrExisting` must use `ON CONFLICT (filename) DO NOTHING`.

- [ ] **Step 5: Commit**

```bash
git add packages/server
git commit -m "feat(server): media library, preview URLs, upload tickets and the ticket upload route"
```

---

## Interfaces for later plans (this file's output)

- HTTP contract: every route in the tables of Tasks 16 to 18, the problem types listed there, `revision` in every draft-changing body or `?revision=` on `DELETE`.
- Server exports: `toProblem`, `mapErrors`, `parseBody`, `requireUuid`, `notFound` (`draft-problems.ts`); `actorOf`, `AdminRequest` (`admin.controller.ts`); `UploadTicketGuard`; `MediaUploadService.redeem`; `media-files.ts` helpers; `ServerConfig.publicBaseUrl`.
- Test helper `adminApi(app, sub?, clientId?)` in `packages/server/test/helpers/admin-api.ts`.
- Config: `PUBLIC_BASE_URL` (default `https://quiz.icovn.me`), `ADMIN_HOST` (Phase 1b), `MEDIA_ROOT`, `MEDIA_MAX_BYTES`, `MEDIA_SIGNING_SECRET`.

## Self-review

- Spec coverage here: the full API table of Phase 2 (create, revise, delete draft, delete quiz, archive/unarchive, `PATCH /drafts/:versionId`, sections/groups/questions POST/PATCH/DELETE, order, validation, publish with `revision`, media list and preview, upload tickets create and get), the ticket upload route with its guard before the body, the browser upload sending the ticket id, duplicate bytes resolving, single use, 10-minute expiry, and the race test. Additions beyond the table, needed by the screens and MCP: `GET /versions/:versionId`.
- Not here: audit completeness for the older changes, OpenAPI, learner app (a6).
- Placeholders: none. Names are spelled identically to the earlier files.
