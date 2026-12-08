# Phase 3b: Learners and Assignment, MCP Tools and the Learner App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let Claude manage learners and assignments through six MCP tools, and make the learner app show assigned quizzes with due dates, show "Your practice is paused", and hold every unsent answer (journal and answer queue) when the server refuses it with `student_disabled` or `role_not_granted`, sending it after the next successful sign-in.

**Architecture:** The MCP gateway gains a write method on its client and write tools that map one-to-one to the admin endpoints of file a; the gateway stays a stateless sidecar that only calls `/api/admin/`. In the learner app, `apiFetch` records a 403 `student_disabled`/`role_not_granted` in a tiny persisted store (`accessHold`); the root route shows the paused screen while it is set; the journal sync and the answer-queue flush treat those two refusals as "hold, do not discard", and `resumeHeldWork` releases the hold and sends everything after a successful sign-in.

**Tech Stack:** `@modelcontextprotocol/sdk` 1.32.0, Zod 4, React 19, TanStack Router, i18next (6 locales), Vitest 4 + Testing Library + `fake-indexeddb`.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 3 incl. "Offline work must survive a refusal", Errors and audit, Testing). Prototype: `docs/prototype/split/src/web.js` and `web.css` (library groups, "Coming due", due chips, the paused screen, held answers).

**Split in three files, run in order.** `2026-12-02-phase-3-learners-and-assignment-a.md` (database, API, enforcement, OpenAPI) comes first and must be merged on the branch. **This file (b) continues it. `2026-12-02-phase-3-learners-and-assignment-c.md` continues this file** (admin screens). Branch `feature/admin-management` stays checked out. **Never push, merge or switch branches.**

## Environment notes (verified 2026-12-02)

- `vitest` runs here. Tests in this file need no database and no Docker: `pnpm --filter @pp/mcp exec vitest run <file>`, `pnpm --filter @pp/app exec vitest run <file>`.
- `pnpm install` is impossible (no registry token): **no dependency is added.**
- Style (enforced by `pnpm lint`): no semicolons, double quotes, trailing commas, 80 columns; oxlint rules (`curly`, `max-params` 3, `init-declarations`, blank lines around `if`/`return`, no nested ternary). `frontend-lint`: `src/components/*` is stateless (no `useState`/`useEffect`) and must not import `pages/`, `hooks/` or a path with `/api/`; state lives in `src/pages/*` and `src/lib/*`. **Code blocks are compact:** after pasting a task's files run `pnpm exec oxlint --fix <paths> && pnpm exec prettier --write <paths>`.
- New learner-app copy goes into all six `locales/*/runner.json` (a parity test fails otherwise); Task 3 and Task 4 each carry their keys.

## Conventions assumed from plans 1 and 2

| Assumed | From | If different |
| --- | --- | --- |
| MCP: `ApiClient` has only `get(path)` and the allowlist; `AdminTool { name, description, contractPath, inputSchema, annotations, argumentNames, pathFor }`; `toolDefinitions` and the call handler are built from `adminTools` in `mcp-server.ts` | plan 1 tasks 15-17 | Task 1 reads the files first. |
| Plan 2 adds write tools and therefore a write method on the client and a way to carry a method and body. **If plan 2 already did, Task 1 only verifies it and adds the missing tests; keep plan 2's names and rename `send`, `method`, `bodyFor` and `allTools` in Tasks 1-2 to match.** | plan 2 | One-line renames. |
| `@pp/mcp` has `@pp/common` as a devDependency (limit pinning) | plan 1 task 16 | Not needed here. |

## Global Constraints

Copied from the spec:

- **MCP tools:** `get_learner`, `update_learner`, `set_quiz_visibility`, `list_assignments`, `assign_quiz`, `unassign_quiz`. Tools declare `readOnlyHint` or `destructiveHint`; unassign and disable are destructive. Each tool maps to its endpoint; paths outside `/api/admin/` are refused. The gateway never imports `@pp/db`, keeps its response size guard and 256 KB request limit, returns the problem type, title and violations to Claude, never a token or stack.
- **Learner app:** an "Assigned to you" group with due dates in the library; a "Your practice is paused" screen on `student_disabled`; held answers are kept and sent after the next sign-in. The due date is shown and never blocks.
- **Offline work must survive a refusal.** Today the app treats a 403 on sync as final: the journal is kept but never sent again. For `student_disabled` and `role_not_granted`, both the offline journal and the answer queue must instead hold the work and send it after the next successful sign-in.
- Prototype wording: group headings "Carry on", "Assigned to you", "More practice"; side card "Coming due"; chips "Due 3 Dec" / "Was due 28 Nov"; paused screen "Your practice is paused" with "A parent has paused this account. Ask them to turn it back on.", held note, "Try again", "Sign out".
- Every phase passes `pnpm typecheck`, `pnpm test` and `pnpm lint`.

## Review Focus

1. A 403 for any other reason (`not_your_attempt`, `admin_required`) must stay a final refusal: only `student_disabled` and `role_not_granted` hold work, and a held journal must not get a `syncError` (that would make it permanent). Tasks 4, 5, 6.
2. Held work must survive sign-out, a reload and a different student signing in on the same phone: it is never deleted, and only its owner's sign-in sends it. Tasks 5, 6.
3. A stale cached library response (service worker, no `assigned` or `dueDate` fields) must render, in "More practice", not crash. Task 3.
4. A due date is a calendar day: "today" is the phone's local date (a learner at 23:30 must not see a quiz due today as overdue), and an overdue quiz can still be started. Task 3.
5. A tool argument that tries to change the path or smuggle a body field (`../`, a URL, an unknown key, a date like `2026-02-30`) never reaches the API. Task 2.

## File structure

MCP (`packages/mcp/src`): modify `api/client.ts`, `protocol/admin-tools.ts` (two optional fields on `AdminTool`), `protocol/mcp-server.ts`, tests `api/client.test.ts`, `protocol/mcp-server.test.ts`; create `protocol/learner-tools.ts` (+ `.test.ts`), `protocol/registry.ts`; docs `README.md`.

Learner app (`packages/app/src`): create `lib/library-groups.ts`, `lib/access-hold.ts`, `lib/use-access-hold.ts`, `lib/held-work.ts`, `lib/held-answers.ts`, `components/ComingDue.tsx`, `components/AccessHoldScreen.tsx` and tests; modify `lib/api-types.ts`, `lib/api-client.ts`, `lib/answerQueue.ts`, `lib/flushController.ts`, `lib/attempt/journal-sync.ts`, `lib/attempt/runtime.ts`, `components/{LibraryTestCard,Icon}.tsx`, `pages/{index,__root,callback}.tsx`, `locales/*/runner.json`.

---

### Task 1: MCP client writes and write-tool dispatch

**Files:**
- Modify: `packages/mcp/src/api/client.ts`, `packages/mcp/src/protocol/admin-tools.ts`, `packages/mcp/src/protocol/mcp-server.ts`
- Create: `packages/mcp/src/protocol/registry.ts`
- Test: `packages/mcp/src/api/client.test.ts`, `packages/mcp/src/protocol/mcp-server.test.ts`

**Interfaces:**
- Consumes: plan 1's `createApiClient`, `ApiError`, `adminTools`, `AdminTool`, `buildMcpServer`.
- Produces: `type WriteMethod = "POST" | "PUT" | "PATCH" | "DELETE"`; `ApiClient.send(method: WriteMethod, path: string, body?: unknown): Promise<unknown>` (same `/api/admin/` allowlist as `get`, JSON body with `Content-Type: application/json` only when a body is given); `AdminTool` gains optional `method?: "GET" | WriteMethod` (default GET) and `bodyFor?(rawArguments: unknown): unknown`; `registry.ts` exports `allTools: readonly AdminTool[]` (`adminTools` now, plus `learnerTools` in Task 2); the server dispatches `GET` through `api.get` and everything else through `api.send`.

- [ ] **Step 1: Read first**

Run: `grep -n "send\|method" packages/mcp/src/api/client.ts packages/mcp/src/protocol/admin-tools.ts packages/mcp/src/protocol/mcp-server.ts | head -20`
Expected: no `send` and no `method` (plan 1 state). If plan 2 already added a write path, skip Steps 3-4's duplicates and keep only what is missing (see the conventions table).

- [ ] **Step 2: Write the failing tests**

Append to `src/api/client.test.ts` (it already defines `config`, `BEARER`, `client(response)`):

```ts
describe("createApiClient writes", () => {
  it("sends a JSON body with the bearer to an /api/admin/ path", async () => {
    const { fetchFn, api } = client(new Response(JSON.stringify({ ok: 1 })))

    await expect(api.send("PUT", "/api/admin/tests/t1/visibility", { visibility: "assigned" })).resolves.toEqual({ ok: 1 })
    expect(fetchFn).toHaveBeenCalledWith(
      "https://api.example.test/api/admin/tests/t1/visibility",
      expect.objectContaining({
        method: "PUT",
        body: '{"visibility":"assigned"}',
        headers: { Authorization: `Bearer ${BEARER}`, "Content-Type": "application/json" },
      }),
    )
  })

  it("sends no body and no content type for a DELETE", async () => {
    const { fetchFn, api } = client(new Response("{}"))

    await api.send("DELETE", "/api/admin/tests/t1/assignments/s1")

    const init = fetchFn.mock.calls[0][1] as RequestInit

    expect(init.method).toBe("DELETE")
    expect(init.body).toBeUndefined()
    expect(init.headers).toEqual({ Authorization: `Bearer ${BEARER}` })
  })

  it.each(["/api/me", "/api/admin/../me", "//evil.example.test/api/admin/x", "https://evil.example.test/api/admin/x"])("refuses a write to %j before any request", async (path) => {
    const { fetchFn, api } = client(new Response("{}"))

    await expect(api.send("PATCH", path, {})).rejects.toThrow("not allowlisted")
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it("turns a 409 problem into an ApiError that carries the problem", async () => {
    const problem = { type: "cannot_disable_self", title: "You cannot pause your own profile." }
    const { api } = client(new Response(JSON.stringify(problem), { status: 409 }))

    await expect(api.send("PATCH", "/api/admin/learners/l1", { disabled: true })).rejects.toMatchObject({ status: 409, problem })
  })
})
```

In `src/protocol/mcp-server.test.ts` change the `connect` helper so the fake client has `send`: `async function connect(get: ApiClient["get"], onChallenge = vi.fn(), send: ApiClient["send"] = vi.fn())` and `buildMcpServer({ api: { get, send }, onChallenge })`. The write-tool cases are added in Task 2 (they need the tools).

- [ ] **Step 3: Run to verify it fails**

Run: `pnpm --filter @pp/mcp exec vitest run src/api/client.test.ts`
Expected: FAIL: `api.send is not a function`.

- [ ] **Step 4: Implement**

`src/api/client.ts`: add `export type WriteMethod = "POST" | "PUT" | "PATCH" | "DELETE"`, change the interface, and replace the object `createApiClient` returns with one shared `call`:

```ts
export interface ApiClient {
  get(path: string): Promise<unknown>
  send(method: WriteMethod, path: string, body?: unknown): Promise<unknown>
}

export function createApiClient(
  config: ApiConfig,
  bearer: string,
  fetchFn: typeof fetch = globalThis.fetch,
): ApiClient {
  async function call(method: "GET" | WriteMethod, path: string, body?: unknown): Promise<unknown> {
    const target = adminTarget(path)
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), config.apiTimeoutMs)
    const withBody = body !== undefined

    try {
      const response = await fetchFn(`${config.apiBaseUrl}${target}`, {
        method,
        headers: { Authorization: `Bearer ${bearer}`, ...(withBody ? { "Content-Type": "application/json" } : {}) },
        ...(withBody ? { body: JSON.stringify(body) } : {}),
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

  return {
    get: (path) => call("GET", path),
    send: (method, path, body) => call(method, path, body),
  }
}
```

`src/protocol/admin-tools.ts`: in `interface AdminTool` add

```ts
  /** GET unless a write tool says otherwise. */
  readonly method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  /** The JSON body of a write tool (validated again here; undefined for GET and DELETE). */
  bodyFor?(rawArguments: unknown): unknown
```

`src/protocol/registry.ts`:

```ts
import { adminTools, type AdminTool } from "./admin-tools.js"

/** Every tool the gateway serves, in the order `tools/list` shows them. */
export const allTools: readonly AdminTool[] = [...adminTools]
```

`src/protocol/mcp-server.ts`: import `allTools` from `./registry.js` (and `type AdminTool`, `type ApiClient`); build `toolDefinitions` from `allTools` instead of `adminTools`; find the tool with `allTools.find(...)`; add and use:

```ts
/** Validates the arguments (ZodError) before choosing the verb: nothing is sent for bad input. */
function invoke(api: ApiClient, tool: AdminTool, raw: unknown): Promise<unknown> {
  const path = tool.pathFor(raw)
  const method = tool.method ?? "GET"

  return method === "GET" ? api.get(path) : api.send(method, path, tool.bodyFor?.(raw))
}
```

and replace `await scope.api.get(tool.pathFor(request.params.arguments ?? {}))` by `await invoke(scope.api, tool, request.params.arguments ?? {})`. In `mcp-server.test.ts` replace `adminTools` by `allTools` in the "lists exactly the nine admin tools" test only if you also keep its expectation of nine (it still holds until Task 2 adds six: Task 2 updates that test).

- [ ] **Step 5: Run to verify it passes**

Run: `pnpm --filter @pp/mcp exec vitest run src/api/client.test.ts src/protocol/mcp-server.test.ts src/protocol/admin-tools.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/mcp/src
git commit -m "feat(mcp): a write method on the API client and write-tool dispatch"
```

---

### Task 2: The six learner and assignment tools

**Files:**
- Create: `packages/mcp/src/protocol/learner-tools.ts`
- Modify: `packages/mcp/src/protocol/registry.ts`, `packages/mcp/src/protocol/mcp-server.test.ts`, `README.md`
- Test: `packages/mcp/src/protocol/learner-tools.test.ts`

**Interfaces:**
- Consumes: `AdminTool` (Task 1), the endpoints of file a (openapi path keys `/admin/learners/{id}`, `/admin/tests/{testId}/visibility`, `/admin/tests/{testId}/assignments`, `/admin/tests/{testId}/assignments/{studentId}`).
- Produces: `learnerTools: readonly AdminTool[]` in the order `get_learner`, `update_learner`, `set_quiz_visibility`, `list_assignments`, `assign_quiz`, `unassign_quiz`; `allTools` includes them after `adminTools`.

| Tool | Method and path | Body | Annotations |
| --- | --- | --- | --- |
| `get_learner { learnerId }` | `GET /api/admin/learners/{learnerId}` | none | readOnly |
| `update_learner { learnerId, displayName?, level?, disabled? }` | `PATCH /api/admin/learners/{learnerId}` | the given fields (`level: null` clears it) | `destructiveHint` (it can pause) |
| `set_quiz_visibility { testId, visibility }` | `PUT /api/admin/tests/{testId}/visibility` | `{ visibility }` | idempotent, not destructive |
| `list_assignments { testId }` | `GET /api/admin/tests/{testId}/assignments` | none | readOnly |
| `assign_quiz { testId, learnerId, dueDate? }` | `PUT /api/admin/tests/{testId}/assignments/{learnerId}` | `{ dueDate: string \| null }` | idempotent, not destructive |
| `unassign_quiz { testId, learnerId }` | `DELETE /api/admin/tests/{testId}/assignments/{learnerId}` | none | `destructiveHint` |

- [ ] **Step 1: Write the failing test** (`src/protocol/learner-tools.test.ts`)

```ts
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { ZodError } from "zod"
import { learnerTools } from "./learner-tools.js"
import { allTools } from "./registry.js"

const L = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const T = "9b2f8f36-1c1f-4f6b-8d0e-5f2f7a1a1a11"
const tool = (name: string) => learnerTools.find((t) => t.name === name)!
const request = (name: string, args: unknown) => {
  const t = tool(name)

  return { method: t.method ?? "GET", path: t.pathFor(args), body: t.bodyFor?.(args) }
}

describe("learner tool surface", () => {
  it("is exactly the six tools, after the admin tools in the registry", () => {
    expect(learnerTools.map((t) => t.name)).toEqual(["get_learner", "update_learner", "set_quiz_visibility", "list_assignments", "assign_quiz", "unassign_quiz"])
    expect(allTools.slice(-6)).toEqual(learnerTools)
    expect(new Set(allTools.map((t) => t.name)).size).toBe(allTools.length)
  })

  it("declares read-only or destructive correctly: unassign and disable are destructive", () => {
    const flags = Object.fromEntries(learnerTools.map((t) => [t.name, [t.annotations?.readOnlyHint === true, t.annotations?.destructiveHint === true]]))

    expect(flags).toEqual({
      get_learner: [true, false],
      update_learner: [false, true],
      set_quiz_visibility: [false, false],
      list_assignments: [true, false],
      assign_quiz: [false, false],
      unassign_quiz: [false, true],
    })
  })

  it("documents exactly the arguments the validator accepts", () => {
    for (const t of learnerTools) {
      expect(Object.keys(t.inputSchema.properties ?? {}).sort(), t.name).toEqual([...t.argumentNames].sort())
      expect(t.inputSchema.additionalProperties, t.name).toBe(false)
    }
  })

  it("maps every tool to an existing endpoint and verb in the contract", () => {
    const contract = readFileSync(new URL("../../../../docs/api/openapi.yaml", import.meta.url), "utf8")

    for (const t of learnerTools) {
      const start = contract.indexOf(`\n  ${t.contractPath}:\n`)

      expect(start, t.name).toBeGreaterThan(-1)

      const block = contract.slice(start + 1).split(/\n {2}\/[^\n]*:\n/)[0]

      expect(block, t.name).toContain(`\n    ${(t.method ?? "GET").toLowerCase()}:\n`)
    }
  })
})

describe("tool to request mapping", () => {
  it.each([
    ["get_learner", { learnerId: L }, "GET", `/api/admin/learners/${L}`, undefined],
    ["update_learner", { learnerId: L, disabled: true }, "PATCH", `/api/admin/learners/${L}`, { disabled: true }],
    ["update_learner", { learnerId: L, displayName: "  Mia ", level: null }, "PATCH", `/api/admin/learners/${L}`, { displayName: "Mia", level: null }],
    ["set_quiz_visibility", { testId: T, visibility: "assigned" }, "PUT", `/api/admin/tests/${T}/visibility`, { visibility: "assigned" }],
    ["list_assignments", { testId: T }, "GET", `/api/admin/tests/${T}/assignments`, undefined],
    ["assign_quiz", { testId: T, learnerId: L, dueDate: "2026-12-10" }, "PUT", `/api/admin/tests/${T}/assignments/${L}`, { dueDate: "2026-12-10" }],
    ["assign_quiz", { testId: T, learnerId: L }, "PUT", `/api/admin/tests/${T}/assignments/${L}`, { dueDate: null }],
    ["assign_quiz", { testId: T, learnerId: L, dueDate: null }, "PUT", `/api/admin/tests/${T}/assignments/${L}`, { dueDate: null }],
    ["unassign_quiz", { testId: T, learnerId: L }, "DELETE", `/api/admin/tests/${T}/assignments/${L}`, undefined],
  ])("%s %j", (name, args, method, path, body) => {
    expect(request(name, args)).toEqual({ method, path, body })
  })

  it.each([
    ["get_learner", { learnerId: "../me" }],
    ["get_learner", { learnerId: `${L}/x` }],
    ["get_learner", { learnerId: L, path: "/api/me" }],
    ["update_learner", { learnerId: L }],
    ["update_learner", { learnerId: L, level: "step-3" }],
    ["update_learner", { learnerId: L, disabled: "yes" }],
    ["update_learner", { learnerId: L, displayName: "   " }],
    ["update_learner", { learnerId: L, displayName: "a\u0000b" }],
    ["set_quiz_visibility", { testId: T, visibility: "hidden" }],
    ["assign_quiz", { testId: T, learnerId: L, dueDate: "2026-02-30" }],
    ["assign_quiz", { testId: T, learnerId: L, dueDate: "2026-12-10T10:00:00Z" }],
    ["assign_quiz", { testId: "not-a-uuid", learnerId: L }],
    ["unassign_quiz", { testId: T }],
  ])("refuses %s with %j before building any request", (name, args) => {
    expect(() => tool(name).pathFor(args)).toThrow(ZodError)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/mcp exec vitest run src/protocol/learner-tools.test.ts`
Expected: FAIL with `Failed to resolve import "./learner-tools.js"`.

- [ ] **Step 3: Implement** `src/protocol/learner-tools.ts`

```ts
import type { Tool } from "@modelcontextprotocol/sdk/types.js"
import { z } from "zod"
import type { AdminTool } from "./admin-tools.js"

const READ_ONLY: Tool["annotations"] = { readOnlyHint: true, idempotentHint: true, openWorldHint: false }
const CHANGE: Tool["annotations"] = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const DESTRUCTIVE: Tool["annotations"] = { ...CHANGE, destructiveHint: true }

const id = z.uuid()
const learnerId = id.describe("Learner id (from list_learners).")
const testId = id.describe("Quiz id (from list_quizzes).")
const uuidProperty = { type: "string", format: "uuid" }
const dayProperty = { type: ["string", "null"], format: "date", description: "Calendar day YYYY-MM-DD, shown to the learner and never enforced. Null or omitted: no due date." }
const day = z.iso.date()

function define<Shape extends z.ZodRawShape>(spec: {
  name: string
  description: string
  contractPath: string
  method: "GET" | "PUT" | "PATCH" | "DELETE"
  schema: z.ZodObject<Shape>
  properties: Record<string, object>
  required: string[]
  annotations: Tool["annotations"]
  path: (args: z.infer<z.ZodObject<Shape>>) => string
  body?: (args: z.infer<z.ZodObject<Shape>>) => unknown
}): AdminTool {
  const { schema, body } = spec

  return {
    name: spec.name,
    description: spec.description,
    contractPath: spec.contractPath,
    inputSchema: { type: "object", properties: spec.properties, required: spec.required, additionalProperties: false },
    annotations: spec.annotations,
    argumentNames: Object.keys(schema.shape),
    method: spec.method,
    pathFor: (raw) => spec.path(schema.parse(raw)),
    ...(body ? { bodyFor: (raw: unknown) => body(schema.parse(raw)) } : {}),
  }
}

const updateShape = {
  learnerId,
  displayName: z.string().trim().min(1).max(200).refine((v) => v.isWellFormed() && !v.includes("\0")).optional(),
  level: z.enum(["primary-step-1", "primary-step-2"]).nullable().optional(),
  disabled: z.boolean().optional(),
}

export const learnerTools: readonly AdminTool[] = [
  define({
    name: "get_learner",
    description: "One learner's profile, status (active or paused), assigned quizzes with due dates and states, and latest finished attempts.",
    contractPath: "/admin/learners/{id}",
    method: "GET",
    schema: z.strictObject({ learnerId }),
    properties: { learnerId: uuidProperty },
    required: ["learnerId"],
    annotations: READ_ONLY,
    path: ({ learnerId: lid }) => `/api/admin/learners/${lid}`,
  }),
  define({
    name: "update_learner",
    description:
      "Change a learner's name or level, or pause or resume their access. disabled=true PAUSES access: the learner is refused on their very next request and sees 'Your practice is paused'; nothing is deleted and their unsent answers are kept. You cannot pause the signed-in admin's own profile. Only use disabled when the admin asked for it.",
    contractPath: "/admin/learners/{id}",
    method: "PATCH",
    schema: z.strictObject(updateShape).refine((a) => a.displayName !== undefined || a.level !== undefined || a.disabled !== undefined, { message: "at least one field to change is required" }),
    properties: {
      learnerId: uuidProperty,
      displayName: { type: "string", minLength: 1, maxLength: 200 },
      level: { type: ["string", "null"], enum: ["primary-step-1", "primary-step-2", null], description: "Null clears the level." },
      disabled: { type: "boolean", description: "true pauses access, false resumes it." },
    },
    required: ["learnerId"],
    annotations: DESTRUCTIVE,
    path: ({ learnerId: lid }) => `/api/admin/learners/${lid}`,
    body: ({ learnerId: _learner, ...patch }) => Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)),
  }),
  define({
    name: "set_quiz_visibility",
    description: "Show a quiz to everyone ('everyone', the default) or only to learners it is assigned to ('assigned'). Learners already inside an attempt can finish it.",
    contractPath: "/admin/tests/{testId}/visibility",
    method: "PUT",
    schema: z.strictObject({ testId, visibility: z.enum(["everyone", "assigned"]) }),
    properties: { testId: uuidProperty, visibility: { type: "string", enum: ["everyone", "assigned"] } },
    required: ["testId", "visibility"],
    annotations: CHANGE,
    path: ({ testId: tid }) => `/api/admin/tests/${tid}/visibility`,
    body: ({ visibility }) => ({ visibility }),
  }),
  define({
    name: "list_assignments",
    description: "Who a quiz is assigned to, with each learner's due date and state (not_started, done, overdue), plus the quiz's visibility.",
    contractPath: "/admin/tests/{testId}/assignments",
    method: "GET",
    schema: z.strictObject({ testId }),
    properties: { testId: uuidProperty },
    required: ["testId"],
    annotations: READ_ONLY,
    path: ({ testId: tid }) => `/api/admin/tests/${tid}/assignments`,
  }),
  define({
    name: "assign_quiz",
    description: "Assign a quiz to a learner, or change the due date of an existing assignment (the call replaces it: omit dueDate for none). Safe to repeat.",
    contractPath: "/admin/tests/{testId}/assignments/{studentId}",
    method: "PUT",
    schema: z.strictObject({ testId, learnerId, dueDate: day.nullable().optional() }),
    properties: { testId: uuidProperty, learnerId: uuidProperty, dueDate: dayProperty },
    required: ["testId", "learnerId"],
    annotations: CHANGE,
    path: ({ testId: tid, learnerId: lid }) => `/api/admin/tests/${tid}/assignments/${lid}`,
    body: ({ dueDate }) => ({ dueDate: dueDate ?? null }),
  }),
  define({
    name: "unassign_quiz",
    description: "Remove a learner's assignment. If the quiz is 'assigned' only, it leaves their library; an attempt in progress can still finish and past results stay.",
    contractPath: "/admin/tests/{testId}/assignments/{studentId}",
    method: "DELETE",
    schema: z.strictObject({ testId, learnerId }),
    properties: { testId: uuidProperty, learnerId: uuidProperty },
    required: ["testId", "learnerId"],
    annotations: DESTRUCTIVE,
    path: ({ testId: tid, learnerId: lid }) => `/api/admin/tests/${tid}/assignments/${lid}`,
  }),
]
```

`registry.ts`:

```ts
import { adminTools, type AdminTool } from "./admin-tools.js"
import { learnerTools } from "./learner-tools.js"

/** Every tool the gateway serves, in the order `tools/list` shows them. */
export const allTools: readonly AdminTool[] = [...adminTools, ...learnerTools]
```

`mcp-server.test.ts`: change the "lists exactly the nine admin tools" test to compare `toolDefinitions.map(name)` with `allTools.map(name)`, expect `toHaveLength(15)` in the probe test, and replace "every tool read-only" by "every tool is read-only except the six learner tools' writes" (`toolDefinitions.filter(t => t.annotations?.readOnlyHint !== true).map(name)` equals `["update_learner", "set_quiz_visibility", "assign_quiz", "unassign_quiz"]`). Add two cases using `connect`:

```ts
  it("a write tool goes through send with its body, and a refusal reaches Claude as a problem", async () => {
    const send = vi.fn().mockResolvedValue({ testId: UUID, visibility: "assigned" })
    const { client } = await connect(vi.fn(), vi.fn(), send)
    const ok = await client.callTool({ name: "set_quiz_visibility", arguments: { testId: UUID, visibility: "assigned" } })

    expect(send).toHaveBeenCalledWith("PUT", `/api/admin/tests/${UUID}/visibility`, { visibility: "assigned" })
    expect(textOf(ok)).toBe(`{"testId":"${UUID}","visibility":"assigned"}`)

    const problem = { type: "cannot_disable_self", title: "You cannot pause your own profile." }
    const refused = await connect(vi.fn(), vi.fn(), vi.fn().mockRejectedValue(new ApiError(409, problem)))
    const res = await refused.client.callTool({ name: "update_learner", arguments: { learnerId: UUID, disabled: true } })

    expect((res as { isError?: boolean }).isError).toBe(true)
    expect(JSON.parse(textOf(res))).toEqual({ error: { status: 409, ...problem } })
  })

  it("invalid write arguments never reach the API", async () => {
    const send = vi.fn()
    const { client } = await connect(vi.fn(), vi.fn(), send)
    const res = await client.callTool({ name: "assign_quiz", arguments: { testId: UUID, learnerId: UUID, dueDate: "2026-02-30" } })

    expect((res as { isError?: boolean }).isError).toBe(true)
    expect(textOf(res)).toContain("dueDate")
    expect(send).not.toHaveBeenCalled()
  })
```

`README.md`: in the MCP tools section plan 1 wrote, add the six names with one line each (what they do; that `update_learner` with `disabled: true` pauses access).

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/mcp exec vitest run`
Expected: PASS (all of the package). The contract test needs file a's OpenAPI task merged; if it is not, that single test fails with `toBeGreaterThan(-1)` and nothing else does.

- [ ] **Step 5: Commit**

```bash
git add packages/mcp README.md
git commit -m "feat(mcp): get_learner, update_learner, set_quiz_visibility, list_assignments, assign_quiz, unassign_quiz"
```

---

### Task 3: Library: "Assigned to you", due dates, "Coming due"

**Files:**
- Create: `packages/app/src/lib/library-groups.ts`, `packages/app/src/components/ComingDue.tsx`
- Modify: `packages/app/src/lib/api-types.ts`, `components/LibraryTestCard.tsx`, `components/Icon.tsx`, `pages/index.tsx`, six `locales/*/runner.json`
- Test: `packages/app/test/library-groups.test.ts`, `packages/app/src/components/ComingDue.test.tsx`, `packages/app/src/pages/index.assigned.test.tsx`; modify `components/Icon.test.tsx`, `components/LibraryTestCard.test.tsx`

**Interfaces:**
- Consumes: `GET /api/tests` cards with `assigned` and `dueDate` (file a).
- Produces: `TestCard.assigned?: boolean`, `TestCard.dueDate?: string | null` (optional on purpose: a stale cached list has neither); `groupLibrary(tests): { carryOn; assigned; more }`, `comingDue(tests): TestCard[]`, `dueState(test, today): "none" | "upcoming" | "overdue"`, `localToday(now?): string`, `formatDueDay(day: string, locale: string): string`, `assignedWaitingCount(tests): number` (all in `lib/library-groups.ts`); `ComingDue({ tests, today, locale })`; `LibraryTestCard` gains `today?: string` and a due chip; `LibraryScreenProps` gains `today?: string`; icons `pause` and `cal`.

- [ ] **Step 1: Write the failing tests**

`test/library-groups.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import type { TestCard } from "../src/lib/api-types.js"
import { assignedWaitingCount, comingDue, dueState, formatDueDay, groupLibrary, localToday } from "../src/lib/library-groups.js"

const card = (id: string, over: Partial<TestCard> = {}): TestCard => ({
  id, slug: id, title: id, level: "primary-step-1", durationSeconds: 600, sections: [], inProgressAttemptId: null, attemptCount: 0, bestAttempt: null, testVersionId: "v1", mediaBytes: 0, ...over,
})
const names = (list: readonly TestCard[]) => list.map((t) => t.id)

describe("groupLibrary", () => {
  it("puts a running quiz in Carry on, an unfinished assigned one in Assigned (earliest due first, undated last), the rest in More", () => {
    const tests = [
      card("plain"),
      card("late", { assigned: true, dueDate: "2026-12-10" }),
      card("running", { assigned: true, dueDate: "2026-12-01", inProgressAttemptId: "a1" }),
      card("undated", { assigned: true, dueDate: null }),
      card("soon", { assigned: true, dueDate: "2026-12-03" }),
      card("done", { assigned: true, dueDate: "2026-11-01", attemptCount: 2 }),
    ]
    const groups = groupLibrary(tests)

    expect(names(groups.carryOn)).toEqual(["running"])
    expect(names(groups.assigned)).toEqual(["soon", "late", "undated"])
    expect(names(groups.more)).toEqual(["plain", "done"])
  })

  it("never lists a quiz twice, and treats a card with no assigned/dueDate fields (stale cache) as plain", () => {
    const stale = card("stale")

    expect("assigned" in stale).toBe(false)
    expect(names(groupLibrary([stale]).more)).toEqual(["stale"])
    expect(assignedWaitingCount([stale, card("a", { assigned: true }), card("b", { assigned: true, attemptCount: 1 })])).toBe(1)
  })
})

describe("due dates", () => {
  const today = "2026-12-02"

  it("is overdue only before today, upcoming today or later, none once attempted or undated", () => {
    expect(dueState(card("a", { dueDate: "2026-12-01" }), today)).toBe("overdue")
    expect(dueState(card("a", { dueDate: "2026-12-02" }), today)).toBe("upcoming")
    expect(dueState(card("a", { dueDate: "2026-12-03" }), today)).toBe("upcoming")
    expect(dueState(card("a", { dueDate: "2026-12-01", attemptCount: 1 }), today)).toBe("none")
    expect(dueState(card("a", { dueDate: null }), today)).toBe("none")
    expect(dueState(card("a"), today)).toBe("none")
  })

  it("comes due in date order and skips finished and undated quizzes", () => {
    const tests = [card("b", { dueDate: "2026-12-09" }), card("a", { dueDate: "2026-12-03" }), card("x"), card("d", { dueDate: "2026-12-01", attemptCount: 1 })]

    expect(names(comingDue(tests))).toEqual(["a", "b"])
  })

  it("uses the phone's local calendar day, not UTC", () => {
    expect(localToday(new Date(2026, 11, 2, 23, 30))).toBe("2026-12-02")
    expect(localToday(new Date(2026, 0, 5, 0, 5))).toBe("2026-01-05")
  })

  it("formats a day without shifting it, and returns unreadable input unchanged", () => {
    expect(formatDueDay("2026-12-03", "en")).toMatch(/3/)
    expect(formatDueDay("2026-12-03", "en")).toMatch(/Dec/)
    expect(formatDueDay("soon", "en")).toBe("soon")
  })
})
```

`components/ComingDue.test.tsx`:

```tsx
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import "../i18n.js"
import type { TestCard } from "../lib/api-types.js"
import { ComingDue } from "./ComingDue.js"

const card = (id: string, title: string, dueDate: string): TestCard => ({
  id, slug: id, title, level: "primary-step-1", durationSeconds: 600, sections: [], inProgressAttemptId: null, attemptCount: 0, bestAttempt: null, testVersionId: "v1", mediaBytes: 0, assigned: true, dueDate,
})

describe("ComingDue", () => {
  afterEach(cleanup)

  it("renders nothing when nothing is due", () => {
    const { container } = render(<ComingDue tests={[]} today="2026-12-02" locale="en" />)

    expect(container).toBeEmptyDOMElement()
  })

  it("lists each quiz with a warn chip, and a bad chip when it is overdue", () => {
    render(<ComingDue tests={[card("a", "Practice 3", "2026-12-03"), card("b", "Fractions", "2026-11-28")]} today="2026-12-02" locale="en" />)

    expect(screen.getByRole("heading", { name: "Coming due" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Practice 3/ })).toHaveAttribute("href", "#test-a")
    expect(screen.getByText("Practice 3").closest("a")?.querySelector('[data-tone="warn"]')).not.toBeNull()
    expect(screen.getByText("Fractions").closest("a")?.querySelector('[data-tone="bad"]')).not.toBeNull()
  })
})
```

`pages/index.assigned.test.tsx`:

```tsx
import { cleanup, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import "../i18n.js"
import type { TestCard } from "../lib/api-types.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { LibraryScreen } from "./index.js"

vi.mock("../lib/pwa/pwa-store.js", () => ({
  pwaStore: { subscribe: () => () => undefined, getSnapshot: () => ({ standalone: true, canPromptInstall: false, platform: "android", installDismissed: true, updateReady: false }), markInstalled: vi.fn(), dismissInstall: vi.fn() },
}))

const card = (id: string, over: Partial<TestCard> = {}): TestCard => ({
  id, slug: id, title: `Quiz ${id}`, level: "primary-step-1", durationSeconds: 600, sections: [{ type: "reading", questionCount: 4 }], inProgressAttemptId: null, attemptCount: 0, bestAttempt: null, testVersionId: "v1", mediaBytes: 0, ...over,
})

function show(tests: TestCard[]) {
  return renderWithRouter(<LibraryScreen initialPage={{ tests, nextCursor: null, summary: { attemptCount: 0, averagePct: 0, bestPct: 0 } }} student={null} today="2026-12-02" navigate={vi.fn()} />)
}

describe("library groups", () => {
  afterEach(cleanup)

  it("shows Carry on, Assigned to you and More practice, each only when it has quizzes", () => {
    show([card("run", { inProgressAttemptId: "a1" }), card("due", { assigned: true, dueDate: "2026-12-05" }), card("open")])

    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)

    expect(headings).toEqual(expect.arrayContaining(["Carry on", "Assigned to you", "More practice"]))
    expect(screen.getByText("You have one test assigned to you.")).toBeInTheDocument()
  })

  it("shows a due chip, an overdue chip, and never disables Start for an overdue quiz", () => {
    show([card("late", { assigned: true, dueDate: "2026-11-28" })])

    expect(screen.getAllByText(/Was due/)[0]).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Start test" })).toBeEnabled()
  })

  it("a stale cached list without the new fields lands in More practice and does not throw", () => {
    show([card("old")])

    expect(screen.getByRole("heading", { name: "More practice" })).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: "Assigned to you" })).toBeNull()
  })
})
```

Append to `components/Icon.test.tsx`: add `"pause"` and `"cal"` to `NAMES`. Append to `components/LibraryTestCard.test.tsx`:

```tsx
  it("shows 'Due' for a coming date and 'Was due' once the date has passed, not after an attempt", () => {
    const due = { ...fresh, assigned: true, dueDate: "2026-12-03" }
    const view = renderWithRouter(<LibraryTestCard {...props} test={due} today="2026-12-02" />)

    expect(screen.getByText(/^Due /)).toBeInTheDocument()
    view.unmount()
    renderWithRouter(<LibraryTestCard {...props} test={{ ...due, dueDate: "2026-11-30" }} today="2026-12-02" />)
    expect(screen.getByText(/^Was due /)).toBeInTheDocument()
    cleanup()
    renderWithRouter(<LibraryTestCard {...props} test={{ ...finished, dueDate: "2026-11-30" }} today="2026-12-02" />)
    expect(screen.queryByText(/due /i)).toBeNull()
  })
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/app exec vitest run test/library-groups.test.ts src/components/ComingDue.test.tsx src/pages/index.assigned.test.tsx`
Expected: FAIL with `Failed to resolve import "../src/lib/library-groups.js"`.

- [ ] **Step 3: Implement**

`lib/api-types.ts`, in `TestCard` after `mediaBytes: number`:

```ts
  /**
   * Optional on purpose: a list cached by the service worker before this
   * existed has neither field, and must still render (as plain practice).
   */
  assigned?: boolean
  /** `YYYY-MM-DD`. Shown, never enforced. */
  dueDate?: string | null
```

`lib/library-groups.ts`:

```ts
import type { TestCard } from "./api-types.js"

export interface LibraryGroups {
  readonly carryOn: TestCard[]
  readonly assigned: TestCard[]
  readonly more: TestCard[]
}

export type DueState = "none" | "upcoming" | "overdue"

const dueOf = (test: TestCard): string | null => test.dueDate ?? null
const unfinished = (test: TestCard): boolean => test.attemptCount === 0

/** Earliest due date first; a quiz with no date after those that have one. */
function byDue(a: TestCard, b: TestCard): number {
  const x = dueOf(a)
  const y = dueOf(b)

  if (x === y) {
    return a.title.localeCompare(b.title)
  }

  if (x === null) {
    return 1
  }

  return y === null ? -1 : x.localeCompare(y)
}

const isAssignedToDo = (test: TestCard): boolean =>
  test.assigned === true && test.inProgressAttemptId === null && unfinished(test)

export function groupLibrary(tests: readonly TestCard[]): LibraryGroups {
  const carryOn = tests.filter((test) => test.inProgressAttemptId !== null)
  const assigned = tests.filter(isAssignedToDo).sort(byDue)
  const placed = new Set<TestCard>([...carryOn, ...assigned])

  return { carryOn, assigned, more: tests.filter((test) => !placed.has(test)) }
}

export const assignedWaitingCount = (tests: readonly TestCard[]): number =>
  tests.filter(isAssignedToDo).length

/** Quizzes with a due date and no finished attempt, soonest first. */
export function comingDue(tests: readonly TestCard[]): TestCard[] {
  return tests.filter((test) => dueOf(test) !== null && unfinished(test)).sort(byDue)
}

/** A finished or undated quiz has no due state; the date never blocks anything. */
export function dueState(test: TestCard, today: string): DueState {
  const day = dueOf(test)

  if (day === null || !unfinished(test)) {
    return "none"
  }

  return day < today ? "overdue" : "upcoming"
}

/** The phone's LOCAL calendar day: a learner at 23:30 is not "tomorrow" in UTC. */
export function localToday(now: Date = new Date()): string {
  const two = (value: number): string => String(value).padStart(2, "0")

  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

/** "3 Dec": built from the day's parts so no time zone can shift it. */
export function formatDueDay(day: string, locale: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)

  if (!match) {
    return day
  }

  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))

  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(date)
}
```

`components/Icon.tsx`: add `| "pause"` and `| "cal"` to `IconName` and to `GEOMETRY`:

```tsx
  pause: (
    <>
      <rect x="6" y="4" width="4" height="16" rx="1" />
      <rect x="14" y="4" width="4" height="16" rx="1" />
    </>
  ),
  cal: (
    <>
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </>
  ),
```

`components/LibraryTestCard.tsx`: add `import { formatDueDay, dueState, localToday } from "../lib/library-groups.js"`; add prop `readonly today?: string` (doc: "the phone's local day; a test passes a fixed one"); change `const { t } = useTranslation("runner")` to `const { t, i18n } = useTranslation("runner")`; add `id={`test-${test.id}`}` to the `<article>`; compute `const due = dueState(test, today ?? localToday())`; replace `{running || test.bestAttempt ? (` by `{running || test.bestAttempt || due !== "none" ? (` and insert before the closing `</div>` of `m-chips`:

```tsx
              {due !== "none" && test.dueDate ? (
                <span className="m-chip" data-tone={due === "overdue" ? "bad" : "warn"}>
                  <Icon name={due === "overdue" ? "alert" : "cal"} small />
                  {t(due === "overdue" ? "library.wasDue" : "library.due", { date: formatDueDay(test.dueDate, i18n.language) })}
                </span>
              ) : null}
```

`components/ComingDue.tsx`:

```tsx
import { useTranslation } from "react-i18next"
import type { TestCard } from "../lib/api-types.js"
import { dueState, formatDueDay } from "../lib/library-groups.js"

export interface ComingDueProps {
  readonly tests: readonly TestCard[]
  readonly today: string
  readonly locale: string
}

/** The prototype's "Coming due" card. Hidden when nothing is due (the phone column has no side panel to keep tidy). */
export function ComingDue({ tests, today, locale }: ComingDueProps) {
  const { t } = useTranslation("runner")

  if (tests.length === 0) {
    return null
  }

  return (
    <section className="m-card" aria-labelledby="coming-due-title">
      <h2 id="coming-due-title" className="m-eyebrow">{t("library.comingDue")}</h2>
      <ul className="m-stack">
        {tests.map((test) => (
          <li key={test.id}>
            <a href={`#test-${test.id}`} className="m-row">
              <span className="min-w-0 flex-1 font-bold">{test.title}</span>
              <span className="m-chip" data-tone={dueState(test, today) === "overdue" ? "bad" : "warn"}>
                {formatDueDay(test.dueDate ?? "", locale)}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
```

`pages/index.tsx`: import `ComingDue`, `{ assignedWaitingCount, comingDue, groupLibrary, localToday }`; add `readonly today?: string` to `LibraryScreenProps` and `today: todayProp` to the destructuring; inside the component:

```tsx
  const today = todayProp ?? localToday()
  const groups = groupLibrary(visible)
  const assignedWaiting = assignedWaitingCount(tests)
```

Change the `<p className="m-sub">` to show the assigned line when there is one:

```tsx
        <p className="m-sub">
          {assignedWaiting > 0
            ? t("library.assignedWaiting", { count: assignedWaiting })
            : waiting === 0
              ? t("library.caughtUp")
              : t("library.waiting", { count: waiting })}
        </p>
```

(if `lint` rejects the nested ternary, hoist it into `const subline = ...` above the JSX with early `if`s). After `<LibraryFilter .../>` add `<ComingDue tests={comingDue(tests)} today={today} locale={i18n.language} />`. Replace the non-empty branch `<div className="m-stack">{visible.map(...)}</div>` with:

```tsx
          GROUPS.map(([key, label]) =>
            groups[key].length === 0 ? null : (
              <section key={key} className="m-stack" aria-labelledby={`library-group-${key}`}>
                <h2 id={`library-group-${key}`} className="m-eyebrow">{t(label)}</h2>
                {groups[key].map((test) => (
                  <LibraryTestCard
                    key={test.id}
                    test={test}
                    today={today}
                    highlighted={test.inProgressAttemptId !== null || test.attemptCount === 0}
                    starting={startingId === test.id}
                    disabledReason={reasonFor(test)}
                    onStart={handleStart}
                    extras={renderCardExtras?.(test)}
                  />
                ))}
              </section>
            ),
          )
```

with, above the component, `const GROUPS = [["carryOn", "library.group.carryOn"], ["assigned", "library.group.assigned"], ["more", "library.group.more"]] as const`.

Locales: create `scripts/` is not needed; run once from the repo root (it edits the six JSON files in place, appending the keys; `prettier` then restores formatting):

```bash
node -e '
const fs = require("node:fs")
const T = {
  en: ["Carry on","Assigned to you","More practice","Coming due","Due {{date}}","Was due {{date}}","You have one test assigned to you.","You have {{count}} tests assigned to you."],
  de: ["Weitermachen","Dir zugewiesen","Mehr zum Üben","Bald fällig","Fällig am {{date}}","War fällig am {{date}}","Dir ist ein Test zugewiesen.","Dir sind {{count}} Tests zugewiesen."],
  es: ["Seguir","Asignados para ti","Más práctica","Próximos vencimientos","Vence el {{date}}","Venció el {{date}}","Tienes un test asignado.","Tienes {{count}} tests asignados."],
  fr: ["Continuer","Assignés à toi","Plus d’entraînement","Bientôt à rendre","À faire pour le {{date}}","Était à faire pour le {{date}}","Un test t’est assigné.","{{count}} tests te sont assignés."],
  it: ["Continua","Assegnati a te","Altra pratica","In scadenza","Scade il {{date}}","Scadeva il {{date}}","Hai un test assegnato.","Hai {{count}} test assegnati."],
  ja: ["続きから","あなたに割り当て","もっと練習","もうすぐ期限","期限 {{date}}","期限は {{date}} でした",null,"あなたに割り当てられたテストが{{count}}件あります。"],
}
for (const [lang, v] of Object.entries(T)) {
  const file = `packages/app/src/locales/${lang}/runner.json`
  const json = JSON.parse(fs.readFileSync(file, "utf8"))
  Object.assign(json, {
    "library.group.carryOn": v[0], "library.group.assigned": v[1], "library.group.more": v[2],
    "library.comingDue": v[3], "library.due": v[4], "library.wasDue": v[5],
    ...(v[6] === null ? {} : { "library.assignedWaiting_one": v[6] }),
    "library.assignedWaiting_other": v[7],
  })
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + "\n")
}'
pnpm exec prettier --write packages/app/src/locales
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/app exec vitest run test/library-groups.test.ts src/components/ComingDue.test.tsx src/components/LibraryTestCard.test.tsx src/components/Icon.test.tsx src/pages/index.assigned.test.tsx src/pages/index.test.tsx src/locales`
Expected: PASS. The existing `index.test.tsx` cases keep passing because a card without `assigned` lands in "More practice" and the headings now exist around the same cards; if one asserts `getAllByRole("heading", { level: 2 })` counts, update the expected count.

- [ ] **Step 5: Commit**

```bash
git add packages/app
git commit -m "feat(app): assigned quizzes, due dates and Coming due in the library"
```

---

### Task 4: The access hold and the "Your practice is paused" screen

**Files:**
- Create: `packages/app/src/lib/access-hold.ts`, `lib/use-access-hold.ts`, `lib/held-work.ts`, `components/AccessHoldScreen.tsx`
- Modify: `packages/app/src/lib/api-client.ts`, `pages/__root.tsx`, `pages/callback.tsx`, six `locales/*/runner.json`
- Test: `packages/app/test/access-hold.test.ts`, `packages/app/test/held-work.test.ts`, `packages/app/src/components/AccessHoldScreen.test.tsx`, `packages/app/src/pages/__root.hold.test.tsx`, `packages/app/src/pages/callback.after-sign-in.test.tsx`

**Interfaces:**
- Produces: `type HoldReason = "student_disabled" | "role_not_granted"`; `holdReasonOf(status: number, body: unknown): HoldReason | null` (only a 403 with one of those two `type`s); `AccessHoldStore { get(); hold(reason); release(); subscribe(listener) }`, `createAccessHoldStore(storage)`, the singleton `accessHold` (persisted in `localStorage` key `pp.access-hold`, memory-only when storage is unavailable); `useAccessHold(): HoldReason | null`; `apiFetch` records a hold on such a 403 before throwing the `ApiError`; `retryAccess(deps?): Promise<"restored" | "blocked" | "sign-in">`, `resumeHeldWork(deps?): Promise<void>`, `hasHeldWork(): Promise<boolean>` in `held-work.ts`; `AccessHoldScreen` (props `reason`, `busy`, `failed`, `heldNote`, `onRetry`, `onSignOut`); the root route renders it instead of the app while a hold is set (never on `/sign-in`); `loadCallback` calls `deps.afterSignIn?.()` after a successful sign-in.

- [ ] **Step 1: Write the failing tests**

`test/access-hold.test.ts`:

```ts
import { describe, expect, it, vi } from "vitest"
import { createAccessHoldStore, holdReasonOf } from "../src/lib/access-hold.js"

const memory = () => {
  const data = new Map<string, string>()

  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) }
}

describe("holdReasonOf", () => {
  it.each([[403, { type: "student_disabled" }, "student_disabled"], [403, { type: "role_not_granted" }, "role_not_granted"]])("holds on %s %j", (status, body, reason) => {
    expect(holdReasonOf(status, body)).toBe(reason)
  })

  it.each([[403, { type: "not_your_attempt" }], [403, { type: "admin_required" }], [403, {}], [403, null], [403, "student_disabled"], [401, { type: "student_disabled" }], [500, { type: "student_disabled" }]])("does not hold on %s %j: another refusal stays final", (status, body) => {
    expect(holdReasonOf(status, body)).toBeNull()
  })
})

describe("the access hold store", () => {
  it("holds, notifies once per change, and releases", () => {
    const store = createAccessHoldStore(memory())
    const listener = vi.fn()

    store.subscribe(listener)
    store.hold("student_disabled")
    store.hold("student_disabled")
    expect(store.get()).toBe("student_disabled")
    store.release()
    expect(store.get()).toBeNull()
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it("survives a reload through storage, and ignores a garbage stored value", () => {
    const storage = memory()

    createAccessHoldStore(storage).hold("role_not_granted")
    expect(createAccessHoldStore(storage).get()).toBe("role_not_granted")
    storage.setItem("pp.access-hold", "something-else")
    expect(createAccessHoldStore(storage).get()).toBeNull()
  })

  it("works in memory when storage is missing or throws", () => {
    const broken = { getItem: () => { throw new Error("blocked") }, setItem: () => { throw new Error("blocked") }, removeItem: () => { throw new Error("blocked") } }

    for (const storage of [null, broken]) {
      const store = createAccessHoldStore(storage)

      store.hold("student_disabled")
      expect(store.get()).toBe("student_disabled")
      store.release()
      expect(store.get()).toBeNull()
    }
  })
})
```

`test/held-work.test.ts`:

```ts
import { describe, expect, it, vi } from "vitest"
import { ApiError } from "../src/lib/api-client.js"
import { resumeHeldWork, retryAccess, type HeldWorkDeps } from "../src/lib/held-work.js"

function deps(over: Partial<HeldWorkDeps> = {}): HeldWorkDeps & { order: string[] } {
  const order: string[] = []

  return {
    order,
    release: () => void order.push("release"),
    syncAll: () => { order.push("sync"); return Promise.resolve() },
    drainQueue: () => { order.push("drain"); return Promise.resolve({ sections: 1, sent: 2, held: false }) },
    hasSession: () => true,
    establishSession: () => { order.push("session"); return Promise.resolve() },
    startSignIn: () => { order.push("sign-in"); return Promise.resolve() },
    onSent: vi.fn(),
    ...over,
  }
}

describe("resumeHeldWork", () => {
  it("releases the hold first, then sends the journal, then the answer queue", async () => {
    const d = deps()

    await resumeHeldWork(d)
    expect(d.order).toEqual(["release", "sync", "drain"])
    expect(d.onSent).toHaveBeenCalledWith(2)
  })

  it("keeps going when one half fails, and says nothing when nothing was sent", async () => {
    const d = deps({ syncAll: () => Promise.reject(new Error("offline")), drainQueue: () => Promise.resolve({ sections: 0, sent: 0, held: false }) })

    await expect(resumeHeldWork(d)).resolves.toBeUndefined()
    expect(d.onSent).not.toHaveBeenCalled()
  })
})

describe("retryAccess", () => {
  it("with no session, starts a fresh sign-in", async () => {
    const d = deps({ hasSession: () => false })

    expect(await retryAccess(d)).toBe("sign-in")
    expect(d.order).toEqual(["sign-in"])
  })

  it("with a session that is let back in, restores and sends held work", async () => {
    const d = deps()

    expect(await retryAccess(d)).toBe("restored")
    expect(d.order).toEqual(["session", "release", "sync", "drain"])
  })

  it("is 'blocked' while the server still refuses, and sends nothing", async () => {
    const d = deps({ establishSession: () => Promise.reject(new ApiError({ type: "student_disabled", title: "x", status: 403 })) })

    expect(await retryAccess(d)).toBe("blocked")
    expect(d.order).toEqual([])
  })

  it("lets a network failure through so the screen can say so", async () => {
    await expect(retryAccess(deps({ establishSession: () => Promise.reject(new TypeError("offline")) }))).rejects.toThrow("offline")
  })
})
```

`src/components/AccessHoldScreen.test.tsx`:

```tsx
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import "../i18n.js"
import { AccessHoldScreen } from "./AccessHoldScreen.js"

const base = { busy: false, failed: false, heldNote: false, onRetry: vi.fn(), onSignOut: vi.fn() }

describe("AccessHoldScreen", () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it("says the practice is paused, with the prototype wording, and offers Try again and Sign out", async () => {
    render(<AccessHoldScreen {...base} reason="student_disabled" heldNote />)

    expect(screen.getByRole("heading", { name: "Your practice is paused" })).toBeInTheDocument()
    expect(screen.getByText("A parent has paused this account. Ask them to turn it back on.")).toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent("Your answers are saved on this device.")
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }))
    expect(base.onRetry).toHaveBeenCalledOnce()
    expect(base.onSignOut).toHaveBeenCalledOnce()
  })

  it("keeps the existing no-access wording for role_not_granted", () => {
    render(<AccessHoldScreen {...base} reason="role_not_granted" />)

    expect(screen.getByRole("heading", { name: "This account does not have access to Quiz yet." })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Use a different account" })).toBeInTheDocument()
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("shows an alert after a failed retry and disables Try again while it runs", () => {
    render(<AccessHoldScreen {...base} reason="student_disabled" failed busy />)

    expect(screen.getByRole("alert", { name: "" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled()
  })
})
```

`src/pages/__root.hold.test.tsx`:

```tsx
import { render, screen, waitFor } from "@testing-library/react"
import { RouterProvider, createMemoryHistory, createRoute, createRouter } from "@tanstack/react-router"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "../i18n.js"
import { accessHold } from "../lib/access-hold.js"
import { tokenStore } from "../lib/tokenStore.js"
import { Route as rootRoute } from "./__root.js"

vi.mock("../lib/held-work.js", () => ({ hasHeldWork: vi.fn().mockResolvedValue(true), retryAccess: vi.fn(), resumeHeldWork: vi.fn() }))

function build(entry: string) {
  const app = createRoute({ getParentRoute: () => rootRoute, path: "/library", component: () => <div>library content</div> })
  const signIn = createRoute({ getParentRoute: () => rootRoute, path: "/sign-in", component: () => <div>sign-in screen</div> })

  return createRouter({ routeTree: rootRoute.addChildren([app, signIn]), history: createMemoryHistory({ initialEntries: [entry] }) })
}

describe("the root route while access is on hold", () => {
  beforeEach(() => tokenStore.set("access_token", "token"))
  afterEach(() => {
    accessHold.release()
    tokenStore.clear()
  })

  it("shows the library when nothing is held", async () => {
    render(<RouterProvider router={build("/library")} />)

    expect(await screen.findByText("library content")).toBeInTheDocument()
  })

  it("replaces every screen with the paused screen, with the held-answers note, and lets the app back when released", async () => {
    accessHold.hold("student_disabled")
    render(<RouterProvider router={build("/library")} />)

    expect(await screen.findByRole("heading", { name: "Your practice is paused" })).toBeInTheDocument()
    expect(screen.queryByText("library content")).toBeNull()
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("saved on this device"))
    accessHold.release()
    expect(await screen.findByText("library content")).toBeInTheDocument()
  })

  it("never covers the sign-in screen: that is the way out", async () => {
    accessHold.hold("role_not_granted")
    render(<RouterProvider router={build("/sign-in")} />)

    expect(await screen.findByText("sign-in screen")).toBeInTheDocument()
  })
})
```

`src/pages/callback.after-sign-in.test.tsx`:

```tsx
import { describe, expect, it, vi } from "vitest"
import { loadCallback } from "./callback.js"

describe("loadCallback", () => {
  it("lets held work go after a successful sign-in, and not after a failed one", async () => {
    const afterSignIn = vi.fn()
    const deps = { completeSignIn: vi.fn().mockResolvedValue({}), readAndClearPostSignInRedirect: () => "/history", afterSignIn }

    expect(await loadCallback("code-1", deps)).toBe("/history")
    expect(afterSignIn).toHaveBeenCalledOnce()

    afterSignIn.mockClear()
    await expect(loadCallback("code-2", { ...deps, completeSignIn: vi.fn().mockRejectedValue(new Error("403")) })).rejects.toThrow("403")
    expect(afterSignIn).not.toHaveBeenCalled()
  })
})
```

Append to `src/lib/api-client.test.ts` inside the `describe("apiFetch", ...)` (it clears the token store in `beforeEach`; also add `import { accessHold } from "./access-hold.js"` and `accessHold.release()` in its `afterEach`):

```ts
  it.each([["student_disabled", "student_disabled"], ["role_not_granted", "role_not_granted"], ["not_your_attempt", null]])("a 403 %s records hold %s, then still throws the ApiError", async (type, hold) => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ type, title: "x", status: 403 }, 403)))

    await expect(apiFetch("/me")).rejects.toBeInstanceOf(ApiError)
    expect(accessHold.get()).toBe(hold)
  })
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/app exec vitest run test/access-hold.test.ts`
Expected: FAIL with `Failed to resolve import "../src/lib/access-hold.js"`.

- [ ] **Step 3: Implement**

`lib/access-hold.ts`:

```ts
export type HoldReason = "student_disabled" | "role_not_granted"

const KEY = "pp.access-hold"
const REASONS: readonly string[] = ["student_disabled", "role_not_granted"]

/**
 * The two refusals that say "this ACCOUNT may not use the app right now", not
 * "this request is wrong". Everything else that is a 403 (`not_your_attempt`,
 * `admin_required`, ...) stays final. Work refused for these two is HELD, never
 * discarded: the pause can be lifted, and the child's answers must survive it.
 */
export function holdReasonOf(status: number, body: unknown): HoldReason | null {
  if (status !== 403 || typeof body !== "object" || body === null || !("type" in body)) {
    return null
  }

  const { type } = body

  return typeof type === "string" && REASONS.includes(type) ? (type as HoldReason) : null
}

type Storage_ = Pick<Storage, "getItem" | "setItem" | "removeItem">

export interface AccessHoldStore {
  get(): HoldReason | null
  hold(reason: HoldReason): void
  release(): void
  subscribe(listener: () => void): () => void
}

/**
 * Persisted so a reload still knows. Losing it is harmless: the next request
 * is refused again and holds again. Storage may be blocked or missing; the
 * store then works in memory.
 */
export function createAccessHoldStore(storage: Storage_ | null): AccessHoldStore {
  const listeners = new Set<() => void>()
  const read = (): HoldReason | null => {
    try {
      const value = storage?.getItem(KEY) ?? null

      return value !== null && REASONS.includes(value) ? (value as HoldReason) : null
    } catch {
      return null
    }
  }
  let current: HoldReason | null = read()

  function set(next: HoldReason | null): void {
    if (next === current) {
      return
    }

    current = next

    try {
      if (next === null) {
        storage?.removeItem(KEY)
      } else {
        storage?.setItem(KEY, next)
      }
    } catch {
      // Memory is enough.
    }

    for (const listener of [...listeners]) {
      listener()
    }
  }

  return {
    get: () => current,
    hold: (reason) => {
      set(reason)
    },
    release: () => {
      set(null)
    },
    subscribe(listener) {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
  }
}

function browserStorage(): Storage_ | null {
  try {
    return globalThis.localStorage
  } catch {
    return null
  }
}

export const accessHold: AccessHoldStore = createAccessHoldStore(browserStorage())
```

`lib/use-access-hold.ts`:

```ts
import { useSyncExternalStore } from "react"
import { accessHold, type HoldReason } from "./access-hold.js"

export function useAccessHold(): HoldReason | null {
  return useSyncExternalStore(
    (listener) => accessHold.subscribe(listener),
    () => accessHold.get(),
    () => accessHold.get(),
  )
}
```

`lib/api-client.ts`: add `import { accessHold, holdReasonOf } from "./access-hold.js"` and replace the `if (!response.ok)` block with:

```ts
  if (!response.ok) {
    // A paused or role-less account: remember it so the root shows the
    // paused screen and unsent work is held, then fail the request as usual.
    const reason = holdReasonOf(response.status, body)

    if (reason !== null) {
      accessHold.hold(reason)
    }

    throw new ApiError(body as ApiError["problem"])
  }
```

`lib/held-work.ts` (the answer-queue half, `drainAnswerQueue`, arrives in Task 6; `HeldWorkDeps.drainQueue` is its seam):

```ts
import i18n from "../i18n.js"
import { accessHold, holdReasonOf } from "./access-hold.js"
import { ApiError } from "./api-client.js"
import { hasSession, startSignIn } from "./auth.js"
import { toastStore } from "./toast.js"

export interface DrainResult {
  readonly sections: number
  readonly sent: number
  readonly held: boolean
}

export interface HeldWorkDeps {
  readonly release: () => void
  readonly syncAll: () => Promise<void>
  readonly drainQueue: () => Promise<DrainResult>
  readonly hasSession: () => boolean
  readonly establishSession: () => Promise<unknown>
  readonly startSignIn: () => Promise<void>
  readonly onSent: (answers: number) => void
}

/**
 * After a successful sign-in (or a successful "Try again"): lift the hold, then
 * send everything that was kept. A request refused AGAIN simply re-holds
 * through `apiFetch`; each half is attempted even if the other fails.
 */
export async function resumeHeldWork(deps: HeldWorkDeps = defaultDeps()): Promise<void> {
  deps.release()
  await deps.syncAll().catch(() => undefined)

  const drained = await deps.drainQueue().catch(() => null)

  if (drained !== null && drained.sent > 0) {
    deps.onSent(drained.sent)
  }
}

export async function retryAccess(deps: HeldWorkDeps = defaultDeps()): Promise<"restored" | "blocked" | "sign-in"> {
  if (!deps.hasSession()) {
    await deps.startSignIn()

    return "sign-in"
  }

  try {
    await deps.establishSession()
  } catch (error) {
    if (error instanceof ApiError && holdReasonOf(error.problem.status, error.problem) !== null) {
      return "blocked"
    }

    throw error
  }

  await resumeHeldWork(deps)

  return "restored"
}

/** Is there anything on this phone the hold is keeping from the server? */
export async function hasHeldWork(): Promise<boolean> {
  const { getAttemptRuntime } = await import("./attempt/runtime.js")
  const { AnswerQueue } = await import("./answerQueue.js")
  const runtime = await getAttemptRuntime().catch(() => null)
  const status = runtime ? await runtime.journal.listAttempts() : []
  const queue = await AnswerQueue.open().catch(() => null)

  try {
    return status.length > 0 || ((await queue?.pendingSections()) ?? []).length > 0
  } finally {
    void queue?.close()
  }
}

function defaultDeps(): HeldWorkDeps {
  return {
    release: () => {
      accessHold.release()
    },
    syncAll: async () => {
      const { getAttemptRuntime } = await import("./attempt/runtime.js")

      await (await getAttemptRuntime()).sync.syncAll()
    },
    drainQueue: async () => {
      const { drainHeldAnswers } = await import("./held-answers.js")

      return drainHeldAnswers()
    },
    hasSession,
    establishSession: async () => {
      const { establishSession } = await import("./session-api.js")

      return establishSession()
    },
    startSignIn,
    onSent: () => {
      toastStore.show(i18n.t("runner:toast.accessRestored"), "cloud")
    },
  }
}
```

`components/AccessHoldScreen.tsx`:

```tsx
import { useTranslation } from "react-i18next"
import type { HoldReason } from "../lib/access-hold.js"
import { Icon } from "./Icon.js"

export interface AccessHoldScreenProps {
  readonly reason: HoldReason
  readonly busy: boolean
  readonly failed: boolean
  /** Unsent answers are waiting on this device. */
  readonly heldNote: boolean
  readonly onRetry: () => void
  readonly onSignOut: () => void
}

/** The prototype's "Your practice is paused" (and, for a missing role, "no access") screen. */
export function AccessHoldScreen({ reason, busy, failed, heldNote, onRetry, onSignOut }: AccessHoldScreenProps) {
  const { t } = useTranslation("runner")
  const paused = reason === "student_disabled"

  return (
    <div className="m-page">
      <main className="m-hero">
        <div className="m-logo" data-tone="clay" aria-hidden="true">
          <Icon name={paused ? "pause" : "lock"} />
        </div>
        <div role="alert">
          <h1 className="m-title" tabIndex={-1} data-page-title data-size="long">
            {t(paused ? "access.paused.title" : "library.noAccess")}
          </h1>
        </div>
        <p className="m-sub">{t(paused ? "access.paused.body" : "library.noAccess.detail")}</p>
        {heldNote ? (
          <p role="status" className="m-notice">
            {t("access.held")}
          </p>
        ) : null}
        {failed ? <p role="alert" className="m-alert">{t("access.stillBlocked")}</p> : null}
        <button type="button" className="m-btn" data-block="true" disabled={busy} aria-busy={busy} onClick={onRetry}>
          {t("access.tryAgain")}
        </button>
        <button type="button" className="m-btn" data-variant="secondary" data-block="true" onClick={onSignOut}>
          {t(paused ? "menu.signOut" : "callback.notAllowed.switch")}
        </button>
      </main>
    </div>
  )
}
```

`pages/__root.tsx`: replace `component: AppLayout` by `component: RootComponent` and add (with the imports `useEffect`, `useState`, `useRouterState`, `AccessHoldScreen`, `accessHold`, `useAccessHold`, `hasHeldWork`, `retryAccess`, `signOut`, `SIGN_IN_PATH`, `toastStore`, `i18n`):

```tsx
/**
 * While the server has refused this account (`student_disabled` or
 * `role_not_granted`) every screen is replaced by the paused screen, except
 * sign-in: that is the way out. Unsent answers stay on the device meanwhile.
 */
function RootComponent() {
  const hold = useAccessHold()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [held, setHeld] = useState(false)

  useEffect(() => {
    if (hold !== null) {
      void hasHeldWork().then(setHeld, () => setHeld(false))
    }
  }, [hold])

  if (hold === null || pathname === SIGN_IN_PATH) {
    return <AppLayout />
  }

  return (
    <AccessHoldScreen
      reason={hold}
      busy={busy}
      failed={failed}
      heldNote={held}
      onRetry={() => {
        setBusy(true)
        setFailed(false)
        retryAccess()
          .then((outcome) => setFailed(outcome === "blocked"))
          .catch(() => setFailed(true))
          .finally(() => setBusy(false))
      }}
      onSignOut={() => {
        signOut()
        accessHold.release()
        globalThis.location.assign(SIGN_IN_PATH)
      }}
    />
  )
}
```

(`toastStore` and `i18n` are not needed in this file: the toast is in `held-work.ts`.)

`pages/callback.tsx`: add `readonly afterSignIn?: () => void` to `LoadCallbackDeps`; in `defaultDeps` add `afterSignIn: () => { void import("../lib/held-work.js").then(({ resumeHeldWork }) => resumeHeldWork()) }`; in `loadCallback`, after `await deps.completeSignIn(code)` add `deps.afterSignIn?.()`.

Locales: run the same merge script as Task 3 with this table (keys `access.paused.title`, `access.paused.body`, `access.tryAgain`, `access.stillBlocked`, `access.held`, `toast.accessRestored`):

```bash
node -e '
const fs = require("node:fs")
const T = {
  en: ["Your practice is paused","A parent has paused this account. Ask them to turn it back on.","Try again","Still not available. Ask a parent, then try again.","Your answers are saved on this device. They will be sent after you can sign in again.","Welcome back. Your saved answers were sent."],
  de: ["Dein Üben ist pausiert","Ein Elternteil hat dieses Konto pausiert. Bitte es, das Konto wieder einzuschalten.","Erneut versuchen","Noch nicht verfügbar. Frag ein Elternteil und versuche es dann noch einmal.","Deine Antworten sind auf diesem Gerät gespeichert. Sie werden gesendet, sobald du dich wieder anmelden kannst.","Willkommen zurück. Deine gespeicherten Antworten wurden gesendet."],
  es: ["Tu práctica está en pausa","Un adulto ha puesto esta cuenta en pausa. Pídele que la reactive.","Intentar de nuevo","Todavía no está disponible. Pregunta a un adulto y vuelve a intentarlo.","Tus respuestas están guardadas en este dispositivo. Se enviarán cuando puedas volver a iniciar sesión.","Bienvenido de nuevo. Se enviaron tus respuestas guardadas."],
  fr: ["Ton entraînement est en pause","Un parent a mis ce compte en pause. Demande-lui de le réactiver.","Réessayer","Toujours indisponible. Demande à un parent, puis réessaie.","Tes réponses sont enregistrées sur cet appareil. Elles seront envoyées dès que tu pourras te reconnecter.","Content de te revoir. Tes réponses enregistrées ont été envoyées."],
  it: ["Il tuo esercizio è in pausa","Un genitore ha messo in pausa questo account. Chiedigli di riattivarlo.","Riprova","Ancora non disponibile. Chiedi a un genitore, poi riprova.","Le tue risposte sono salvate su questo dispositivo. Saranno inviate quando potrai accedere di nuovo.","Bentornato. Le tue risposte salvate sono state inviate."],
  ja: ["練習は一時停止中です","保護者がこのアカウントを一時停止しました。再開してもらってください。","もう一度","まだ利用できません。保護者に聞いて、もう一度試してください。","回答はこの端末に保存されています。もう一度ログインできるようになったら送信されます。","おかえりなさい。保存していた回答を送信しました。"],
}
for (const [lang, v] of Object.entries(T)) {
  const file = `packages/app/src/locales/${lang}/runner.json`
  const json = JSON.parse(fs.readFileSync(file, "utf8"))
  Object.assign(json, { "access.paused.title": v[0], "access.paused.body": v[1], "access.tryAgain": v[2], "access.stillBlocked": v[3], "access.held": v[4], "toast.accessRestored": v[5] })
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + "\n")
}'
pnpm exec prettier --write packages/app/src/locales
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/app exec vitest run test/access-hold.test.ts test/held-work.test.ts src/components/AccessHoldScreen.test.tsx src/pages/__root.hold.test.tsx src/pages/__root.test.tsx src/pages/callback.after-sign-in.test.tsx src/pages/callback.test.tsx src/lib/api-client.test.ts src/locales`
Expected: PASS. `held-work.ts` references `pendingSections` and `held-answers.ts`, which Task 6 adds: `tsc` fails on them until then, the vitest runs above do not import them (dynamic imports, mocked). If you run `pnpm --filter @pp/app typecheck` here, expect only those two errors; Task 6 clears them.

- [ ] **Step 5: Commit**

```bash
git add packages/app
git commit -m "feat(app): the paused screen and the access hold behind it"
```

---

### Task 5: The offline journal holds, not fails, on a refusal

**Files:**
- Modify: `packages/app/src/lib/attempt/journal-sync.ts`, `lib/attempt/runtime.ts`
- Test: `packages/app/test/journal-sync.test.ts` (append)

**Interfaces:**
- Consumes: `holdReasonOf`, `accessHold` (Task 4).
- Produces: `SyncOutcome` gains `{ kind: "held"; type: string }`; `JournalSyncDeps.isHeld?: () => boolean`; a 403 `student_disabled` or `role_not_granted` on `POST /attempts/offline-sync` returns `held`, leaves `syncError` null and `sentThrough` as it was, keeps every event, and the next sync (after the hold is released) sends the same events; while `isHeld()` is true `syncNow` sends nothing; `runtime.ts` passes `isHeld: () => accessHold.get() !== null`.

- [ ] **Step 1: Write the failing tests** (append at the end of `test/journal-sync.test.ts`; `setup`, `Post`, `ok`, `echo`, `sentBodies`, `ApiError` are already in the file)

```ts
describe("a refusal that holds the work (student_disabled, role_not_granted)", () => {
  const refused = (type: string) => new ApiError({ type, title: "x", status: 403 })

  it.each(["student_disabled", "role_not_granted"])("a %s is held: no syncError, nothing deleted, the whole journal goes out after the next sign-in", async (type) => {
    const post = vi.fn<Post>().mockRejectedValueOnce(refused(type)).mockImplementation(echo)
    const { sync, journal, queue, status } = await setup(post)

    expect(await sync.syncNow("att-1")).toEqual({ kind: "held", type })
    expect(post).toHaveBeenCalledTimes(1)
    expect(await journal.pendingCount("att-1")).toBe(3)
    expect(await journal.getAttempt("att-1")).toMatchObject({ syncError: null, serverKnown: false })
    expect(await queue.snapshotForAttempt("att-1")).toHaveLength(1)
    expect(status.getSnapshot().failedAttemptIds).toEqual([])

    // A later sync (the sign-in released the hold) sends the very same events.
    expect(await sync.syncNow("att-1")).toMatchObject({ kind: "synced" })
    expect(sentBodies(post).map((b) => b.events.length)).toEqual([3, 3])
    expect(await journal.pendingCount("att-1")).toBe(0)
  })

  it("does not poison the 'was this ever sent' mark: the retry is still checked as a first send", async () => {
    const post = vi.fn<Post>().mockRejectedValueOnce(refused("student_disabled")).mockResolvedValueOnce(ok({ ackedThrough: 3, applied: 0 }))
    const { sync, journal } = await setup(post)

    await sync.syncNow("att-1")
    expect((await journal.getAttempt("att-1"))?.sentThrough ?? 0).toBe(0)
    expect(await sync.syncNow("att-1")).toEqual({ kind: "terminal", type: "offline_sync_ack_mismatch" })
  })

  it("another 403 (not_your_attempt) is still a final verdict", async () => {
    const post = vi.fn<Post>().mockRejectedValue(refused("not_your_attempt"))
    const { sync, journal } = await setup(post)

    expect(await sync.syncNow("att-1")).toEqual({ kind: "terminal", type: "not_your_attempt" })
    expect((await journal.getAttempt("att-1"))?.syncError).toBe("not_your_attempt")
  })

  it("while the hold is on nothing is sent at all, and sign-out cleanup keeps the work", async () => {
    const post = vi.fn<Post>(echo)
    const held = { v: true }
    const { journal } = await setup(post)
    const sync = createJournalSync({ journal, post, openQueue: () => AnswerQueue.open(), scheduler: () => Promise.resolve(), clockNow: () => AT, isOnline: () => true, currentSub: () => "sub-1", onSynced: vi.fn(), status: createSyncStatusStore(), isHeld: () => held.v })

    expect(await sync.syncNow("att-1")).toEqual({ kind: "held", type: "held" })
    await sync.syncAll()
    await purgeSyncedAttempts(journal)
    expect(post).not.toHaveBeenCalled()
    expect(await journal.pendingCount("att-1")).toBe(3)
    held.v = false
    expect(await sync.syncNow("att-1")).toMatchObject({ kind: "synced" })
  })
})
```

The "poison" test relies on the first send being a "first send of three never-sent events"; the mocked `ok({ ackedThrough: 3, applied: 0 })` processes fewer than the never-sent count, which `ackContradictsJournal` refuses (`processed < neverSent`). If the existing suite names the mismatch error differently, use the constant `ACK_MISMATCH` exported by `journal-sync.ts`.

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/app exec vitest run test/journal-sync.test.ts`
Expected: FAIL: the first new test gets `{ kind: "terminal", type: "student_disabled" }`.

- [ ] **Step 3: Implement** in `journal-sync.ts`

Add `import { holdReasonOf } from "../access-hold.js"`; add `| { kind: "held"; type: string }` to `SyncOutcome`; add to `JournalSyncDeps`:

```ts
  /**
   * True while the account is on hold (`student_disabled`, `role_not_granted`).
   * Nothing is sent meanwhile; `syncAll` after the hold is released sends it.
   */
  readonly isHeld?: () => boolean
```

Add `| { kind: "held"; type: string }` to the `Sent` union. In `send`, before the `isVerdict` branch in the `catch`:

```ts
        // The ACCOUNT is refused, not the journal: keep everything, send it
        // after the next sign-in. Never a syncError (that is permanent).
        if (error instanceof ApiError && holdReasonOf(error.problem.status, error.problem) !== null) {
          return { kind: "held", type: error.problem.type }
        }
```

In `run`, at the top of the `for (;;)` body's first statements (before reading the state) insert:

```ts
      if (deps.isHeld?.() === true) {
        return { kind: "held", type: "held" }
      }
```

and after `const sent = await send(attemptId, events, maxTries)` add (before the `terminal` branch):

```ts
      if (sent.kind === "held") {
        // The refused request was never processed: forget that it was "sent".
        // eslint-disable-next-line no-await-in-loop
        await deps.journal.update(attemptId, (s) => ({ ...s, sentThrough: state.sentThrough }))

        return sent
      }
```

`lib/attempt/runtime.ts`: `import { accessHold } from "../access-hold.js"` and add `isHeld: () => accessHold.get() !== null,` to the `createJournalSync({...})` options.

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/app exec vitest run test/journal-sync.test.ts test/attempt-runtime.test.ts test/hybrid-gateway.test.ts test/offline-journey.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/app
git commit -m "feat(app): the offline journal holds, and later sends, work the server refused for access"
```

---

### Task 6: The answer queue holds and is sent after sign-in

**Files:**
- Create: `packages/app/src/lib/held-answers.ts`
- Modify: `packages/app/src/lib/answerQueue.ts`, `packages/app/src/lib/flushController.ts`
- Test: `packages/app/test/flushController.test.ts` (append), `packages/app/test/answerQueue.test.ts` (append), `packages/app/test/held-answers.test.ts`

**Interfaces:**
- Consumes: `holdReasonOf` (Task 4), `apiFlushHttp`, `FlushController`.
- Produces: `FlushResult.outcome` gains `"held"`; `FlushController.flushSection` returns it on a 403 `student_disabled`/`role_not_granted` without retrying, without acking, without `markTerminalRejection`, with `saveState` `pending`; `AnswerQueue.pendingSections(): Promise<Array<{ attemptId; sectionId; count }>>` (queued, not terminally rejected); `drainHeldAnswers(deps?): Promise<DrainResult>` in `lib/held-answers.ts` (flushes every pending section of every attempt this phone does not hold only locally; stops at the first `held`; returns `{ sections, sent, held }`).

- [ ] **Step 1: Write the failing tests**

Append to `test/answerQueue.test.ts` (it opens a queue named per test; use the same `AnswerQueue.open(<unique name>)` pattern the file uses):

```ts
describe("pendingSections", () => {
  it("groups queued answers by attempt and section and leaves out terminal rejections", async () => {
    const queue = await AnswerQueue.open("pp-pending-sections")
    const base = { selectedChoiceIds: ["c1"], timeSpentMs: null }
    const now = new Date("2026-12-02T09:00:00.000Z")

    await queue.recordAnswer({ attemptId: "a1", sectionId: "s1", questionId: "q1", ...base }, now)
    await queue.recordAnswer({ attemptId: "a1", sectionId: "s1", questionId: "q2", ...base }, now)
    await queue.recordAnswer({ attemptId: "a1", sectionId: "s2", questionId: "q3", ...base }, now)
    await queue.recordAnswer({ attemptId: "a2", sectionId: "s9", questionId: "q9", ...base }, now)
    await queue.markTerminalRejection("a2", "q9")

    const groups = await queue.pendingSections()

    expect(groups).toEqual([
      { attemptId: "a1", sectionId: "s1", count: 2 },
      { attemptId: "a1", sectionId: "s2", count: 1 },
    ])
  })
})
```

Append to `test/flushController.test.ts` (`NOW`, `fakeScheduler`, `AnswerQueue`, `FlushController` exist there):

```ts
describe("FlushController when the account is refused", () => {
  const refusal = (type: string, status = 403) => ({ kind: "http-error" as const, status, body: { type, title: "x", status } })

  it.each(["student_disabled", "role_not_granted"])("%s: one request, answers stay queued, outcome 'held', pending state, no terminal marking", async (type) => {
    const queue = await AnswerQueue.open(`pp-flush-held-${type}`)
    await queue.recordAnswer({ attemptId: "a1", sectionId: "s1", questionId: "q1", selectedChoiceIds: ["c1"], timeSpentMs: null }, NOW)
    const patch = vi.fn().mockResolvedValue(refusal(type))
    const scheduler = fakeScheduler()
    const controller = new FlushController(queue, { patch }, scheduler.schedule)

    const result = await controller.flushSection("a1", "s1", "/attempts/a1/responses")

    expect(result).toEqual({ flushed: false, rejectedQuestionIds: [], saveState: { status: "pending", pendingCount: 1 }, outcome: "held" })
    expect(patch).toHaveBeenCalledTimes(1)
    expect(scheduler.delays).toEqual([])
    expect(await queue.snapshotForSection("a1", "s1")).toHaveLength(1)
    expect(await queue.terminalRejectionsForAttempt("a1")).toEqual([])
  })

  it("another 403 stays a terminal envelope failure, as before", async () => {
    const queue = await AnswerQueue.open("pp-flush-held-other")
    await queue.recordAnswer({ attemptId: "a1", sectionId: "s1", questionId: "q1", selectedChoiceIds: ["c1"], timeSpentMs: null }, NOW)
    const controller = new FlushController(queue, { patch: vi.fn().mockResolvedValue(refusal("not_your_attempt")) }, fakeScheduler().schedule)

    expect((await controller.flushSection("a1", "s1", "/attempts/a1/responses")).outcome).toBe("terminal-failure")
  })

  it("after the hold is lifted the very same answers are sent and acked", async () => {
    const queue = await AnswerQueue.open("pp-flush-held-then-ok")
    await queue.recordAnswer({ attemptId: "a1", sectionId: "s1", questionId: "q1", selectedChoiceIds: ["c1"], timeSpentMs: null }, NOW)
    const patch = vi.fn().mockResolvedValueOnce(refusal("student_disabled")).mockResolvedValueOnce({ kind: "ok", status: 200, body: { results: [{ questionId: "q1", status: "applied" }] } })
    const controller = new FlushController(queue, { patch }, fakeScheduler().schedule)

    expect((await controller.flushSection("a1", "s1", "/attempts/a1/responses")).outcome).toBe("held")
    expect((await controller.flushSection("a1", "s1", "/attempts/a1/responses")).saveState).toEqual({ status: "saved", pendingCount: 0 })
    expect(await queue.snapshotForSection("a1", "s1")).toEqual([])
  })
})
```

`test/held-answers.test.ts`:

```ts
import "fake-indexeddb/auto"
import { describe, expect, it, vi } from "vitest"
import { AnswerQueue } from "../src/lib/answerQueue.js"
import { drainHeldAnswers } from "../src/lib/held-answers.js"

const NOW = new Date("2026-12-02T09:00:00.000Z")
const answer = (attemptId: string, sectionId: string, questionId: string) => ({ attemptId, sectionId, questionId, selectedChoiceIds: ["c1"], timeSpentMs: null })
const applied = (...ids: string[]) => ({ kind: "ok" as const, status: 200, body: { results: ids.map((questionId) => ({ questionId, status: "applied" as const })) } })

async function seeded(name: string) {
  const queue = await AnswerQueue.open(name)

  await queue.recordAnswer(answer("remote", "s1", "q1"), NOW)
  await queue.recordAnswer(answer("remote", "s2", "q2"), NOW)
  await queue.recordAnswer(answer("local", "s1", "q3"), NOW)

  return queue
}

describe("drainHeldAnswers", () => {
  it("sends each pending section of an attempt the server knows, and leaves a phone-only attempt to the journal", async () => {
    const queue = await seeded("pp-drain-1")
    const patch = vi.fn().mockResolvedValueOnce(applied("q1")).mockResolvedValueOnce(applied("q2"))
    const result = await drainHeldAnswers({ openQueue: () => AnswerQueue.open("pp-drain-1"), http: { patch }, scheduler: () => Promise.resolve(), isLocalOnly: (id) => Promise.resolve(id === "local") })

    expect(result).toEqual({ sections: 2, sent: 2, held: false })
    expect(patch.mock.calls.map((c) => c[0])).toEqual(["/attempts/remote/responses", "/attempts/remote/responses"])
    expect((await queue.snapshotForAttempt("remote")).length).toBe(0)
    expect((await queue.snapshotForAttempt("local")).length).toBe(1)
  })

  it("stops at the first refusal and keeps everything", async () => {
    const queue = await seeded("pp-drain-2")
    const patch = vi.fn().mockResolvedValue({ kind: "http-error", status: 403, body: { type: "student_disabled", title: "x", status: 403 } })
    const result = await drainHeldAnswers({ openQueue: () => AnswerQueue.open("pp-drain-2"), http: { patch }, scheduler: () => Promise.resolve(), isLocalOnly: () => Promise.resolve(false) })

    expect(result).toEqual({ sections: 0, sent: 0, held: true })
    expect(patch).toHaveBeenCalledTimes(1)
    expect((await queue.snapshotForAttempt("remote")).length).toBe(2)
  })

  it("is a quiet no-op for an empty queue", async () => {
    const patch = vi.fn()

    expect(await drainHeldAnswers({ openQueue: () => AnswerQueue.open("pp-drain-3"), http: { patch }, scheduler: () => Promise.resolve(), isLocalOnly: () => Promise.resolve(false) })).toEqual({ sections: 0, sent: 0, held: false })
    expect(patch).not.toHaveBeenCalled()
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/app exec vitest run test/answerQueue.test.ts test/flushController.test.ts test/held-answers.test.ts`
Expected: FAIL: `queue.pendingSections is not a function`.

- [ ] **Step 3: Implement**

`answerQueue.ts`, add to the class (next to `snapshotForAttempt`):

```ts
  /**
   * Every (attempt, section) with answers still waiting to be sent, terminal
   * rejections excluded. What `drainHeldAnswers` walks after a hold is lifted.
   */
  async pendingSections(): Promise<Array<{ attemptId: string; sectionId: string; count: number }>> {
    const tx = this.db.transaction(QUEUE_STORE, "readonly")
    const all = await promisify(tx.objectStore(QUEUE_STORE).getAll() as IDBRequest<QueuedAnswer[]>)
    const groups = new Map<string, { attemptId: string; sectionId: string; count: number }>()

    for (const record of all) {
      if (!record.terminalRejection) {
        const key = `${record.attemptId}:${record.sectionId}`
        const group = groups.get(key) ?? { attemptId: record.attemptId, sectionId: record.sectionId, count: 0 }

        group.count += 1
        groups.set(key, group)
      }
    }

    return [...groups.values()].sort((a, b) => a.attemptId.localeCompare(b.attemptId) || a.sectionId.localeCompare(b.sectionId))
  }
```

(oxlint forbids `++`; `+= 1` is used.)

`flushController.ts`: `import { holdReasonOf } from "./access-hold.js"`; change `readonly outcome: "success" | "retryable-failure" | "terminal-failure"` to add `| "held"`; in `flushSection`, right after `const response = await this.http.patch(url, body)` and its `ok` branch's closing, before `const classification = ...`, insert:

```ts
      // The ACCOUNT is refused, not the answers: no retry (it would only be
      // refused again), no ack, no terminal marking. Everything stays queued
      // and `drainHeldAnswers` sends it after the next sign-in.
      if (response.kind === "http-error" && holdReasonOf(response.status, response.body) !== null) {
        return {
          flushed: false,
          rejectedQuestionIds: [],
          // eslint-disable-next-line no-await-in-loop
          saveState: await this.pendingStateFor(attemptId, sectionId),
          outcome: "held",
        }
      }
```

`lib/held-answers.ts`:

```ts
import { AnswerQueue } from "./answerQueue.js"
import { FlushController, type FlushHttp, type Scheduler } from "./flushController.js"
import { apiFlushHttp } from "./flushHttp.js"
import type { DrainResult } from "./held-work.js"

export interface DrainDeps {
  readonly openQueue: () => Promise<AnswerQueue>
  readonly http: FlushHttp
  readonly scheduler: Scheduler
  /** True for an attempt only this phone knows: the journal sync carries its answers. */
  readonly isLocalOnly: (attemptId: string) => Promise<boolean>
}

function browserDeps(): DrainDeps {
  return {
    openQueue: () => AnswerQueue.open(),
    http: apiFlushHttp,
    scheduler: (ms) => new Promise((resolve) => { setTimeout(resolve, ms) }),
    isLocalOnly: async (attemptId) => {
      const { getAttemptRuntime } = await import("./attempt/runtime.js")

      return (await getAttemptRuntime()).gateway.isLocalOnly(attemptId)
    },
  }
}

/**
 * After a hold is lifted: send every answer that was kept, section by section,
 * through the same `FlushController` the runner uses (so acks, stale answers
 * and rejections are settled exactly as in a live flush). Stops at the first
 * `held` (still refused: everything stays queued). An attempt only this phone
 * holds is skipped, its answers travel in the offline journal.
 */
export async function drainHeldAnswers(deps: DrainDeps = browserDeps()): Promise<DrainResult> {
  const queue = await deps.openQueue()

  try {
    const controller = new FlushController(queue, deps.http, deps.scheduler)
    const result = { sections: 0, sent: 0, held: false }

    for (const group of await queue.pendingSections()) {
      // eslint-disable-next-line no-await-in-loop
      if (await deps.isLocalOnly(group.attemptId)) {
        continue
      }

      // eslint-disable-next-line no-await-in-loop
      const flushed = await controller.flushSection(group.attemptId, group.sectionId, `/attempts/${group.attemptId}/responses`)

      if (flushed.outcome === "held") {
        return { ...result, held: true }
      }

      result.sections += 1
      result.sent += flushed.flushed ? group.count : 0
    }

    return result
  } finally {
    void queue.close()
  }
}
```

(`DrainResult` is declared in `held-work.ts`; `held-answers.ts` imports the type only, and `held-work.ts` imports `held-answers` dynamically, so there is no cycle.)

- [ ] **Step 4: Run to verify it passes, then the whole app suite**

Run: `pnpm --filter @pp/app exec vitest run test/answerQueue.test.ts test/flushController.test.ts test/held-answers.test.ts test/held-work.test.ts test/answer-queue-survives-401.test.ts test/lifecycleFlush.test.ts`
Expected: PASS.

Run: `pnpm --filter @pp/app typecheck && pnpm --filter @pp/app test`
Expected: PASS (the two `held-work.ts` type errors from Task 4 are gone).

- [ ] **Step 5: Commit**

```bash
git add packages/app
git commit -m "feat(app): the answer queue holds and is sent after the next sign-in"
```

---

### Task 7: Gate for this file

**Files:** none (verification).

- [ ] **Step 1: Format, lint, typecheck**

Run: `pnpm exec prettier --write packages/app packages/mcp README.md && pnpm exec oxlint packages/app packages/mcp && pnpm lint:frontend && pnpm lint:i18n && pnpm typecheck`
Expected: PASS. A new-key failure in `lint:i18n` or the locale-parity test means a key is missing in one of the six `runner.json` files: rerun the merge script of the task that owns the key.

- [ ] **Step 2: Test both packages**

Run: `pnpm --filter @pp/mcp test && pnpm --filter @pp/app test`
Expected: PASS.

- [ ] **Step 3: Check nothing was pushed**

Run: `git status --short && git log --oneline -8`
Expected: only this file's commits; tree clean.

---

## Rollout (owner-run, not part of execution)

A merge to `main` deploys production. Release after file a (its API and migration must be live first).

1. Merge file a's work first and confirm `GET /api/tests` cards carry `assigned` and `dueDate`.
2. Merge this file: the learner app ships (the service worker serves the new bundle after the next update prompt) and the MCP gateway ships inside the same image (`https://quiz.icovn.me/mcp`).
3. Reconnect the Claude connector (`claude mcp add ... quiz-admin`, or re-open it in claude.ai) and confirm `tools/list` shows 15 tools including the six new ones.
4. End to end with a **test learner and a local or dev provider**, never production with a personal account: start an offline attempt, answer, pause the learner (`update_learner` with `disabled: true`), let the phone sync: the paused screen appears, the answers are still on the device; resume; tap Try again or sign in again: "Welcome back. Your saved answers were sent." and the attempt shows the answers.
5. No new environment variable, Helm value or DNS change.

## Interfaces for later plans

- MCP: `WriteMethod`, `ApiClient.send`, `AdminTool.method` / `bodyFor`, `registry.ts` `allTools` (plans 2 and 5 add their tools to the registry), `learnerTools`.
- Learner app: `accessHold` / `useAccessHold` / `holdReasonOf` (any new learner call that can be refused for access is held automatically because it goes through `apiFetch`), `resumeHeldWork`, `retryAccess`, `drainHeldAnswers`, `AnswerQueue.pendingSections`, `groupLibrary`, `comingDue`, `dueState`, `localToday`, `formatDueDay`, `TestCard.assigned/dueDate`.
- Copy keys added to all six locales: `library.group.*`, `library.comingDue`, `library.due`, `library.wasDue`, `library.assignedWaiting`, `access.*`, `toast.accessRestored`.

## Self-review

- Spec coverage: the six MCP tools with destructive hints for unassign and disable and one-to-one endpoint mapping (Tasks 1, 2); "Assigned to you" with due dates, "Coming due", due chips that never block (3); the "Your practice is paused" screen and `role_not_granted` handling (4); the offline journal holds and sends later (5); the answer queue holds and sends later (6); "a refused sync is held and later sent" (tests in 5 and 6, plus the resume path in 4). Admin screens are file c; the server side is file a.
- Left out on purpose: the "Coming due" card is hidden when nothing is due (the prototype shows "Nothing due." only in its wide side panel, which the phone column does not have); no per-attempt "held" badge in the library (the paused screen carries the note).
- Placeholders: none. Names `WriteMethod`, `send`, `allTools`, `learnerTools`, `holdReasonOf`, `accessHold`, `resumeHeldWork`, `retryAccess`, `drainHeldAnswers`, `pendingSections`, `groupLibrary`, `dueState`, `localToday`, `formatDueDay` are spelled the same in every task that uses them.
