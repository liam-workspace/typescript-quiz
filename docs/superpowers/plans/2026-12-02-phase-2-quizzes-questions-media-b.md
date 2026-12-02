# Phase 2 (b): Quizzes, Questions and Media, the MCP Write Tools

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let Claude manage quizzes through the admin MCP: 24 new tools (lifecycle, section, group and question editing with a geometry `figure`, reorder, validate, publish, media list and two-step upload), each mapping to one admin API route, annotated read-only or destructive, with API problems and the draft revision shown back to the model.

**Architecture:** The gateway stays a stateless sidecar. `ApiClient.send` generalises the Phase 1 client to POST, PUT, PATCH and DELETE under the same `/api/admin/` allowlist and a body cap; `defineTool` (exported from Phase 1's `admin-tools.ts`) gains `method`, `annotations`, `body` and `requestFor`; the write tools live in `admin-write-tools.ts` and are served after the nine read tools. Tool arguments are validated locally with Zod schemas mirrored from `@pp/common` (pinned by parity tests), so the gateway never imports `@pp/db` and not `@pp/common` at run time.

**Tech Stack:** `@modelcontextprotocol/sdk` 1.32.0, Zod 4, Vitest 4. No Docker needed: `cd packages/mcp && npx vitest run src/...`.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 2: Lifecycle, Draft editing, Concurrency, Publication checks, API, Media upload, Surfaces, Geometry figures, Data; Errors and audit; Testing). Earlier plans, executed before this one: `2026-12-02-phase-1-security-and-admin-mcp.md` (token policy, guards, `AuditActor`/`insertAdminAudit`, `GET /api/admin/me`, MCP read tools and `defineTool`), `2026-12-02-phase-1b-admin-app-split.md` (`packages/admin` shell and API client) and `2026-12-02-phase-1b-part-2-admin-ui-kit-and-screens.md` (UI kit, quizzes/results/learners screens; read its "Interfaces" section first).

**This plan is split by layer into ordered files** (task numbers are continuous, execute in this order):
  - `2026-12-02-phase-2-quizzes-questions-media-a.md`: Tasks 1-3, the shared figure renderer, interchange schema and draft contract in `@pp/common`
  - `2026-12-02-phase-2-quizzes-questions-media-a2.md`: Tasks 4-8, migration 1018 and the database core: lock and revision, version read, create, archive, delete, revise
  - `2026-12-02-phase-2-quizzes-questions-media-a3.md`: Tasks 9-11, draft editing in the database: settings, sections, groups, questions, reorder
  - `2026-12-02-phase-2-quizzes-questions-media-a4.md`: Tasks 12-15, validation and publish by revision, admin reads, media upload tickets, archived-quiz rules
  - `2026-12-02-phase-2-quizzes-questions-media-a5.md`: Tasks 16-18, the HTTP API: lifecycle, draft content, media library and upload tickets
  - `2026-12-02-phase-2-quizzes-questions-media-a6.md`: Tasks 19-21, audit completeness, OpenAPI and the learner app (geometry and figures)
  - `2026-12-02-phase-2-quizzes-questions-media-b.md`: Tasks 22-26, the MCP write tools (this file)
  - `2026-12-02-phase-2-quizzes-questions-media-c.md`: Tasks 27-30, the admin app foundations: API clients, form model, previews, figure editor
  - `2026-12-02-phase-2-quizzes-questions-media-c2.md`: Tasks 31-33, the admin app: editor shell, create/import/export, quiz page and publish
  - `2026-12-02-phase-2-quizzes-questions-media-c3.md`: Tasks 34-36, the admin app: section, group and question forms, questions list
  - `2026-12-02-phase-2-quizzes-questions-media-c4.md`: Tasks 37-39, the admin app: media, the browser upload page, nav and the final gate

**Earlier file:** `2026-12-02-phase-2-quizzes-questions-media-a6.md` (must be executed first; its "Interfaces for later plans" lists what this file consumes). **This file is continued by `2026-12-02-phase-2-quizzes-questions-media-c.md`.**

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

1. A tool argument that tries to change the path (`../me`, `%2e%2e`, a `?x=1` suffix on an id, a URL-shaped id, a non-UUID) must never reach the API, for read tools and write tools alike. Tasks 22, 24 and 25.
2. A `figure` the shared schema refuses (zero size, a triangle at 180, `"?"` as a string number, an extra key) is refused locally too, and one it accepts is accepted: the two schemas cannot drift. Task 25 (parity test).
3. A change made at an out-of-date revision comes back to Claude as `draft_changed` with the current revision (and no token, no stack), so it can read again and retry. Tasks 22 and 23.
4. Exactly publish, delete (draft and quiz), archive and remove carry `destructiveHint`; reads carry `readOnlyHint`; nothing else is destructive. Tasks 24 to 26.
5. A request body over the 256 KB cap is refused before any network call, and an oversized API answer still becomes "Tool result is too large." Tasks 22 and 23.

## File structure

- `packages/mcp/src/api`: modify `client.ts`, `client.test.ts`.
- `packages/mcp/src/protocol`: modify `admin-tools.ts`, `mcp-server.ts` and their tests; create `admin-write-tools.ts`, `admin-write-tools.test.ts`.
- `README.md` (MCP section).

---

### Task 22: MCP API client: write methods, a safe request body, the revision in problem summaries

**Files:**
- Modify: `packages/mcp/src/api/client.ts`, `packages/mcp/src/api/client.test.ts` (Phase 1)

**Interfaces:**
- Consumes: Phase 1's `ApiClient`, `ApiError`, `ProblemSummary`, `summarizeProblem`, `createApiClient`, `adminTarget` (the `/api/admin/` allowlist).
- Produces:
  - `type AdminMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"`, `interface AdminCall { readonly method: AdminMethod; readonly path: string; readonly body?: unknown }`
  - `ApiClient.send(call: AdminCall): Promise<unknown>`; `ApiClient.get(path)` is now `send({ method: "GET", path })`. Same allowlist for every method (a path that does not normalise to `/api/admin/...` throws before any request); a JSON body is sent with `Content-Type: application/json` only when there is one; a body over 262 144 characters throws `Error("MCP request body is too large")` before any request.
  - `ProblemSummary.revision?: number` (kept when an integer, so a `draft_changed` problem tells Claude the current revision); `summarizeProblem` keeps it.

- [ ] **Step 1: Write the failing tests.** Append to `packages/mcp/src/api/client.test.ts` (it already has `config`, `BEARER`, `client(response)`):

```ts
describe("write methods", () => {
  it("sends a JSON body with its content type, and the bearer, to an admin path", async () => {
    const { fetchFn, api } = client(new Response(JSON.stringify({ revision: 2 })))

    await expect(
      api.send({ method: "PATCH", path: "/api/admin/drafts/v1", body: { revision: 1, title: "T" } }),
    ).resolves.toEqual({ revision: 2 })
    expect(fetchFn).toHaveBeenCalledWith(
      "https://api.example.test/api/admin/drafts/v1",
      expect.objectContaining({
        method: "PATCH",
        body: '{"revision":1,"title":"T"}',
        headers: { Authorization: `Bearer ${BEARER}`, "Content-Type": "application/json" },
      }),
    )
  })

  it("sends no content type and no body for a DELETE or a bodiless POST", async () => {
    const { fetchFn, api } = client(new Response("{}"))

    await api.send({ method: "DELETE", path: "/api/admin/tests/t1?revision=3" })

    const init = fetchFn.mock.calls[0][1] as RequestInit
    expect(init.method).toBe("DELETE")
    expect(init.body).toBeUndefined()
    expect(init.headers).toEqual({ Authorization: `Bearer ${BEARER}` })
  })

  it.each([
    ["POST", "/api/me"],
    ["PUT", "/api/admin/../me"],
    ["DELETE", "/api/admin/%2e%2e/tests"],
    ["PATCH", "//evil.example.test/api/admin/x"],
    ["POST", "https://evil.example.test/api/admin/x"],
  ] as const)("refuses %s %s before any request", async (method, path) => {
    const { fetchFn, api } = client(new Response("{}"))

    await expect(api.send({ method, path, body: {} })).rejects.toThrow("not allowlisted")
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it("refuses an unknown method and an oversized body before any request", async () => {
    const { fetchFn, api } = client(new Response("{}"))

    await expect(api.send({ method: "TRACE" as never, path: "/api/admin/x" })).rejects.toThrow("not allowlisted")
    await expect(
      api.send({ method: "POST", path: "/api/admin/tests/import", body: { x: "y".repeat(262_200) } }),
    ).rejects.toThrow("too large")
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it("keeps the current revision of a draft_changed problem, and only an integer one", async () => {
    const conflict = (revision: unknown) =>
      client(new Response(JSON.stringify({ type: "draft_changed", title: "The draft changed since you read it.", status: 409, revision, token: BEARER }), { status: 409 }))

    await expect(conflict(7).api.send({ method: "PATCH", path: "/api/admin/drafts/v", body: {} })).rejects.toMatchObject({
      status: 409,
      problem: { type: "draft_changed", revision: 7 },
    })
    expect(summarizeProblem({ type: "x", title: "y", revision: "7" })).toEqual({ type: "x", title: "y" })
    expect(summarizeProblem({ type: "x", title: "y", revision: 1.5 })).toEqual({ type: "x", title: "y" })
    expect(JSON.stringify(summarizeProblem({ type: "x", title: "y", revision: 3, token: BEARER }))).not.toContain(BEARER)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/mcp && npx vitest run src/api/client.test.ts`
Expected: FAIL (`api.send is not a function`).

- [ ] **Step 3: Implement** in `packages/mcp/src/api/client.ts`:

Replace the `ApiClient` interface with

```ts
export type AdminMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"

export interface AdminCall {
  readonly method: AdminMethod
  readonly path: string
  readonly body?: unknown
}

export interface ApiClient {
  get(path: string): Promise<unknown>
  send(call: AdminCall): Promise<unknown>
}
```

add `readonly revision?: number` to `ProblemSummary`; in `summarizeProblem` replace the final `return { type, title, ...violations..., ...issues... }` with the same object plus `...(Number.isInteger(record.revision) ? { revision: record.revision as number } : {}),`; add near the other constants `const METHODS: readonly string[] = ["GET", "POST", "PUT", "PATCH", "DELETE"]` and `const MAX_BODY_CHARS_OUT = 262_144`; and replace the object returned by `createApiClient` with

```ts
  async function send(call: AdminCall): Promise<unknown> {
    if (!METHODS.includes(call.method)) {
      throw new Error("MCP API path is not allowlisted")
    }

    const target = adminTarget(call.path)
    const payload = call.body === undefined ? undefined : JSON.stringify(call.body)

    if (payload !== undefined && payload.length > MAX_BODY_CHARS_OUT) {
      throw new Error("MCP request body is too large")
    }

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), config.apiTimeoutMs)

    try {
      const response = await fetchFn(`${config.apiBaseUrl}${target}`, {
        method: call.method,
        headers: {
          Authorization: `Bearer ${bearer}`,
          ...(payload === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(payload === undefined ? {} : { body: payload }),
        signal: controller.signal,
      })

      if (!response.ok) {
        throw new ApiError(response.status, await readProblem(response))
      }

      return await response.json()
    } finally {
      clearTimeout(timeout)
    }
  }

  return { send, get: (path: string) => send({ method: "GET", path }) }
```

(the `Phase 1` test that asserts `headers: { Authorization: ... }` for a GET still holds: a GET has no body, so no content type is added.)

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/mcp && npx vitest run src/api/client.test.ts`
Expected: PASS (the Phase 1 cases and the new ones).

- [ ] **Step 5: Commit**

```bash
git add packages/mcp/src/api
git commit -m "feat(mcp): API client sends admin writes, with the same path allowlist and a body cap"
```

---

### Task 23: Tool registry that can write; the server sends writes through it

**Files:**
- Modify: `packages/mcp/src/protocol/admin-tools.ts`, `packages/mcp/src/protocol/mcp-server.ts`, `packages/mcp/src/protocol/admin-tools.test.ts`, `packages/mcp/src/protocol/mcp-server.test.ts` (Phase 1 files)
- Create: `packages/mcp/src/protocol/admin-write-tools.ts` (empty registry here, filled by Tasks 24 to 26)

**Interfaces:**
- Consumes: Task 22 `AdminCall`, `AdminMethod`, `ApiClient.send`; Phase 1 `AdminTool`, `adminTools`, `ADMIN_LIST_LIMIT`.
- Produces: `AdminTool` gains `method: AdminMethod` and `requestFor(rawArguments): AdminCall` (validates once; `pathFor` stays and returns `requestFor(...).path`); `defineTool` is exported and takes optional `method`, `annotations`, `body`; exported helpers `READ_ONLY`, `WRITE`, `DESTRUCTIVE`, `withQuery`, `uuidProperty`, `limit`, `cursor`, `search`, `limitProperty`, `cursorProperty`, `searchProperty`; `adminWriteTools: readonly AdminTool[]` (in `admin-write-tools.ts`); `buildMcpServer` serves `[...adminTools, ...adminWriteTools]`, sends a GET through `api.get` (as before) and any other method through `api.send`; `toolDefinitions` lists all of them.

- [ ] **Step 1: Write the failing tests.** Add to `packages/mcp/src/protocol/admin-tools.test.ts`:

```ts
describe("the registry can describe a write", () => {
  it("every read tool still resolves to a GET with the same path", () => {
    for (const tool of adminTools) {
      expect(tool.method, tool.name).toBe("GET")
    }

    expect(byName("get_quiz").requestFor({ testId: UUID })).toEqual({ method: "GET", path: `/api/admin/tests/${UUID}` })
    expect(byName("get_quiz").pathFor({ testId: UUID })).toBe(`/api/admin/tests/${UUID}`)
  })
})
```

Add to `packages/mcp/src/protocol/mcp-server.test.ts` (use its `connect` helper; widen it so a fake can also provide `send`: change its signature to `connect(get: ApiClient["get"], onChallenge = vi.fn(), send: ApiClient["send"] = vi.fn())` and pass `{ api: { get, send }, onChallenge }`), and replace the Phase 1 assertions that pin the list to nine: `lists exactly the nine admin tools and no student tool` becomes

```ts
  it("lists the read tools first, then the write tools, and no student tool", () => {
    expect(toolDefinitions.slice(0, adminTools.length).map((tool) => tool.name)).toEqual(adminTools.map((tool) => tool.name))
    expect(toolDefinitions).toHaveLength(adminTools.length + adminWriteTools.length)
    for (const student of ["list_published_tests", "get_test_details", "list_finished_attempts", "get_attempt_result", "get_attempt_review"]) {
      expect(toolDefinitions.map((tool) => tool.name)).not.toContain(student)
    }
    for (const tool of toolDefinitions) {
      expect(typeof tool.annotations?.readOnlyHint, tool.name).toBe("boolean")
    }
  })
```

`expect(listed.tools).toHaveLength(9)` becomes `toHaveLength(toolDefinitions.length)`. Add (importing `adminWriteTools` from `./admin-write-tools.js`):

```ts
  it("sends a write through api.send with its method and body, and reads through api.get", async () => {
    const send = vi.fn().mockResolvedValue({ revision: 2 })
    const get = vi.fn().mockResolvedValue({ items: [] })
    const { client } = await connect(get, vi.fn(), send)
    const tool = adminWriteTools.find((t) => t.name === "create_quiz")!

    await client.callTool({ name: "list_quizzes", arguments: {} })
    expect(get).toHaveBeenCalledWith("/api/admin/tests")
    expect(send).not.toHaveBeenCalled()

    const result = await client.callTool({ name: tool.name, arguments: tool.sampleArguments })
    expect(send).toHaveBeenCalledWith(tool.requestFor(tool.sampleArguments))
    expect(textOf(result)).toBe('{"revision":2}')
  })

  it("surfaces a draft_changed problem with the current revision to Claude", async () => {
    const problem = { type: "draft_changed", title: "The draft changed since you read it.", revision: 5 }
    const tool = adminWriteTools.find((t) => t.name === "create_quiz")!
    const { client } = await connect(vi.fn(), vi.fn(), vi.fn().mockRejectedValue(new ApiError(409, problem)))
    const result = await client.callTool({ name: tool.name, arguments: tool.sampleArguments })

    expect((result as { isError?: boolean }).isError).toBe(true)
    expect(JSON.parse(textOf(result))).toEqual({ error: { status: 409, ...problem } })
  })
```

(`tool.sampleArguments` is the small field every tool declares for tests; `defineTool` fills it from `sample`.)

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/mcp && npx vitest run src/protocol`
Expected: FAIL (`tool.method` is undefined; `./admin-write-tools.js` does not exist).

- [ ] **Step 3: Implement.**

`admin-tools.ts`: add `import type { AdminCall, AdminMethod } from "../api/client.js"`; export the helpers (`export const limit`, `cursor`, `search`, `limitProperty`, `cursorProperty`, `searchProperty`, `uuidProperty`, `withQuery`, `READ_ONLY`); add

```ts
export const WRITE: Tool["annotations"] = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
}

/** Publish, delete, remove and archive: the client should ask the person before calling. */
export const DESTRUCTIVE: Tool["annotations"] = { ...WRITE, destructiveHint: true }
```

and replace the `AdminTool` interface and `defineTool` with

```ts
export interface AdminTool {
  readonly name: string
  readonly description: string
  /** The key of the endpoint in docs/api/openapi.yaml (pinned by a test). */
  readonly contractPath: string
  readonly method: AdminMethod
  readonly inputSchema: Tool["inputSchema"]
  readonly annotations: Tool["annotations"]
  readonly argumentNames: readonly string[]
  /** Valid arguments for the tests; never advertised. */
  readonly sampleArguments: Record<string, unknown>
  /** Validates the arguments (throws ZodError) and returns the API path. */
  pathFor(rawArguments: unknown): string
  /** Validates the arguments (throws ZodError) and returns the whole API call. */
  requestFor(rawArguments: unknown): AdminCall
}

export function defineTool<Shape extends z.ZodRawShape>(spec: {
  name: string
  description: string
  contractPath: string
  method?: AdminMethod
  annotations?: Tool["annotations"]
  schema: z.ZodObject<Shape>
  properties: Record<string, object>
  required?: string[]
  sample?: Record<string, unknown>
  path: (args: z.infer<z.ZodObject<Shape>>) => string
  body?: (args: z.infer<z.ZodObject<Shape>>) => unknown
}): AdminTool {
  const requestFor = (rawArguments: unknown): AdminCall => {
    const parsed = spec.schema.parse(rawArguments)

    return {
      method: spec.method ?? "GET",
      path: spec.path(parsed),
      ...(spec.body ? { body: spec.body(parsed) } : {}),
    }
  }

  return {
    name: spec.name,
    description: spec.description,
    contractPath: spec.contractPath,
    method: spec.method ?? "GET",
    inputSchema: {
      type: "object",
      properties: spec.properties,
      required: spec.required ?? [],
      additionalProperties: false,
    },
    annotations: spec.annotations ?? READ_ONLY,
    argumentNames: Object.keys(spec.schema.shape),
    sampleArguments: spec.sample ?? {},
    pathFor: (rawArguments) => requestFor(rawArguments).path,
    requestFor,
  }
}
```

(in the existing nine definitions nothing changes: each omits `method`, `annotations`, `body`, `sample`.)

`admin-write-tools.ts` (this task: the registry with the shared pieces, `get_version` which proves the read path of a new tool, and `create_quiz` which proves the write path):

```ts
import { z } from "zod"
import { WRITE, defineTool, uuidProperty, type AdminTool } from "./admin-tools.js"

const id = z.uuid()
const revision = z.number().int().min(1).max(2_147_483_647)
const revisionProperty = {
  type: "integer",
  minimum: 1,
  description:
    "The draft revision you last read (get_version, or the revision returned by your previous change). If the draft moved on, the call fails with draft_changed and the current revision: read it again, then retry.",
}
const level = z.enum(["primary-step-1", "primary-step-2"])
const levelProperty = { type: "string", enum: ["primary-step-1", "primary-step-2"] }
const title = z.string().trim().min(1).max(200)
const SAMPLE_V = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const SAMPLE_T = "9b2d1f4e-7a53-4c18-8e60-5d1b3a7c2f90"
const SAMPLE_S = "7c9e6679-7425-40de-944b-e07fc1f90ae7"
const SAMPLE_G = "a3bb189e-8bf9-3888-9912-ace4e6543002"
const SAMPLE_Q = "c9bf9e57-1685-4c89-bafb-ff5af830be8a"
const hasChange = (a: Record<string, unknown>, ignore: string[]): boolean => Object.keys(a).some((k) => !ignore.includes(k) && a[k] !== undefined)
const strip = (a: Record<string, unknown>, ...drop: string[]): Record<string, unknown> =>
  Object.fromEntries(Object.entries(a).filter(([k]) => !drop.includes(k)))

export const adminWriteTools: readonly AdminTool[] = [
  defineTool({
    name: "get_version",
    description:
      "One version of a quiz with every id (sections, groups, questions, choices), the answer key, figures, worked solutions and the draft's current revision. Read it before editing a draft: every change needs the revision it returns.",
    contractPath: "/admin/versions/{versionId}",
    schema: z.strictObject({ versionId: id }),
    properties: { versionId: uuidProperty },
    required: ["versionId"],
    sample: { versionId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301" },
    path: (a) => `/api/admin/versions/${a.versionId}`,
  }),
  defineTool({
    name: "create_quiz",
    description:
      "Create a new quiz with an empty draft (revision 1). The slug comes from the title when omitted. Returns testId, versionId, revision. Then add sections with add_section.",
    contractPath: "/admin/tests",
    method: "POST",
    annotations: WRITE,
    schema: z.strictObject({ title, slug: z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u).optional(), level: level.nullable().optional() }),
    properties: {
      title: { type: "string", minLength: 1, maxLength: 200 },
      slug: { type: "string", pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$", maxLength: 80 },
      level: { oneOf: [levelProperty, { type: "null" }] },
    },
    required: ["title"],
    sample: { title: "Practice Test" },
    path: () => "/api/admin/tests",
    body: (a) => a,
  }),
]
```

`mcp-server.ts`: import `adminWriteTools`; `const allTools = [...adminTools, ...adminWriteTools]`; build `toolDefinitions` from `allTools`; in the call handler use `allTools.find(...)` and

```ts
      const call = tool.requestFor(request.params.arguments ?? {})

      return textResult(call.method === "GET" ? await scope.api.get(call.path) : await scope.api.send(call))
```

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/mcp && npx vitest run src/protocol src/api`
Expected: PASS (Phase 1's read-tool cases still pass: `pathFor` is unchanged for them).

- [ ] **Step 5: Commit**

```bash
git add packages/mcp/src
git commit -m "feat(mcp): tool registry describes writes; the server sends them through the API client"
```

---

### Task 24: Lifecycle tools: create, update, revise, delete, archive, import, validate, publish

**Files:**
- Modify: `packages/mcp/src/protocol/admin-write-tools.ts`
- Test: `packages/mcp/src/protocol/admin-write-tools.test.ts` (created here, extended by Tasks 25 and 26)

**Interfaces:**
- Consumes: Task 23 `defineTool`, `WRITE`, `DESTRUCTIVE`, `READ_ONLY`.
- Produces (appended to `adminWriteTools` after `get_version` and `create_quiz`, which Task 23 defines, in this order): `update_draft`, `revise_quiz`, `delete_draft`, `delete_quiz`, `archive_quiz`, `unarchive_quiz`, `import_quiz`, `validate_draft`, `publish_quiz`. Mapping (the `create_quiz` row is Task 23's, tested here with the rest):

| Tool | Method and path produced | Body | Hints |
| --- | --- | --- | --- |
| `create_quiz { title, slug?, level? }` | `POST /api/admin/tests` | all arguments | write |
| `update_draft { versionId, revision, title?, level? }` | `PATCH /api/admin/drafts/{versionId}` | `{ revision, title?, level? }` | write |
| `revise_quiz { testId }` | `POST /api/admin/tests/{testId}/draft` | none | write |
| `delete_draft { testId, revision }` | `DELETE /api/admin/tests/{testId}/draft?revision=` | none | destructive |
| `delete_quiz { testId }` | `DELETE /api/admin/tests/{testId}` | none | destructive |
| `archive_quiz { testId }` | `PUT /api/admin/tests/{testId}/archive` | none | destructive |
| `unarchive_quiz { testId }` | `DELETE /api/admin/tests/{testId}/archive` | none | write |
| `import_quiz { document }` | `POST /api/admin/tests/import` | the document | write |
| `validate_draft { versionId }` | `GET /api/admin/drafts/{versionId}/validation` | none | read-only |
| `publish_quiz { testId, revision }` | `POST /api/admin/tests/{testId}/publish` | `{ revision }` | destructive |

- [ ] **Step 1: Write the failing test** `packages/mcp/src/protocol/admin-write-tools.test.ts`

```ts
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { ZodError } from "zod"
import { adminWriteTools } from "./admin-write-tools.js"

const V = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const T = "9b2d1f4e-7a53-4c18-8e60-5d1b3a7c2f90"
const byName = (name: string) => adminWriteTools.find((tool) => tool.name === name)!
const spec = readFileSync(new URL("../../../../docs/api/openapi.yaml", import.meta.url), "utf8")

/** The operation `method` exists under `contractPath` in the contract. */
function documented(contractPath: string, method: string): boolean {
  const start = spec.indexOf(`\n  ${contractPath}:\n`)

  if (start === -1) {
    return false
  }

  const rest = spec.slice(start + 1)
  const end = rest.slice(1).search(/\n {2}\/\S*:\n|\ncomponents:/u)
  const block = end === -1 ? rest : rest.slice(0, end + 1)

  return block.includes(`\n    ${method.toLowerCase()}:\n`)
}

describe("lifecycle tools", () => {
  it("maps each tool to its endpoint, method and body", () => {
    const cases: Array<[string, Record<string, unknown>, unknown]> = [
      ["create_quiz", { title: "Quiz", level: "primary-step-1" }, { method: "POST", path: "/api/admin/tests", body: { title: "Quiz", level: "primary-step-1" } }],
      ["update_draft", { versionId: V, revision: 3, title: "New" }, { method: "PATCH", path: `/api/admin/drafts/${V}`, body: { revision: 3, title: "New" } }],
      ["revise_quiz", { testId: T }, { method: "POST", path: `/api/admin/tests/${T}/draft` }],
      ["delete_draft", { testId: T, revision: 4 }, { method: "DELETE", path: `/api/admin/tests/${T}/draft?revision=4` }],
      ["delete_quiz", { testId: T }, { method: "DELETE", path: `/api/admin/tests/${T}` }],
      ["archive_quiz", { testId: T }, { method: "PUT", path: `/api/admin/tests/${T}/archive` }],
      ["unarchive_quiz", { testId: T }, { method: "DELETE", path: `/api/admin/tests/${T}/archive` }],
      ["import_quiz", { document: { title: "A", slug: "a", sections: [] } }, { method: "POST", path: "/api/admin/tests/import", body: { title: "A", slug: "a", sections: [] } }],
      ["validate_draft", { versionId: V }, { method: "GET", path: `/api/admin/drafts/${V}/validation` }],
      ["publish_quiz", { testId: T, revision: 5 }, { method: "POST", path: `/api/admin/tests/${T}/publish`, body: { revision: 5 } }],
    ]

    for (const [name, args, call] of cases) {
      expect(byName(name).requestFor(args), name).toEqual(call)
    }
  })

  it("destructive tools are exactly publish, delete and archive; reads are read-only", () => {
    const destructive = adminWriteTools.filter((t) => t.annotations?.destructiveHint === true).map((t) => t.name)

    expect(destructive.sort()).toEqual(["archive_quiz", "delete_draft", "delete_quiz", "publish_quiz"].sort())
    for (const name of ["get_version", "validate_draft"]) {
      expect(byName(name).annotations?.readOnlyHint, name).toBe(true)
    }
    for (const name of ["create_quiz", "update_draft", "revise_quiz", "unarchive_quiz", "import_quiz"]) {
      expect(byName(name).annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    }
  })

  it("documents exactly the arguments the validator accepts, and nothing else", () => {
    for (const tool of adminWriteTools) {
      expect(Object.keys(tool.inputSchema.properties ?? {}).sort(), tool.name).toEqual([...tool.argumentNames].sort())
      expect(tool.inputSchema.additionalProperties, tool.name).toBe(false)
    }
  })

  it("every tool cites a documented operation: the path exists and has that method", () => {
    for (const tool of adminWriteTools) {
      expect(tool.contractPath.startsWith("/admin/"), tool.name).toBe(true)
      expect(documented(tool.contractPath, tool.method), `${tool.name} ${tool.method} ${tool.contractPath}`).toBe(true)
    }
  })

  it.each([
    ["update_draft", { versionId: V, title: "no revision" }],
    ["update_draft", { versionId: V, revision: 1 }],
    ["update_draft", { versionId: "../me", revision: 1, title: "x" }],
    ["update_draft", { versionId: V, revision: 0, title: "x" }],
    ["update_draft", { versionId: V, revision: 1, title: "x", path: "/api/me" }],
    ["delete_draft", { testId: T }],
    ["delete_draft", { testId: `${T}/draft`, revision: 1 }],
    ["delete_quiz", { testId: `${T}?x=1` }],
    ["publish_quiz", { testId: T }],
    ["publish_quiz", { testId: T, revision: 1.5 }],
    ["create_quiz", { title: "" }],
    ["create_quiz", { title: "x", slug: "Bad Slug" }],
    ["import_quiz", { document: "text" }],
    ["import_quiz", {}],
    ["validate_draft", { versionId: `${V}%2f..` }],
  ])("refuses %s %j before building a request", (name, args) => {
    expect(() => byName(name).requestFor(args)).toThrow(ZodError)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/mcp && npx vitest run src/protocol/admin-write-tools.test.ts`
Expected: FAIL (`requestFor` of undefined: the tools are not defined).

- [ ] **Step 3: Implement.** In `admin-write-tools.ts` import `DESTRUCTIVE` next to the `WRITE` Task 23 imported, and append these nine tools after `create_quiz` (the shared pieces `revision`, `revisionProperty`, `level`, `levelProperty`, `title`, `SAMPLE_V`, `SAMPLE_T`, `strip` and `hasChange` are Task 23's):

```ts
  defineTool({
    name: "update_draft",
    description: "Change a draft's title or level. Returns the new revision.",
    contractPath: "/admin/drafts/{versionId}",
    method: "PATCH",
    annotations: WRITE,
    schema: z.strictObject({ versionId: id, revision, title: title.optional(), level: level.nullable().optional() }).refine((a) => a.title !== undefined || a.level !== undefined, { message: "title or level is required" }),
    properties: { versionId: uuidProperty, revision: revisionProperty, title: { type: "string", minLength: 1, maxLength: 200 }, level: { oneOf: [levelProperty, { type: "null" }] } },
    required: ["versionId", "revision"],
    sample: { versionId: SAMPLE_V, revision: 1, title: "New title" },
    path: (a) => `/api/admin/drafts/${a.versionId}`,
    body: (a) => strip(a, "versionId"),
  }),
  defineTool({
    name: "revise_quiz",
    description:
      "Start a new draft of a published quiz by cloning its current version (worked solutions, figures and question keys included). One draft per quiz. Returns the new versionId; learners keep seeing the published version until you publish.",
    contractPath: "/admin/tests/{testId}/draft",
    method: "POST",
    annotations: WRITE,
    schema: z.strictObject({ testId: id }),
    properties: { testId: uuidProperty },
    required: ["testId"],
    sample: { testId: SAMPLE_T },
    path: (a) => `/api/admin/tests/${a.testId}/draft`,
  }),
  defineTool({
    name: "delete_draft",
    description:
      "DESTRUCTIVE. Delete the draft of a quiz that also has a published version. All unpublished changes are lost. Ask the person first.",
    contractPath: "/admin/tests/{testId}/draft",
    method: "DELETE",
    annotations: DESTRUCTIVE,
    schema: z.strictObject({ testId: id, revision }),
    properties: { testId: uuidProperty, revision: revisionProperty },
    required: ["testId", "revision"],
    sample: { testId: SAMPLE_T, revision: 1 },
    path: (a) => `/api/admin/tests/${a.testId}/draft?revision=${a.revision}`,
  }),
  defineTool({
    name: "delete_quiz",
    description:
      "DESTRUCTIVE and permanent. Delete a quiz that was never published, with its draft. A published quiz cannot be deleted: archive it instead. Ask the person first.",
    contractPath: "/admin/tests/{testId}",
    method: "DELETE",
    annotations: DESTRUCTIVE,
    schema: z.strictObject({ testId: id }),
    properties: { testId: uuidProperty },
    required: ["testId"],
    sample: { testId: SAMPLE_T },
    path: (a) => `/api/admin/tests/${a.testId}`,
  }),
  defineTool({
    name: "archive_quiz",
    description:
      "Hide a quiz from learners' library and stop new attempts. Past results stay and attempts in progress can finish. Reversible with unarchive_quiz. Ask the person first.",
    contractPath: "/admin/tests/{testId}/archive",
    method: "PUT",
    annotations: DESTRUCTIVE,
    schema: z.strictObject({ testId: id }),
    properties: { testId: uuidProperty },
    required: ["testId"],
    sample: { testId: SAMPLE_T },
    path: (a) => `/api/admin/tests/${a.testId}/archive`,
  }),
  defineTool({
    name: "unarchive_quiz",
    description: "Put an archived quiz back in the learners' library.",
    contractPath: "/admin/tests/{testId}/archive",
    method: "DELETE",
    annotations: WRITE,
    schema: z.strictObject({ testId: id }),
    properties: { testId: uuidProperty },
    required: ["testId"],
    sample: { testId: SAMPLE_T },
    path: (a) => `/api/admin/tests/${a.testId}/archive`,
  }),
  defineTool({
    name: "import_quiz",
    description:
      "Create a draft from a whole quiz document in the interchange format (the shape export_quiz returns). The document may carry a `figure` on geometry questions. A quiz that already has a draft answers draft_exists: edit or delete that draft first. Returns testId, versionId, revision 1.",
    contractPath: "/admin/tests/import",
    method: "POST",
    annotations: WRITE,
    schema: z.strictObject({ document: z.record(z.string(), z.unknown()) }),
    properties: { document: { type: "object", description: "title, slug, level?, durationSeconds, sections[] as in export_quiz." } },
    required: ["document"],
    sample: { document: { title: "A", slug: "a", durationSeconds: 60, sections: [] } },
    path: () => "/api/admin/tests/import",
    body: (a) => a.document,
  }),
  defineTool({
    name: "validate_draft",
    description:
      "Dry run of the publication checks on a draft: returns valid and the violations (rule, detail, questionId, sectionId, groupId). Fix every violation, then publish_quiz.",
    contractPath: "/admin/drafts/{versionId}/validation",
    schema: z.strictObject({ versionId: id }),
    properties: { versionId: uuidProperty },
    required: ["versionId"],
    sample: { versionId: SAMPLE_V },
    path: (a) => `/api/admin/drafts/${a.versionId}/validation`,
  }),
  defineTool({
    name: "publish_quiz",
    description:
      "DESTRUCTIVE: a published version can never change again. Publish the draft you read at this revision; refused with violations while validate_draft would report any. Ask the person first.",
    contractPath: "/admin/tests/{testId}/publish",
    method: "POST",
    annotations: DESTRUCTIVE,
    schema: z.strictObject({ testId: id, revision }),
    properties: { testId: uuidProperty, revision: revisionProperty },
    required: ["testId", "revision"],
    sample: { testId: SAMPLE_T, revision: 1 },
    path: (a) => `/api/admin/tests/${a.testId}/publish`,
    body: (a) => ({ revision: a.revision }),
  }),
```

(`validate_draft` has no `annotations` or `method`: the defaults give a read-only GET.)

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/mcp && npx vitest run src/protocol`
Expected: PASS. The contract test needs Task 20's OpenAPI (earlier file) to be in place; if `documented(...)` fails for a tool, the YAML path key or method is missing: fix the YAML, not the test.

- [ ] **Step 5: Commit**

```bash
git add packages/mcp/src/protocol
git commit -m "feat(mcp): create, update, revise, delete, archive, import, validate and publish tools"
```

---

### Task 25: Content tools: sections, question groups, questions (with `figure`), reorder

**Files:**
- Modify: `packages/mcp/src/protocol/admin-write-tools.ts`
- Test: `packages/mcp/src/protocol/admin-write-tools.test.ts` (append)

**Interfaces:**
- Consumes: Task 24 shared pieces.
- Produces (appended): `add_section`, `update_section`, `remove_section`, `add_question_group`, `update_question_group`, `remove_question_group`, `add_question`, `update_question`, `remove_question`, `reorder_draft`; exported `figureArgument` (a Zod schema equal to `@pp/common`'s `figureSchema`, pinned by a parity test). Mapping (path ids are not repeated in the body):

| Tool | Method and path | Body | Hints |
| --- | --- | --- | --- |
| `add_section { versionId, revision, title, type, durationSeconds, navigation, allowAnswerChange, playback?, instructions? }` | `POST /api/admin/drafts/{versionId}/sections` | everything but `versionId` | write |
| `update_section { versionId, sectionId, revision, ...any field }` | `PATCH .../sections/{sectionId}` | everything but the ids | write |
| `remove_section { versionId, sectionId, revision }` | `DELETE .../sections/{sectionId}?revision=` | none | destructive |
| `add_question_group { versionId, revision, sectionId, stimulus? }` | `POST .../groups` | `{ revision, sectionId, stimulus? }` | write |
| `update_question_group { versionId, groupId, revision, stimulus }` (`null` removes it) | `PATCH .../groups/{groupId}` | `{ revision, stimulus }` | write |
| `remove_question_group { versionId, groupId, revision }` | `DELETE .../groups/{groupId}?revision=` | none | destructive |
| `add_question { versionId, revision, groupId, prompt, type, points, choices, promptBlocks?, tags?, figure?, questionKey? }` | `POST .../questions` | everything but `versionId` | write |
| `update_question { versionId, questionId, revision, ...any field }` (`figure: null` removes the figure; `choices` replaces the whole list) | `PATCH .../questions/{questionId}` | everything but the ids | write |
| `remove_question { versionId, questionId, revision }` | `DELETE .../questions/{questionId}?revision=` | none | destructive |
| `reorder_draft { versionId, revision, sections?, groups?, questions? }` | `PUT .../order` | everything but `versionId` | write |

- [ ] **Step 1: Write the failing tests.** Append to `admin-write-tools.test.ts` (add imports `figureSchema` from `@pp/common` and `figureArgument` from `./admin-write-tools.js`):

```ts
const S = "7c9e6679-7425-40de-944b-e07fc1f90ae7"
const G = "a3bb189e-8bf9-3888-9912-ace4e6543002"
const Q = "c9bf9e57-1685-4c89-bafb-ff5af830be8a"
const choices = [{ label: "40 cm²", isCorrect: true }, { label: "13 cm²", isCorrect: false }]

describe("content tools", () => {
  it("maps each tool, keeping the path ids out of the body", () => {
    const cases: Array<[string, Record<string, unknown>, unknown]> = [
      ["add_section", { versionId: V, revision: 1, title: "Geo", type: "geometry", durationSeconds: 600, navigation: "free", allowAnswerChange: true }, { method: "POST", path: `/api/admin/drafts/${V}/sections`, body: { revision: 1, title: "Geo", type: "geometry", durationSeconds: 600, navigation: "free", allowAnswerChange: true } }],
      ["update_section", { versionId: V, sectionId: S, revision: 2, playback: null }, { method: "PATCH", path: `/api/admin/drafts/${V}/sections/${S}`, body: { revision: 2, playback: null } }],
      ["remove_section", { versionId: V, sectionId: S, revision: 2 }, { method: "DELETE", path: `/api/admin/drafts/${V}/sections/${S}?revision=2` }],
      ["add_question_group", { versionId: V, revision: 3, sectionId: S, stimulus: { type: "passage", bodyText: "Text" } }, { method: "POST", path: `/api/admin/drafts/${V}/groups`, body: { revision: 3, sectionId: S, stimulus: { type: "passage", bodyText: "Text" } } }],
      ["update_question_group", { versionId: V, groupId: G, revision: 3, stimulus: null }, { method: "PATCH", path: `/api/admin/drafts/${V}/groups/${G}`, body: { revision: 3, stimulus: null } }],
      ["remove_question_group", { versionId: V, groupId: G, revision: 3 }, { method: "DELETE", path: `/api/admin/drafts/${V}/groups/${G}?revision=3` }],
      ["add_question", { versionId: V, revision: 4, groupId: G, prompt: "What is the area of this rectangle?", type: "single_choice", points: 1, choices, figure: { kind: "rect", w: 8, h: 5 } }, { method: "POST", path: `/api/admin/drafts/${V}/questions`, body: { revision: 4, groupId: G, prompt: "What is the area of this rectangle?", type: "single_choice", points: 1, choices, figure: { kind: "rect", w: 8, h: 5 } } }],
      ["update_question", { versionId: V, questionId: Q, revision: 5, figure: null, points: 2 }, { method: "PATCH", path: `/api/admin/drafts/${V}/questions/${Q}`, body: { revision: 5, figure: null, points: 2 } }],
      ["remove_question", { versionId: V, questionId: Q, revision: 5 }, { method: "DELETE", path: `/api/admin/drafts/${V}/questions/${Q}?revision=5` }],
      ["reorder_draft", { versionId: V, revision: 6, questions: { [G]: [Q] } }, { method: "PUT", path: `/api/admin/drafts/${V}/order`, body: { revision: 6, questions: { [G]: [Q] } } }],
    ]

    for (const [name, args, call] of cases) {
      expect(byName(name).requestFor(args), name).toEqual(call)
    }
  })

  it("remove tools are destructive; the others write without being destructive", () => {
    for (const name of ["remove_section", "remove_question_group", "remove_question"]) {
      expect(byName(name).annotations, name).toMatchObject({ readOnlyHint: false, destructiveHint: true })
    }
    for (const name of ["add_section", "update_section", "add_question_group", "update_question_group", "add_question", "update_question", "reorder_draft"]) {
      expect(byName(name).annotations, name).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    }
  })

  it("the figure argument accepts and refuses exactly what the shared schema does", () => {
    const samples: unknown[] = [
      { kind: "rect", w: 8, h: 5 }, { kind: "rect", w: 0, h: 5 }, { kind: "rect", w: "8", h: 5 }, { kind: "rect", w: 8, h: 5, unit: "cm" },
      { kind: "triangle", a: 50, b: 60 }, { kind: "triangle", a: 90, b: 90 }, { kind: "triangle", a: 179.9, b: 0.05 },
      { kind: "circle", r: 6 }, { kind: "circle", r: -1 }, { kind: "angle", deg: 40 }, { kind: "angle", deg: "?" },
      { kind: "angle", deg: 180 }, { kind: "angle", deg: 0 }, { kind: "hexagon", r: 1 }, null, "rect", 7,
    ]

    for (const sample of samples) {
      expect(figureArgument.safeParse(sample).success, JSON.stringify(sample)).toBe(figureSchema.safeParse(sample).success)
    }
  })

  it("a figure goes through add_question and update_question; a bad one is refused before any request", () => {
    expect(() => byName("add_question").requestFor({ versionId: V, revision: 1, groupId: G, prompt: "p", type: "single_choice", points: 1, choices, figure: { kind: "rect", w: 0, h: 1 } })).toThrow(ZodError)
    expect(() => byName("update_question").requestFor({ versionId: V, questionId: Q, revision: 1, figure: { kind: "triangle", a: 100, b: 100 } })).toThrow(ZodError)
    expect(byName("update_question").requestFor({ versionId: V, questionId: Q, revision: 1, figure: { kind: "circle", r: 6 } })).toMatchObject({ body: { figure: { kind: "circle", r: 6 } } })
  })

  it.each([
    ["add_section", { versionId: V, revision: 1, title: "x", type: "art", durationSeconds: 60, navigation: "free", allowAnswerChange: true }],
    ["add_section", { versionId: V, revision: 1, title: "x", type: "math", durationSeconds: 0, navigation: "free", allowAnswerChange: true }],
    ["update_section", { versionId: V, sectionId: S, revision: 1 }],
    ["remove_section", { versionId: V, sectionId: "../x", revision: 1 }],
    ["add_question_group", { versionId: V, revision: 1, sectionId: S, stimulus: { type: "audio" } }],
    ["update_question_group", { versionId: V, groupId: G, revision: 1 }],
    ["add_question", { versionId: V, revision: 1, groupId: G, prompt: "p", type: "single_choice", points: 1, choices: [choices[0]] }],
    ["add_question", { versionId: V, revision: 1, groupId: G, prompt: "p", type: "single_choice", points: 1, choices: [choices[0], choices[0]] }],
    ["add_question", { versionId: V, groupId: G, prompt: "p", type: "single_choice", points: 1, choices }],
    ["update_question", { versionId: V, questionId: Q, revision: 1 }],
    ["update_question", { versionId: V, questionId: Q, revision: 1, questionKey: "q9" }],
    ["remove_question", { versionId: V, questionId: `${Q}/..`, revision: 1 }],
    ["reorder_draft", { versionId: V, revision: 1 }],
    ["reorder_draft", { versionId: V, revision: 1, questions: { nope: [Q] } }],
  ])("refuses %s %j", (name, args) => {
    expect(() => byName(name).requestFor(args)).toThrow(ZodError)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/mcp && npx vitest run src/protocol/admin-write-tools.test.ts`
Expected: FAIL (`figureArgument` is not exported; the tools are undefined).

- [ ] **Step 3: Implement.** Add to `admin-write-tools.ts` (before the array) the shared schemas, with JSON-Schema properties for Claude:

```ts
const size = z.number().gt(0).max(100_000)

/** Same rules as `figureSchema` in @pp/common (a test pins the parity); the gateway never imports it at run time. */
export const figureArgument = z
  .discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("rect"), w: size, h: size }),
    z.strictObject({ kind: z.literal("triangle"), a: size, b: size }),
    z.strictObject({ kind: z.literal("circle"), r: size }),
    z.strictObject({ kind: z.literal("angle"), deg: z.union([z.literal("?"), z.number().gt(0).lt(180)]) }),
  ])
  .refine((f) => f.kind !== "triangle" || f.a + f.b < 180, { message: "the two angles of a triangle must add up to less than 180" })

const figureProperty = {
  description:
    "A geometry figure drawn from numbers (all lengths in cm): {kind:'rect',w,h}, {kind:'triangle',a,b} (two known angles, a+b<180), {kind:'circle',r} or {kind:'angle',deg} (deg may be '?'). For a prompt about the area or perimeter of a rectangle, the third angle of a triangle, or the diameter of a circle, the marked answer must equal the computed value (e.g. 8 by 5 area: '40 cm²'), or the call is refused with figure_mismatch. Other diagrams: upload an image and use a stimulus.",
  oneOf: [
    { type: "object", required: ["kind", "w", "h"], additionalProperties: false, properties: { kind: { const: "rect" }, w: { type: "number", exclusiveMinimum: 0 }, h: { type: "number", exclusiveMinimum: 0 } } },
    { type: "object", required: ["kind", "a", "b"], additionalProperties: false, properties: { kind: { const: "triangle" }, a: { type: "number", exclusiveMinimum: 0 }, b: { type: "number", exclusiveMinimum: 0 } } },
    { type: "object", required: ["kind", "r"], additionalProperties: false, properties: { kind: { const: "circle" }, r: { type: "number", exclusiveMinimum: 0 } } },
    { type: "object", required: ["kind", "deg"], additionalProperties: false, properties: { kind: { const: "angle" }, deg: { oneOf: [{ type: "number", exclusiveMinimum: 0, exclusiveMaximum: 180 }, { const: "?" }] } } },
  ],
}

const blocks = z.array(
  z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("text"), value: z.string() }),
    z.strictObject({ kind: z.literal("math"), tex: z.string().min(1).max(4096), display: z.boolean() }),
  ]),
)
const blocksProperty = {
  type: "array",
  description: "Text and formula blocks: {kind:'text',value} and {kind:'math',tex,display}. Send prompt as the plain-text version too.",
  items: { type: "object" },
}

const playback = z.strictObject({ maxPlays: z.number().int().min(1).nullable(), allowPause: z.boolean(), allowSeek: z.boolean() })
const playbackProperty = {
  oneOf: [
    { type: "object", required: ["maxPlays", "allowPause", "allowSeek"], additionalProperties: false, properties: { maxPlays: { type: ["integer", "null"], minimum: 1, description: "null means unlimited." }, allowPause: { type: "boolean" }, allowSeek: { type: "boolean" } } },
    { type: "null" },
  ],
  description: "Rules for timed media in the section; null for none. A stimulus may only be stricter than the section.",
}

const sectionType = z.enum(["listening", "reading", "vocabulary", "grammar", "math", "geometry"])
const sectionProperties = {
  title: { type: "string", minLength: 1, maxLength: 200 },
  type: { type: "string", enum: ["listening", "reading", "vocabulary", "grammar", "math", "geometry"] },
  durationSeconds: { type: "integer", minimum: 1, maximum: 86400, description: "The quiz duration is the sum of its sections, kept by the server." },
  navigation: { type: "string", enum: ["free", "forward_only"] },
  allowAnswerChange: { type: "boolean" },
  playback: playbackProperty,
  instructions: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 500 }, description: "Shown before the section, in order." },
}
const sectionFields = {
  title,
  type: sectionType,
  durationSeconds: z.number().int().min(1).max(86_400),
  navigation: z.enum(["free", "forward_only"]),
  allowAnswerChange: z.boolean(),
  playback: playback.nullable(),
  instructions: z.array(z.string().trim().min(1).max(500)).max(20),
}

const stimulus = z.strictObject({
  type: z.enum(["audio", "passage", "image", "mixed"]),
  title: z.string().min(1).optional(),
  bodyText: z.string().min(1).optional(),
  mediaFilename: z.string().min(1).optional(),
  imageSvg: z.string().min(1).max(20_000).optional(),
  maxPlays: z.number().int().min(1).optional(),
  allowPause: z.boolean().optional(),
  allowSeek: z.boolean().optional(),
})
const stimulusProperty = {
  type: "object",
  description:
    "Material shown with the questions. passage: bodyText. audio: mediaFilename (the filename from list_media or get_media_upload). image: mediaFilename or imageSvg. mixed: bodyText and mediaFilename.",
  required: ["type"],
  properties: {
    type: { type: "string", enum: ["audio", "passage", "image", "mixed"] },
    title: { type: "string" }, bodyText: { type: "string" }, mediaFilename: { type: "string" }, imageSvg: { type: "string" },
    maxPlays: { type: "integer", minimum: 1 }, allowPause: { type: "boolean" }, allowSeek: { type: "boolean" },
  },
}

const choice = z.strictObject({
  id: id.optional(),
  label: z.string().min(1),
  labelBlocks: blocks.optional(),
  isCorrect: z.boolean(),
  imageSvg: z.string().min(1).max(20_000).optional(),
})
const choicesProperty = {
  type: "array",
  minItems: 2,
  maxItems: 20,
  description:
    "At least 2. single_choice needs exactly one isCorrect, multi_choice at least one. When updating a question this is the WHOLE new list: keep a choice by sending its id, add one by leaving id out, delete one by leaving it out of the list.",
  items: { type: "object", required: ["label", "isCorrect"], properties: { id: uuidProperty, label: { type: "string" }, labelBlocks: blocksProperty, isCorrect: { type: "boolean" }, imageSvg: { type: "string" } } },
}
const questionType = z.enum(["single_choice", "multi_choice"])
const tags = z.array(z.string().trim().min(1).max(60)).max(20)
const idMap = z.record(id, z.array(id).max(500))
```

Then the ten tools (use the `WRITE`/`DESTRUCTIVE` annotations, sample ids as in Task 24):

```ts
  defineTool({
    name: "add_section",
    description:
      "Add a section at the end of a draft. geometry sections hold questions with figures. Returns the section id and the new revision. Then add_question_group.",
    contractPath: "/admin/drafts/{versionId}/sections",
    method: "POST",
    annotations: WRITE,
    schema: z.strictObject({ versionId: id, revision, ...sectionFields, playback: sectionFields.playback.optional(), instructions: sectionFields.instructions.optional() }),
    properties: { versionId: uuidProperty, revision: revisionProperty, ...sectionProperties },
    required: ["versionId", "revision", "title", "type", "durationSeconds", "navigation", "allowAnswerChange"],
    sample: { versionId: SAMPLE_V, revision: 1, title: "Geometry", type: "geometry", durationSeconds: 600, navigation: "free", allowAnswerChange: true },
    path: (a) => `/api/admin/drafts/${a.versionId}/sections`,
    body: (a) => strip(a, "versionId"),
  }),
  defineTool({
    name: "update_section",
    description: "Change any field of a section; send only what changes. Playback may not become looser than a stimulus already in the section.",
    contractPath: "/admin/drafts/{versionId}/sections/{sectionId}",
    method: "PATCH",
    annotations: WRITE,
    schema: z
      .strictObject({
        versionId: id, sectionId: id, revision,
        title: title.optional(), type: sectionType.optional(),
        durationSeconds: sectionFields.durationSeconds.optional(), navigation: sectionFields.navigation.optional(),
        allowAnswerChange: z.boolean().optional(), playback: playback.nullable().optional(),
        instructions: sectionFields.instructions.optional(),
      })
      .refine((a) => hasChange(a, ["versionId", "sectionId", "revision"]), { message: "at least one field to change is required" }),
    properties: { versionId: uuidProperty, sectionId: uuidProperty, revision: revisionProperty, ...sectionProperties },
    required: ["versionId", "sectionId", "revision"],
    sample: { versionId: SAMPLE_V, sectionId: SAMPLE_S, revision: 2, title: "Renamed" },
    path: (a) => `/api/admin/drafts/${a.versionId}/sections/${a.sectionId}`,
    body: (a) => strip(a, "versionId", "sectionId"),
  }),
  defineTool({
    name: "remove_section",
    description: "DESTRUCTIVE. Remove a section and every group and question in it from the draft. Published versions are not affected. Ask the person first.",
    contractPath: "/admin/drafts/{versionId}/sections/{sectionId}",
    method: "DELETE",
    annotations: DESTRUCTIVE,
    schema: z.strictObject({ versionId: id, sectionId: id, revision }),
    properties: { versionId: uuidProperty, sectionId: uuidProperty, revision: revisionProperty },
    required: ["versionId", "sectionId", "revision"],
    sample: { versionId: SAMPLE_V, sectionId: SAMPLE_S, revision: 2 },
    path: (a) => `/api/admin/drafts/${a.versionId}/sections/${a.sectionId}?revision=${a.revision}`,
  }),
  defineTool({
    name: "add_question_group",
    description: "Add a question group at the end of a section, optionally with the material (stimulus) its questions share. Returns the group id; then add_question.",
    contractPath: "/admin/drafts/{versionId}/groups",
    method: "POST",
    annotations: WRITE,
    schema: z.strictObject({ versionId: id, revision, sectionId: id, stimulus: stimulus.optional() }),
    properties: { versionId: uuidProperty, revision: revisionProperty, sectionId: uuidProperty, stimulus: stimulusProperty },
    required: ["versionId", "revision", "sectionId"],
    sample: { versionId: SAMPLE_V, revision: 2, sectionId: SAMPLE_S },
    path: (a) => `/api/admin/drafts/${a.versionId}/groups`,
    body: (a) => strip(a, "versionId"),
  }),
  defineTool({
    name: "update_question_group",
    description: "Replace a group's stimulus with the one given, or remove it with stimulus null.",
    contractPath: "/admin/drafts/{versionId}/groups/{groupId}",
    method: "PATCH",
    annotations: WRITE,
    schema: z.strictObject({ versionId: id, groupId: id, revision, stimulus: stimulus.nullable() }),
    properties: { versionId: uuidProperty, groupId: uuidProperty, revision: revisionProperty, stimulus: { oneOf: [stimulusProperty, { type: "null" }] } },
    required: ["versionId", "groupId", "revision", "stimulus"],
    sample: { versionId: SAMPLE_V, groupId: SAMPLE_G, revision: 3, stimulus: null },
    path: (a) => `/api/admin/drafts/${a.versionId}/groups/${a.groupId}`,
    body: (a) => ({ revision: a.revision, stimulus: a.stimulus }),
  }),
  defineTool({
    name: "remove_question_group",
    description: "DESTRUCTIVE. Remove a group and all its questions from the draft. Ask the person first.",
    contractPath: "/admin/drafts/{versionId}/groups/{groupId}",
    method: "DELETE",
    annotations: DESTRUCTIVE,
    schema: z.strictObject({ versionId: id, groupId: id, revision }),
    properties: { versionId: uuidProperty, groupId: uuidProperty, revision: revisionProperty },
    required: ["versionId", "groupId", "revision"],
    sample: { versionId: SAMPLE_V, groupId: SAMPLE_G, revision: 3 },
    path: (a) => `/api/admin/drafts/${a.versionId}/groups/${a.groupId}?revision=${a.revision}`,
  }),
  defineTool({
    name: "add_question",
    description:
      "Add a question at the end of a group. questionKey is generated when omitted and never changes. For a geometry question give a `figure`; the marked answer must then match it for the recognised prompts. Returns the question id and the new revision.",
    contractPath: "/admin/drafts/{versionId}/questions",
    method: "POST",
    annotations: WRITE,
    schema: z
      .strictObject({
        versionId: id, revision, groupId: id,
        prompt: z.string().min(1).max(20_000), promptBlocks: blocks.optional(), type: questionType,
        points: z.number().int().min(1).max(1000), tags: tags.optional(),
        choices: z.array(choice.omit({ id: true })).min(2).max(20),
        figure: figureArgument.optional(), questionKey: z.string().min(1).max(64).optional(),
      })
      .refine((q) => (q.type === "single_choice" ? q.choices.filter((c) => c.isCorrect).length === 1 : q.choices.some((c) => c.isCorrect)), { message: "mark exactly one correct choice for single_choice, at least one for multi_choice", path: ["choices"] }),
    properties: {
      versionId: uuidProperty, revision: revisionProperty, groupId: uuidProperty,
      prompt: { type: "string", minLength: 1 }, promptBlocks: blocksProperty,
      type: { type: "string", enum: ["single_choice", "multi_choice"] }, points: { type: "integer", minimum: 1 },
      tags: { type: "array", items: { type: "string" } }, choices: choicesProperty, figure: figureProperty,
      questionKey: { type: "string", maxLength: 64 },
    },
    required: ["versionId", "revision", "groupId", "prompt", "type", "points", "choices"],
    sample: { versionId: SAMPLE_V, revision: 3, groupId: SAMPLE_G, prompt: "Pick one", type: "single_choice", points: 1, choices: [{ label: "a", isCorrect: true }, { label: "b", isCorrect: false }] },
    path: (a) => `/api/admin/drafts/${a.versionId}/questions`,
    body: (a) => strip(a, "versionId"),
  }),
  defineTool({
    name: "update_question",
    description:
      "Change a question: send only what changes. choices, when sent, is the whole new list. figure null removes the figure. A question with a verified worked solution (locked: true in get_version) cannot be edited: move it with reorder_draft, or remove it and add a new one.",
    contractPath: "/admin/drafts/{versionId}/questions/{questionId}",
    method: "PATCH",
    annotations: WRITE,
    schema: z
      .strictObject({
        versionId: id, questionId: id, revision,
        prompt: z.string().min(1).max(20_000).optional(), promptBlocks: blocks.nullable().optional(),
        type: questionType.optional(), points: z.number().int().min(1).max(1000).optional(), tags: tags.optional(),
        figure: figureArgument.nullable().optional(), choices: z.array(choice).min(2).max(20).optional(),
      })
      .refine((a) => hasChange(a, ["versionId", "questionId", "revision"]), { message: "at least one field to change is required" }),
    properties: {
      versionId: uuidProperty, questionId: uuidProperty, revision: revisionProperty,
      prompt: { type: "string", minLength: 1 }, promptBlocks: { ...blocksProperty, description: "[] or null clears the formula blocks." },
      type: { type: "string", enum: ["single_choice", "multi_choice"] }, points: { type: "integer", minimum: 1 },
      tags: { type: "array", items: { type: "string" } }, choices: choicesProperty, figure: figureProperty,
    },
    required: ["versionId", "questionId", "revision"],
    sample: { versionId: SAMPLE_V, questionId: SAMPLE_Q, revision: 4, points: 2 },
    path: (a) => `/api/admin/drafts/${a.versionId}/questions/${a.questionId}`,
    body: (a) => strip(a, "versionId", "questionId"),
  }),
  defineTool({
    name: "remove_question",
    description: "DESTRUCTIVE. Remove a question from the draft (a question with a verified solution may be removed). Ask the person first.",
    contractPath: "/admin/drafts/{versionId}/questions/{questionId}",
    method: "DELETE",
    annotations: DESTRUCTIVE,
    schema: z.strictObject({ versionId: id, questionId: id, revision }),
    properties: { versionId: uuidProperty, questionId: uuidProperty, revision: revisionProperty },
    required: ["versionId", "questionId", "revision"],
    sample: { versionId: SAMPLE_V, questionId: SAMPLE_Q, revision: 4 },
    path: (a) => `/api/admin/drafts/${a.versionId}/questions/${a.questionId}?revision=${a.revision}`,
  }),
  defineTool({
    name: "reorder_draft",
    description:
      "Reorder a draft. sections: all section ids in the new order. groups: {sectionId: [all its group ids in order]}. questions: {groupId: [the group's whole new question list]}; a question listed under another group moves there, and no question may be left out of a group you list. Nothing changes unless the whole request is valid.",
    contractPath: "/admin/drafts/{versionId}/order",
    method: "PUT",
    annotations: WRITE,
    schema: z
      .strictObject({ versionId: id, revision, sections: z.array(id).max(100).optional(), groups: idMap.optional(), questions: idMap.optional() })
      .refine((a) => a.sections !== undefined || a.groups !== undefined || a.questions !== undefined, { message: "nothing to reorder" }),
    properties: {
      versionId: uuidProperty, revision: revisionProperty,
      sections: { type: "array", items: uuidProperty },
      groups: { type: "object", additionalProperties: { type: "array", items: uuidProperty } },
      questions: { type: "object", additionalProperties: { type: "array", items: uuidProperty } },
    },
    required: ["versionId", "revision"],
    sample: { versionId: SAMPLE_V, revision: 5, sections: [SAMPLE_S] },
    path: (a) => `/api/admin/drafts/${a.versionId}/order`,
    body: (a) => strip(a, "versionId"),
  }),
```

(The order of the array is the order the tools are listed to Claude: Task 24's ten, then these ten, then Task 26's three.)

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/mcp && npx vitest run src/protocol`
Expected: PASS. If the parity test fails for one sample, the local `figureArgument` and `figureSchema` disagree: fix the local one (the shared schema is the reference).

- [ ] **Step 5: Commit**

```bash
git add packages/mcp/src/protocol
git commit -m "feat(mcp): section, group and question tools with a figure argument, and reorder"
```

---

### Task 26: Media tools, the final tool list, README

**Files:**
- Modify: `packages/mcp/src/protocol/admin-write-tools.ts`, `packages/mcp/src/protocol/admin-write-tools.test.ts`, `README.md`
- Test: `packages/mcp/src/protocol/admin-write-tools.test.ts` (append)

**Interfaces:**
- Produces (appended): `list_media { kind?, search?, limit?, cursor? }` (`GET /api/admin/media`, read-only, limit 1 to 100 like every list), `create_media_upload { kind, mimeType }` (`POST /api/admin/media/upload-tickets`, write, not destructive), `get_media_upload { ticketId }` (`GET /api/admin/media/upload-tickets/{ticketId}`, read-only). Final order and count: 9 read tools (Phase 1), then `get_version`, 10 lifecycle, 10 content, 3 media = 24 write-module tools.

- [ ] **Step 1: Write the failing tests.** Append to `admin-write-tools.test.ts`:

```ts
describe("media tools and the whole list", () => {
  it("maps the media tools", () => {
    const ticket = "5a1e4c3b-2d7f-4b8a-9c6e-1f0a2b3c4d5e"

    expect(byName("list_media").requestFor({ kind: "audio", search: "farm", limit: 10, cursor: "c" })).toEqual({ method: "GET", path: "/api/admin/media?kind=audio&search=farm&limit=10&cursor=c" })
    expect(byName("create_media_upload").requestFor({ kind: "audio", mimeType: "audio/mpeg" })).toEqual({ method: "POST", path: "/api/admin/media/upload-tickets", body: { kind: "audio", mimeType: "audio/mpeg" } })
    expect(byName("get_media_upload").requestFor({ ticketId: ticket })).toEqual({ method: "GET", path: `/api/admin/media/upload-tickets/${ticket}` })
  })

  it("refuses a MIME type that does not match the kind, a bad limit and a bad ticket id", () => {
    expect(() => byName("create_media_upload").requestFor({ kind: "audio", mimeType: "image/png" })).toThrow(ZodError)
    expect(() => byName("create_media_upload").requestFor({ kind: "image", mimeType: "image/gif" })).toThrow(ZodError)
    expect(() => byName("list_media").requestFor({ limit: 101 })).toThrow(ZodError)
    expect(() => byName("list_media").requestFor({ limit: 0 })).toThrow(ZodError)
    expect(() => byName("get_media_upload").requestFor({ ticketId: "../x" })).toThrow(ZodError)
  })

  it("the ticket tool tells Claude both ways to send the file and that the token is shown once", () => {
    const text = byName("create_media_upload").description

    expect(text).toContain("curl")
    expect(text).toContain("browserUrl")
    expect(text).toContain("once")
    expect(byName("create_media_upload").annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    for (const name of ["list_media", "get_media_upload"]) {
      expect(byName(name).annotations?.readOnlyHint, name).toBe(true)
    }
  })

  it("lists every write tool once, with a unique name that does not collide with a read tool", async () => {
    const { adminTools } = await import("./admin-tools.js")
    const names = [...adminTools, ...adminWriteTools].map((t) => t.name)

    expect(new Set(names).size).toBe(names.length)
    expect(adminWriteTools.map((t) => t.name)).toEqual([
      "get_version", "create_quiz", "update_draft", "revise_quiz", "delete_draft", "delete_quiz", "archive_quiz", "unarchive_quiz", "import_quiz", "validate_draft", "publish_quiz",
      "add_section", "update_section", "remove_section", "add_question_group", "update_question_group", "remove_question_group", "add_question", "update_question", "remove_question", "reorder_draft",
      "list_media", "create_media_upload", "get_media_upload",
    ])
  })

  it("every tool's sample arguments are valid, so the server tests can use them", () => {
    for (const tool of adminWriteTools) {
      expect(() => tool.requestFor(tool.sampleArguments), tool.name).not.toThrow()
    }
  })

  it("the list limit is the API's", async () => {
    const { ADMIN_LIST_LIMIT } = await import("./admin-tools.js")

    expect(byName("list_media").inputSchema.properties?.limit).toMatchObject({ type: "integer", minimum: ADMIN_LIST_LIMIT.minimum, maximum: ADMIN_LIST_LIMIT.maximum })
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/mcp && npx vitest run src/protocol/admin-write-tools.test.ts`
Expected: FAIL (`list_media` is undefined).

- [ ] **Step 3: Implement.** In `admin-write-tools.ts` import `cursor`, `cursorProperty`, `limit`, `limitProperty`, `search`, `searchProperty`, `withQuery` from `./admin-tools.js` and append:

```ts
  defineTool({
    name: "list_media",
    description:
      "The media library, newest first: id, filename (the value to cite as a stimulus's mediaFilename), originalName, kind, size and usedBy (how many stimuli use it). Filter by kind or search the names.",
    contractPath: "/admin/media",
    schema: z.strictObject({ kind: z.enum(["audio", "image"]).optional(), search, limit, cursor }),
    properties: { kind: { type: "string", enum: ["audio", "image"] }, search: searchProperty, limit: limitProperty, cursor: cursorProperty },
    sample: {},
    path: (a) => withQuery("/api/admin/media", { kind: a.kind, search: a.search, limit: a.limit, cursor: a.cursor }),
  }),
  defineTool({
    name: "create_media_upload",
    description:
      "Start uploading an audio or image file. The result has an id, a one-time `token` (shown ONCE here, valid 10 minutes, works once) and two ways to send the file. From a shell: run the `curl` command it returns after replacing /path/to/file (the ;type= part is required). From a browser (claude.ai, Claude Desktop): ask the person to open `browserUrl`, signed in as admin, and choose the file. Then call get_media_upload with the id: when its status is used it returns the media filename to cite in a stimulus. Do not repeat the token anywhere else. Short pictures can be sent as an inline SVG (imageSvg) with no upload.",
    contractPath: "/admin/media/upload-tickets",
    method: "POST",
    annotations: WRITE,
    schema: z
      .strictObject({ kind: z.enum(["audio", "image"]), mimeType: z.enum(["audio/mpeg", "audio/wav", "image/png", "image/jpeg", "image/webp"]) })
      .refine((a) => a.mimeType.startsWith(`${a.kind}/`), { message: "mimeType does not match kind", path: ["mimeType"] }),
    properties: {
      kind: { type: "string", enum: ["audio", "image"] },
      mimeType: { type: "string", enum: ["audio/mpeg", "audio/wav", "image/png", "image/jpeg", "image/webp"] },
    },
    required: ["kind", "mimeType"],
    sample: { kind: "audio", mimeType: "audio/mpeg" },
    path: () => "/api/admin/media/upload-tickets",
    body: (a) => a,
  }),
  defineTool({
    name: "get_media_upload",
    description:
      "Check an upload ticket: status pending, used or expired. When used, `media` has the id and filename to cite as mediaFilename in add_question_group / update_question_group. Identical bytes resolve to the file already stored.",
    contractPath: "/admin/media/upload-tickets/{ticketId}",
    schema: z.strictObject({ ticketId: id }),
    properties: { ticketId: uuidProperty },
    required: ["ticketId"],
    sample: { ticketId: "5a1e4c3b-2d7f-4b8a-9c6e-1f0a2b3c4d5e" },
    path: (a) => `/api/admin/media/upload-tickets/${a.ticketId}`,
  }),
```

`README.md`, in the `### MCP gateway (admin)` section Phase 1 wrote: replace the words `The tools are read-only: ` with `The read tools are ` (keeping the list that follows), and insert after the paragraph that ends `never as a token or stack trace.` this paragraph:

```markdown
Phase 2 adds the write tools. Quizzes: `create_quiz`, `update_draft`, `revise_quiz`,
`delete_draft`, `delete_quiz`, `archive_quiz`, `unarchive_quiz`, `import_quiz`,
`validate_draft`, `publish_quiz`, and `get_version` (every id, the answer key and the draft's
`revision`). Content: `add_section`, `update_section`, `remove_section`, `add_question_group`,
`update_question_group`, `remove_question_group`, `add_question` (with a geometry `figure`),
`update_question`, `remove_question`, `reorder_draft`. Media: `list_media`,
`create_media_upload`, `get_media_upload`. Every draft change sends the `revision` it read; a
newer draft answers `draft_changed` with the current revision. Publish, delete, remove and
archive carry `destructiveHint`, so the client asks the person first. Uploading a file is two
steps because a model cannot reliably type a file: `create_media_upload` returns a one-time
`curl` command (Claude Code) and a browser link (claude.ai), and `get_media_upload` returns the
filename to cite.
```

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/mcp && npx vitest run && pnpm --filter @pp/mcp build`
Expected: PASS (the whole gateway suite), build succeeds.

- [ ] **Step 5: Commit**

```bash
git add packages/mcp README.md
git commit -m "feat(mcp): media tools, the full write tool list and the README"
```

---

## Interfaces for later plans (this file's output)

- MCP tool names and their order (Task 26's test pins them). Plan 3 and 4 add their tools to `adminWriteTools` the same way (`defineTool` with `method`, `annotations`, `body`, `sample`) or in their own array concatenated in `mcp-server.ts`.
- `ApiClient.send(call: AdminCall)`; `AdminTool.requestFor`; `ProblemSummary.revision`.
- Convention: path ids are never repeated in a body; `DELETE` carries `revision` in the query; every destructive tool says so in its description and carries `destructiveHint: true`.

## Self-review

- Spec coverage here: every MCP tool the spec's Surfaces lists (`create_quiz`, `update_draft`, `revise_quiz`, `delete_draft`, `delete_quiz`, `archive_quiz`, `unarchive_quiz`, `import_quiz`; add, update, remove for section, question group and question with a `figure` argument; `reorder_draft`, `validate_draft`, `publish_quiz`, `list_media`, `create_media_upload`, `get_media_upload`), `readOnlyHint` or `destructiveHint` on each (publish, delete, remove, archive destructive), problem type, title, violations and the draft revision shown to Claude, the `/api/admin/` allowlist kept for every method, the 256 KB request cap kept. One addition beyond the spec's list: `get_version`, without which Claude cannot learn the ids and revision it needs to edit an existing draft.
- Placeholders: none. Tool names, argument names and the `AdminCall` shape are spelled identically in the client, the registry, the server and the tests.
