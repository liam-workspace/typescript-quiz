# Phase 4: Math Generation, Part 2 of 4 (Server, OpenAPI and MCP) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serve the geometry templates, "Ask again", the candidate checks and the candidate list from the quiz API, document them, and expose generation, review and import to Claude through six MCP tools.

**Architecture:** The generator stays "canonical spec first": `geometry-templates.ts` builds the spec, four choices and the solution; the wording provider only supplies sentences, and wording that loses the figure's numbers becomes a rejected candidate. The review endpoint gains `regeneration_requested` and queues a one-question replacement in the same transaction. The MCP gateway adds six tools that only map arguments onto these endpoints; it never imports `@pp/db`.

**Tech Stack:** NestJS 11, TypeScript 6 (ESM, no semicolons, double quotes, trailing commas, Prettier), Vitest 4 with Testcontainers PostgreSQL 16, Zod 4, `@modelcontextprotocol/sdk` 1.32.0. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 4, Errors and audit, Testing). Prototype: `docs/prototype/split/src/admin.js` ("Math generation" block).

**Continuation:** Part 2 of 4. Part 1 is `2026-12-02-phase-4-math-generation-a.md` (Tasks 1-5, must be committed first: it produces the verifier, migration 1020 and the repository functions this file calls). Parts 3 and 4 are `2026-12-02-phase-4-math-generation-c.md` (Tasks 11-13: admin lib, components, requests and new request) and `-d.md` (Tasks 14-17: review, make a quiz, gate, rollout). Task numbers continue across the files. The conventions table, the style rules and the environment notes of `-a` apply unchanged; the parts this file needs are repeated below.

## Environment notes

- Server and MCP vitest configs alias `@pp/common`, `@pp/db` and `@pp/db/admin` to source: no `pnpm build` is needed for tests, only before `tsc`. Server tests start PostgreSQL 16 with Testcontainers (about 70 seconds per run); MCP tests need no database.
- `pnpm install` cannot run here. No dependency is added.
- Branch `feature/admin-management` stays checked out. Commit after each task. Never push.

## Conventions assumed from plans 1, 2 and 1b part 2

| # | Assumed | Check | If different |
| --- | --- | --- | --- |
| P2-2 | A question `figure` and the `geometry` section type are accepted, stored and exported (plan 2) | `grep -n "figure" packages/common/src/interchange/test-document.ts` | Task 8's import test fails until it exists: the intended signal |
| P2-3 | `GET /api/admin/drafts/:versionId/validation` returns `{ violations: [...] }` | `grep -n "validation" docs/api/openapi.yaml` | Only Task 8's last assertion |
| P2-4 | `AuditActor` and `insertAdminAudit` from `@pp/db/admin` (plan 1, verified in its text) | `grep -n insertAdminAudit packages/db/src/admin.ts` | None |
| P2-5 | The math controller reads `claims.clientId`; an `isAdmin` test token defaults to client `quiz-admin-web` | `grep -n "clientId" packages/server/test/helpers/token.ts` | Use the default `mint()` produces in the audit expectations |
| M-1 | `packages/mcp/src/protocol/admin-tools.ts` exports `AdminTool` whose request builder is `requestFor(rawArguments: unknown): { method: "GET" \| "POST" \| "PUT" \| "PATCH" \| "DELETE"; path: string; body?: unknown }` and the array `adminTools: readonly AdminTool[]` (plan 2 generalises plan 1's `pathFor`) | `grep -n "requestFor" packages/mcp/src/protocol/admin-tools.ts` | Rename the one property `requestFor` in `math-tools.ts` and its test |
| M-2 | `createApiClient(config, bearer, fetchFn)` returns a client with `request(call: { method; path; body? })`, which throws `ApiError` carrying `.problem` (plan 1 Task 15 + plan 2) | `grep -n "request(" packages/mcp/src/api/client.ts` | Only the last test of Task 10 |

## Global Constraints

Copied from the spec, one line each:

- "Generation gains two geometry templates, 'Area of a rectangle' and 'Angles in a triangle', whose candidates carry a figure and are checked against it. The two existing templates stay."
- "Generation otherwise stays limited to the templates above."
- Violation `figure_mismatch` for the recognised prompts: area (marked answer `w x h`, written `40 cm²`) and third angle (written `70°`); generated labels and prompts must match those spellings so a generated question can be published.
- "Every admin change inserts an audit row in the same transaction, with the admin subject and the client ID." API errors keep the problem format. The MCP returns the problem type, title and violations to Claude, never tokens or stack traces.
- "MCP tools declare `readOnlyHint` or `destructiveHint`. Publish, delete, remove, archive, disable, unassign and candidate review are destructive." "`review_math_candidate` is used only when the admin asks for that decision."
- "The MCP keeps its response size guard and 256 KB request limit." The gateway only calls paths under `/api/admin/`.
- "List limits match the API's limits, and a test pins that." `docs/api/openapi.yaml` is updated with every change.
- "Uses the existing endpoints; no new rules": the additions are the review decision `regeneration_requested`, `GET /admin/math/candidates`, the `checks` on candidate detail, and 409 `quiz_exists` for a taken slug.
- Style: no semicolons, double quotes, trailing commas, 80 columns, `curly` always, no `++`, max 3 parameters per function, blank lines around `if`/`return`/`export`, comments above the line and capitalised, no nested ternary, `.js` suffix on relative imports.

## Review Focus (this file)

1. A stored spec edited after generation fails its checks, refuses approval (409), and is never imported. Task 8.
2. "Ask again" twice, on a decided candidate, or with a malformed ID is 409/404 and queues nothing; the replacement is never the problem just turned down. Task 8.
3. A provider sentence that drops the triangle's angles or the word "area" is a rejected candidate. Tasks 6, 7, 8.
4. A bad `status`, `requestId` or `cursor` on the candidate list is a 400 problem. Task 8.
5. An MCP argument that tries to change the path (`../`, `?`, a non-UUID ID), or a decision outside the three allowed, never reaches the API. Task 10.

## File structure (this file)

Server (`packages/server`): create `src/math/geometry-templates.ts`, `src/math/candidate-checks.ts`; modify `src/math/math-generation.service.ts`, `src/math/math-generation.controller.ts`, `src/admin/admin.service.ts`, `src/admin/admin.controller.ts`; tests `test/geometry-templates.test.ts`, `test/math-geometry.e2e.test.ts`, `test/math-openapi.test.ts`; modify `test/math-generation.e2e.test.ts`, `test/admin.e2e.test.ts` (audit expectations).

MCP (`packages/mcp`): create `src/protocol/math-tools.ts` and `.test.ts`; modify `src/protocol/admin-tools.ts` and `.test.ts`.

Docs: `docs/api/openapi.yaml`.

## Task overview

6. Server geometry templates (pure) and their local wording
7. Generation service: templates, replacement requests, audit actor for requests and raw views
8. Review: "Ask again", candidate checks, candidate list endpoint, math import wiring
9. OpenAPI
10. MCP tools: request, list, get, review and import math questions

---

### Task 6: Server geometry templates (pure) and their local wording

**Files:**
- Create: `packages/server/src/math/geometry-templates.ts`
- Test: `packages/server/test/geometry-templates.test.ts`

**Interfaces:**
- Consumes: Task 1 exports; `CandidatePresentation`, `GenerationCandidateInput` types from `@pp/db/admin`.
- Produces:
  - `type GeometryTemplateCode = "rectangle-area-v1" | "triangle-third-angle-v1"`; `isGeometryTemplate(code: string): code is GeometryTemplateCode`; `GEOMETRY_TEMPLATE_FAMILY: Record<GeometryTemplateCode, GeometryFamily>`
  - `interface GeometryProblem { readonly spec: MathProblemSpec; readonly choices: CandidatePresentation["choices"]; readonly solutionTex: string }`
  - `makeGeometryProblem(code: GeometryTemplateCode, seed: string, index: number): GeometryProblem`: deterministic; `spec.seed = "<seed>:<index>"`; four choices, the correct one at position `(offset + index) % 4`; 20 consecutive indices give 20 distinct problems.
  - `geometryWording(spec: MathProblemSpec): { prompt: string; explanation: string }`
  - `geometryCandidate(problem: GeometryProblem, wording: { prompt: string; explanation: string }, rawResponse: unknown): GenerationCandidateInput`: a candidate with presentation, or one with `validationErrors` when the wording fails `geometryPromptErrors`.
- Ranges: rectangle `short = 2 + n % 9`, `long = short + 1 + floor(n / 9) % 8` (so length > width, area <= 180); triangle `a = 30 + 5 * (n % 9)`, `b = 35 + 5 * (floor(n / 9) % 9)` (angles add to less than 145, third angle >= 35); `n = offset + index`, `offset` from the first two bytes of `sha256(seed)` as in the arithmetic templates.

- [ ] **Step 1: Write the failing test** (`packages/server/test/geometry-templates.test.ts`)

```ts
import {
  GEOMETRY_ANSWER_SUFFIX,
  geometryAnswer,
  isGeometryFamily,
  verifyMathProblem,
} from "@pp/common"
import { describe, expect, it } from "vitest"
import {
  geometryCandidate,
  geometryWording,
  makeGeometryProblem,
  type GeometryTemplateCode,
} from "../src/math/geometry-templates.js"

const codes: GeometryTemplateCode[] = ["rectangle-area-v1", "triangle-third-angle-v1"]
const seeds = ["a", "seed-2", "3f2504e0-4f89-41d3-9a0c-0305e82c3301"]

describe("geometry templates", () => {
  it.each(codes)("%s is deterministic for a seed and index", (code) => {
    expect(makeGeometryProblem(code, "same", 4)).toEqual(makeGeometryProblem(code, "same", 4))
    expect(makeGeometryProblem(code, "same", 4).spec.seed).toBe("same:4")
    const figures = ["a", "b", "c", "d", "e", "f"].map((s) =>
      JSON.stringify(makeGeometryProblem(code, s, 0).spec.figure),
    )

    expect(new Set(figures).size).toBeGreaterThan(1)
  })

  it.each(codes)("%s yields verified problems with one correct, correctly written choice", (code) => {
    for (const seed of seeds) {
      for (let index = 0; index < 20; index += 1) {
        const { spec, choices } = makeGeometryProblem(code, seed, index)

        expect(verifyMathProblem(spec), `${seed}:${index}`).toEqual({ valid: true, errors: [] })
        expect(isGeometryFamily(spec.family)).toBe(true)

        if (!isGeometryFamily(spec.family)) {
          continue
        }

        const right = geometryAnswer(spec.family, spec.figure)
        const suffix = GEOMETRY_ANSWER_SUFFIX[spec.family]

        expect(choices).toHaveLength(4)
        expect(choices.filter((c) => c.isCorrect).map((c) => c.label)).toEqual([`${right}${suffix}`])
        expect(new Set(choices.map((c) => c.label)).size).toBe(4)
        expect(choices.map((c) => c.isCorrect)).toEqual(
          (spec.choices ?? []).map((c) => c.isCorrect),
        )
        expect(choices.every((c) => c.labelBlocks[0]?.kind === "text")).toBe(true)
      }
    }
  })

  it.each(codes)("%s gives 20 distinct problems in one request", (code) => {
    for (const seed of seeds) {
      const keys = Array.from({ length: 20 }, (_, i) =>
        JSON.stringify(makeGeometryProblem(code, seed, i).spec.expression),
      )

      expect(new Set(keys).size).toBe(20)
    }
  })

  it("keeps the numbers in a learner-friendly range", () => {
    for (let i = 0; i < 80; i += 1) {
      const rect = makeGeometryProblem("rectangle-area-v1", "r", i).spec.figure
      const tri = makeGeometryProblem("triangle-third-angle-v1", "t", i).spec.figure

      expect(rect?.kind === "rect" && rect.w > rect.h && rect.w * rect.h <= 180).toBe(true)
      expect(tri?.kind === "triangle" && tri.a + tri.b <= 145).toBe(true)
    }
  })

  it("writes wording that names the figure's numbers", () => {
    const { spec } = makeGeometryProblem("triangle-third-angle-v1", "w", 0)
    const figure = spec.figure

    expect(geometryWording(spec).prompt).toContain(
      figure?.kind === "triangle" ? `${figure.a}° and ${figure.b}°` : "never",
    )
    expect(geometryWording(makeGeometryProblem("rectangle-area-v1", "w", 0).spec).prompt).toContain("area")
    expect(geometryWording(spec).prompt + geometryWording(spec).explanation).not.toMatch(/[<>\\]/u)
  })

  it("builds a presentation with a worked solution when the wording fits", () => {
    const problem = makeGeometryProblem("rectangle-area-v1", "p", 1)
    const candidate = geometryCandidate(problem, geometryWording(problem.spec), { ok: 1 })

    expect(candidate).toMatchObject({
      canonicalSpec: problem.spec,
      presentation: {
        promptBlocks: [{ kind: "text" }],
        solutionBlocks: [{ kind: "text" }, { kind: "math" }],
      },
    })
  })

  it("turns wording that loses the numbers into a rejected candidate", () => {
    const problem = makeGeometryProblem("triangle-third-angle-v1", "p", 1)
    const bad = geometryCandidate(
      problem,
      { prompt: "What is the third angle?", explanation: "Subtract." },
      "raw",
    )

    expect(bad).toMatchObject({
      validationErrors: ["The angles in the question text do not match the figure."],
      rawResponse: "raw",
    })
    expect(bad).not.toHaveProperty("presentation")
    expect(
      geometryCandidate(makeGeometryProblem("rectangle-area-v1", "p", 1), { prompt: "How big?", explanation: "x" }, null),
    ).toHaveProperty("validationErrors")
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/server exec vitest run test/geometry-templates.test.ts`
Expected: FAIL: `Failed to resolve import "../src/math/geometry-templates.js"`.

- [ ] **Step 3: Implement** `packages/server/src/math/geometry-templates.ts`

```ts
import { createHash } from "node:crypto"
import {
  GEOMETRY_ANSWER_SUFFIX,
  GEOMETRY_CONSTRAINTS,
  geometryAnswer,
  geometryPromptErrors,
  isGeometryFamily,
  type GeometryFamily,
  type MathAnswer,
  type MathProblemSpec,
} from "@pp/common"
import type {
  CandidatePresentation,
  GenerationCandidateInput,
} from "@pp/db/admin"

export type GeometryTemplateCode = "rectangle-area-v1" | "triangle-third-angle-v1"

export const GEOMETRY_TEMPLATE_FAMILY: Record<GeometryTemplateCode, GeometryFamily> = {
  "rectangle-area-v1": "rectangle_area",
  "triangle-third-angle-v1": "triangle_third_angle",
}

export function isGeometryTemplate(code: string): code is GeometryTemplateCode {
  return Object.hasOwn(GEOMETRY_TEMPLATE_FAMILY, code)
}

export interface GeometryProblem {
  readonly spec: MathProblemSpec
  readonly choices: CandidatePresentation["choices"]
  readonly solutionTex: string
}

interface Wording {
  readonly prompt: string
  readonly explanation: string
}

const integer = (value: number) => ({ kind: "integer" as const, value })
const answerOf = (n: number): MathAnswer => ({
  kind: "integer",
  numerator: n,
  denominator: 1,
})

// Three distinct wrong answers: plausible slips first, then neighbours.
function distractors(correct: number, slips: number[], max: number): number[] {
  const neighbours = Array.from(
    { length: 40 },
    (_, i) => correct + (i % 2 === 0 ? 1 : -1) * (Math.floor(i / 2) + 1),
  )
  const seen = new Set([correct])
  const picked: number[] = []

  for (const value of [...slips, ...neighbours]) {
    if (value > 0 && value <= max && !seen.has(value)) {
      seen.add(value)
      picked.push(value)

      if (picked.length === 3) {
        return picked
      }
    }
  }

  throw new Error("constraints allow fewer than three distractors")
}

export function makeGeometryProblem(
  code: GeometryTemplateCode,
  seed: string,
  index: number,
): GeometryProblem {
  const offset = createHash("sha256").update(seed).digest().readUInt16BE(0)
  const n = offset + index
  const family = GEOMETRY_TEMPLATE_FAMILY[code]
  const constraints = GEOMETRY_CONSTRAINTS[family]
  let figure: MathProblemSpec["figure"] = undefined
  let expression: MathProblemSpec["expression"] = integer(0)
  let slips: number[] = []
  let solutionTex = ""

  if (family === "rectangle_area") {
    const width = 2 + (n % 9)
    // The length is always the longer side, so the figure is wider than tall.
    const length = width + 1 + (Math.floor(n / 9) % 8)

    figure = { kind: "rect", w: length, h: width }
    expression = { kind: "multiply", left: integer(length), right: integer(width) }
    slips = [2 * (length + width), length + width, length * width + length]
    solutionTex = `${length} \\times ${width} = ${length * width}`
  } else {
    const a = 30 + 5 * (n % 9)
    const b = 35 + 5 * (Math.floor(n / 9) % 9)
    const third = 180 - a - b

    figure = { kind: "triangle", a, b }
    expression = {
      kind: "subtract",
      left: { kind: "subtract", left: integer(180), right: integer(a) },
      right: integer(b),
    }
    slips = [180 - a, 180 - b, third + 10, third - 10, a + b]
    solutionTex = `180 - ${a} - ${b} = ${third}`
  }

  const correct = geometryAnswer(family, figure)
  const values = [correct, ...distractors(correct, slips, constraints.max)]
  const correctIndex = n % 4
  // Rotate so the correct answer lands on a different letter per problem.
  const ordered = Array.from(
    { length: 4 },
    (_, position) => values[(position - correctIndex + 4) % 4],
  )
  const suffix = GEOMETRY_ANSWER_SUFFIX[family]
  const spec: MathProblemSpec = {
    family,
    seed: `${seed}:${index}`,
    variables: {},
    expression,
    answer: answerOf(correct),
    constraints,
    figure,
    choices: ordered.map((value) => ({
      answer: answerOf(value),
      isCorrect: value === correct,
    })),
  }

  return {
    spec,
    solutionTex,
    choices: ordered.map((value) => ({
      label: `${value}${suffix}`,
      labelBlocks: [{ kind: "text" as const, value: `${value}${suffix}` }],
      isCorrect: value === correct,
    })),
  }
}

/** The offline wording provider's sentences for a geometry spec. */
export function geometryWording(spec: MathProblemSpec): Wording {
  const { figure } = spec

  if (spec.family === "rectangle_area" && figure?.kind === "rect") {
    return {
      prompt: "What is the area of this rectangle?",
      explanation:
        "Area is length times width. The answer is in square centimetres.",
    }
  }

  if (spec.family === "triangle_third_angle" && figure?.kind === "triangle") {
    return {
      prompt: `Two angles of this triangle are ${figure.a}° and ${figure.b}°. What is the third angle?`,
      explanation:
        "The three angles of a triangle add up to 180°. Subtract the two known angles from 180°.",
    }
  }

  throw new Error("not a geometry problem")
}

/**
 * Turns the provider's sentences into a candidate. The figure, answer and
 * choices come from the spec alone; only the sentences are the provider's,
 * and they must still say what the figure shows.
 */
export function geometryCandidate(
  problem: GeometryProblem,
  wording: Wording,
  rawResponse: unknown,
): GenerationCandidateInput {
  const { spec } = problem
  const errors = isGeometryFamily(spec.family)
    ? geometryPromptErrors(spec.family, spec.figure, wording.prompt)
    : ["not a geometry problem"]

  if (errors.length > 0) {
    return { canonicalSpec: spec, validationErrors: errors, rawResponse }
  }

  return {
    canonicalSpec: spec,
    rawResponse,
    presentation: {
      promptBlocks: [{ kind: "text", value: wording.prompt }],
      solutionBlocks: [
        { kind: "text", value: wording.explanation },
        { kind: "math", tex: problem.solutionTex, display: false },
      ],
      choices: problem.choices,
    },
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/server exec vitest run test/geometry-templates.test.ts`
Expected: PASS. Mutation check, once, then revert: change `n % 9` to `n % 4` in the rectangle branch; the "20 distinct problems" test must fail.

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/math/geometry-templates.ts packages/server/test/geometry-templates.test.ts
git commit -m "feat(server): rectangle-area and triangle-third-angle generator templates"
```

---

### Task 7: Generation service: templates, replacement requests, audit actor for requests and raw views

**Files:**
- Modify: `packages/server/src/math/math-generation.service.ts`, `packages/server/src/math/math-generation.controller.ts`
- Modify (expectations): `packages/server/test/math-generation.e2e.test.ts`
- Test: `packages/server/test/math-geometry.e2e.test.ts` (create)

**Interfaces:**
- Consumes: Task 3 to 4 repository functions; Task 6 module; plan 1's `insertAdminAudit`, `AuditActor`.
- Produces:
  - `POST /api/admin/math/generation-requests` accepts `templateCode` in `fraction-addition-v1 | percentage-of-quantity-v1 | rectangle-area-v1 | triangle-third-angle-v1`. `replacesCandidateId` is NOT accepted from clients (400). The worker also reads `replacesCandidateId` from stored parameters.
  - A request with `replacesCandidateId` generates its problems with a skip: from `index` upward until `isMathProblemTaken` is false (at most 200 steps), so a replacement is never a problem the queue already holds.
  - Audit rows `math_generation_requested` and `math_candidate_raw_viewed` now go through `insertAdminAudit` (metadata gains `clientId`; the first also records `{ templateCode, count }`).
  - `MathGenerationService.createRequest(body: unknown, actor: AuditActor)`, `detail(id, query, actor: AuditActor)` (the third argument changes from the subject string).
  - `templateWordingProvider.enrich` answers geometry specs through `geometryWording`.

- [ ] **Step 1: Write the failing e2e test** (`packages/server/test/math-geometry.e2e.test.ts`; Tasks 7 and 8 both append to it, and the import test must stay last, see the note in Task 8)

```ts
import type { PgPool } from "@liam-workspace/node-postgres"
import type { CandidateDetail } from "@pp/db/admin"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { createTestApp, type TestApp } from "./helpers/app.js"

const base = "/api/admin/math"
const requests = `${base}/generation-requests`
const brief = {
  level: "primary-step-1",
  objectiveTags: ["shapes"],
  language: "en",
  difficulty: "introductory",
  solutionPolicy: "after_test",
}
const SUBJECT = "geo-admin"

describe("geometry generation, review and import", () => {
  let app: TestApp | undefined = undefined
  let admin = ""
  const ready = (): TestApp => {
    if (!app) {
      throw new Error("Test app failed to initialize")
    }

    return app
  }
  const server = () => ready().http.getHttpServer() as App
  const pool = () => ready().get<PgPool>(REQUEST_POOL)

  beforeAll(async () => {
    app = await createTestApp()
    admin = `Bearer ${await app.mint({ sub: SUBJECT, email: "geo@example.org", isAdmin: true })}`
  })
  beforeEach(async () => {
    await pool().query(`DELETE FROM ai_generation_candidate c WHERE NOT EXISTS
      (SELECT FROM question_math qm WHERE qm.source_candidate_id = c.id)`)
    await pool().query(`DELETE FROM ai_generation_request r WHERE NOT EXISTS
      (SELECT FROM ai_generation_candidate c WHERE c.request_id = r.id)`)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })
  afterAll(async () => {
    await app?.close()
  })

  async function queue(templateCode: string, count = 3) {
    const result = await request(server())
      .post(requests)
      .set("Authorization", admin)
      .send({ templateCode, count, curriculumBrief: brief })
      .expect(202)

    return result.body as { requestId: string; candidatesUrl: string }
  }
  function candidates(url: string, count: number) {
    return vi.waitFor(
      async () => {
        const result = await request(server()).get(url).set("Authorization", admin).expect(200)
        const rows = result.body as CandidateDetail[]
        expect(rows).toHaveLength(count)

        return rows
      },
      { timeout: 8000 },
    )
  }

  it.each([
    ["rectangle-area-v1", "rectangle_area", "rect", "What is the area of this rectangle?"],
    ["triangle-third-angle-v1", "triangle_third_angle", "triangle", "What is the third angle?"],
  ])("%s candidates carry a verified figure, four choices and a worked solution", async (code, family, kind, ask) => {
    const receipt = await queue(code)
    const rows = await candidates(receipt.candidatesUrl, 3)

    for (const row of rows) {
      expect(row).toMatchObject({ status: "in_review", family, figure: { kind }, validation: { valid: true } })
      expect(row.choices).toHaveLength(4)
      expect(row.choices?.filter((c) => c.isCorrect)).toHaveLength(1)
      expect(row.solutionBlocks?.map((b) => b.kind)).toEqual(["text", "math"])
      expect(JSON.stringify(row.promptBlocks)).toContain(ask)
    }
  })

  it("leaves the arithmetic templates unchanged: no figure, four choices", async () => {
    const receipt = await queue("fraction-addition-v1", 2)
    const rows = await candidates(receipt.candidatesUrl, 2)

    for (const row of rows) {
      expect(row).toMatchObject({ family: "fraction_addition", figure: null, status: "in_review" })
      expect(row.choices).toHaveLength(4)
    }
  })

  it("refuses a client-supplied replacement target and unknown templates", async () => {
    const body = { templateCode: "rectangle-area-v1", count: 1, curriculumBrief: brief }

    await request(server()).post(requests).set("Authorization", admin)
      .send({ ...body, replacesCandidateId: "00000000-0000-4000-8000-000000000000" }).expect(400)
    await request(server()).post(requests).set("Authorization", admin)
      .send({ ...body, templateCode: "circle-area-v1" }).expect(400)
  })

  it("audits the request with the client ID, and a rejected wording never reaches review", async () => {
    const receipt = await queue("rectangle-area-v1", 1)
    await candidates(receipt.candidatesUrl, 1)
    const audit = await pool().query(
      "SELECT admin_subject, metadata FROM admin_audit_log WHERE action='math_generation_requested' AND resource_id=$1",
      [receipt.requestId],
    )

    expect(audit.rows).toEqual([
      { admin_subject: SUBJECT, metadata: { templateCode: "rectangle-area-v1", count: 1, clientId: "quiz-admin-web" } },
    ])
  })
})
```

The "rejected wording" half of Review Focus 3 is pinned in Task 6's unit test (`geometryCandidate` returns `validationErrors`) and here by Task 8's check test; this test only needs the audit expectation.

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/server exec vitest run test/math-geometry.e2e.test.ts`
Expected: FAIL: `templateCode` `rectangle-area-v1` returns 400 (`invalid_math_request`).

- [ ] **Step 3: Implement** in `math-generation.service.ts`

Imports (replace the `@pp/common` and `@pp/db/admin` import blocks):

```ts
import {
  adminPaginationSchema,
  isGeometryFamily,
  verifyMathProblem,
  type ContentBlock,
  type MathAnswer,
  type MathProblemSpec,
} from "@pp/common"
import {
  claimQueuedGenerationRequest,
  completeGenerationRequest,
  createGenerationRequest,
  insertAdminAudit,
  isMathProblemTaken,
  listCandidates,
  listGenerationRequests,
  loadCandidateDetail,
  renewGenerationClaim,
  type AuditActor,
  type CandidateDetail,
  type GenerationCandidateInput,
  type GenerationClaim,
} from "@pp/db/admin"
```

and below the existing imports:

```ts
import {
  geometryCandidate,
  geometryWording,
  isGeometryTemplate,
  makeGeometryProblem,
  type GeometryProblem,
} from "./geometry-templates.js"
```

Schemas and types: replace `batchSchema` and the two type aliases:

```ts
const TEMPLATE_CODES = [
  "fraction-addition-v1",
  "percentage-of-quantity-v1",
  "rectangle-area-v1",
  "triangle-third-angle-v1",
] as const
const batchSchema = z.strictObject({
  templateCode: z.enum(TEMPLATE_CODES),
  count: z.number().int().min(1).max(20),
  curriculumBrief: briefSchema,
  // Set only by "Ask again"; clients may not send it.
  replacesCandidateId: z.uuid().optional(),
})
const requestSchema = batchSchema.omit({ replacesCandidateId: true })
const TEMPLATE_FAMILY: Record<
  (typeof TEMPLATE_CODES)[number],
  MathProblemSpec["family"]
> = {
  "fraction-addition-v1": "fraction_addition",
  "percentage-of-quantity-v1": "percentage_of_quantity",
  "rectangle-area-v1": "rectangle_area",
  "triangle-third-angle-v1": "triangle_third_angle",
}
const REPLACEMENT_SEARCH_LIMIT = 200
type Brief = z.infer<typeof briefSchema>
type Batch = z.infer<typeof batchSchema>
type TemplateCode = Batch["templateCode"]
type ArithmeticTemplateCode = Exclude<
  TemplateCode,
  "rectangle-area-v1" | "triangle-third-angle-v1"
>
type Problem = ReturnType<typeof makeProblem> | GeometryProblem
```

Local provider (replace the `enrich` body):

```ts
  enrich(_brief, spec) {
    if (isGeometryFamily(spec.family)) {
      return Promise.resolve(geometryWording(spec))
    }

    return Promise.resolve(
      spec.family === "fraction_addition"
        ? {
            prompt: "Add the fractions.",
            explanation: "Keep the denominator and add the numerators.",
          }
        : {
            prompt: "Find the percentage of the given quantity.",
            explanation:
              "Multiply the quantity by the percentage divided by one hundred.",
          },
    )
  },
```

`makeProblem(code: ArithmeticTemplateCode, seed: string, index: number)`: change only the `code` parameter type. In `enrichCandidate`, change the parameter to `problem: Problem` and restructure the head and the tail:

```ts
  const { spec } = problem
  leaseSignal.throwIfAborted()
```

(remove the old `const { spec, exprTex, choices } = problem`), and after the `if (!parsed.success) {...}` block insert

```ts
  if ("solutionTex" in problem) {
    return geometryCandidate(problem, parsed.data, rawResponse)
  }

  const { exprTex, choices } = problem
```

(the remaining arithmetic code is unchanged).

Worker: add a helper method to the class and use it in `generate`:

```ts
  private async problemFor(batch: Batch, seed: string, index: number): Promise<Problem> {
    const build = (position: number): Problem =>
      isGeometryTemplate(batch.templateCode)
        ? makeGeometryProblem(batch.templateCode, seed, position)
        : makeProblem(batch.templateCode, seed, position)

    if (!batch.replacesCandidateId) {
      return build(index)
    }

    // A replacement must be a different problem from every one already held.
    for (let step = 0; step < REPLACEMENT_SEARCH_LIMIT; step += 1) {
      const problem = build(index + step)

      // eslint-disable-next-line no-await-in-loop -- Probe candidates in order.
      if (!(await isMathProblemTaken(this.jobs, problem.spec))) {
        return problem
      }
    }

    // Everything nearby is taken: let the duplicate rule reject it visibly.
    return build(index)
  }
```

In `generate`, replace `makeProblem(batch.templateCode, request.seed, index)` with `await this.problemFor(batch, request.seed, index)` (the argument is passed to `enrichCandidate`; keep its eslint comment).

`createRequest`:

```ts
  async createRequest(body: unknown, actor: AuditActor) {
    const batch = parse(requestSchema, body)
    const request = await withTransaction(this.pool, async (tx) => {
      const template = await tx.query<{ id: string }>(
        `INSERT INTO math_problem_template (name,version,family) VALUES ($1,'1',$2)
        ON CONFLICT (name,version) DO UPDATE SET name=EXCLUDED.name RETURNING id`,
        [batch.templateCode, TEMPLATE_FAMILY[batch.templateCode]],
      )
      const job = await createGenerationRequest(tx, {
        templateId: template.rows[0].id,
        parameters: batch,
        provider: this.adapter.provider,
        model: this.adapter.model,
        promptTemplateVersion: "1",
        seed: randomUUID(),
      })
      await insertAdminAudit(tx, actor, {
        action: "math_generation_requested",
        resourceType: "math_generation_request",
        resourceId: job.id,
        metadata: { templateCode: batch.templateCode, count: batch.count },
      })

      return job
    })
    this.wakeWorker()

    return {
      requestId: request.id,
      status: "queued" as const,
      candidatesUrl: `/api/admin/math/generation-requests/${request.id}/candidates`,
    }
  }
```

`detail` (replace the audit write; the third parameter becomes the actor):

```ts
  async detail(id: string, query: unknown, actor: AuditActor) {
    const { includeAudit } = parse(detailQuerySchema, query)
    const audit = includeAudit === "true"
    const candidate =
      z.uuid().safeParse(id).success &&
      (await loadCandidateDetail(this.pool, id, { includeAudit: audit }))

    if (!candidate) {
      throw missing()
    }

    if (audit) {
      await insertAdminAudit(this.pool, actor, {
        action: "math_candidate_raw_viewed",
        resourceType: "math_candidate",
        resourceId: id,
      })
    }

    return candidate
  }
```

Remove the now-unused `createHash`-free imports only if `tsc` reports them (the file still uses `createHash` in `makeProblem`). Task 8 adds checks to this return value.

Controller (`math-generation.controller.ts`): add

```ts
import type { AuditActor } from "@pp/db/admin"

function actorOf(request: AdminRequest): AuditActor {
  return { subject: request.claims.sub, clientId: request.claims.clientId }
}
```

(If plan 3's `src/admin/actor.ts` already exists, import `actorOf` from `../admin/actor.js` instead of defining it, and keep the local `AdminRequest` interface.)

and pass `actorOf(request)` in `create` and `detail`; `review` is changed in Task 8, so for now keep `request.claims.sub` there.

- [ ] **Step 4: Fix the existing expectations that now carry the client ID**

In `packages/server/test/math-generation.e2e.test.ts`, the raw-view test ends with `metadata: {}`; change that one expectation to:

```ts
        metadata: { clientId: "quiz-admin-web" },
```

(An `isAdmin` token defaults to client `quiz-admin-web`, P2-5. If the helper in this repo mints another default, use what `mint()` produces: print it once with `console.log` in the test and remove the line.)

- [ ] **Step 5: Run to verify**

Run: `pnpm --filter @pp/server exec vitest run test/math-geometry.e2e.test.ts test/math-generation.e2e.test.ts test/geometry-templates.test.ts`
Expected: PASS. Then `pnpm build && pnpm --filter @pp/server exec tsc --noEmit` Expected: no errors (the `Problem` union and `makeProblem` parameter type are the likely places for one).

- [ ] **Step 6: Commit**

```bash
git add packages/server/src/math packages/server/test
git commit -m "feat(server): geometry templates in generation; audit with client ID; replacement search"
```

---

### Task 8: Review: "Ask again", candidate checks, candidate list endpoint, math import wiring

**Files:**
- Create: `packages/server/src/math/candidate-checks.ts`
- Modify: `packages/server/src/math/math-generation.service.ts`, `math-generation.controller.ts`, `packages/server/src/admin/admin.service.ts`, `admin.controller.ts`
- Modify (expectations): `packages/server/test/math-generation.e2e.test.ts`, `packages/server/test/admin.e2e.test.ts`
- Test: `packages/server/test/math-geometry.e2e.test.ts` (append; the import test goes LAST in the file, see Step 1)

**Interfaces:**
- Consumes: Tasks 3 to 7; `blocksCanBeShown`, `MathImportQuizExistsError` (Task 5).
- Produces (HTTP, all under `/api/admin/math`, admin guard as today):
  - `PATCH /candidates/:id/review` body `{ decision: "approved" | "rejected" | "regeneration_requested", reason? }`. `regeneration_requested` ("Ask again") needs status `in_review`; in one transaction it sets the status, queues a replacement request (Task 4), writes two audit rows (`math_candidate_reviewed`, and `math_generation_requested` with `{ replacesCandidateId }`), then wakes the worker. 409 `invalid_candidate_transition` otherwise. The response is the candidate detail.
  - `GET /candidates?status&requestId&unimported&limit&cursor` -> `{ items: CandidateSummary[], nextCursor }`; 400 `invalid_math_request` for an unknown status, a non-UUID `requestId`, an unknown query key, or a bad cursor.
  - Candidate detail (and the review response) gains `checks: CandidateCheck[]`, recomputed on every read: `{ id: "answer" | "choices" | "wording" | "formulas" | "figure"; label: string; passed: boolean }` with labels `Answer recomputed`, `Exactly one correct choice`, `Wording matches the pattern`, `Formulas can be shown`, and (geometry only) `Figure matches the numbers`.
  - `POST /math/imports`: `409 quiz_exists` ("A quiz with this title already exists.") for a taken slug; audit through `insertAdminAudit` with the client ID.
  - Service signatures: `review(id: string, body: unknown, actor: AuditActor)`, `candidatePage(query: unknown)`; `AdminService.importApprovedMathCandidates(body: unknown, actor: AuditActor)`.

- [ ] **Step 1: Write the failing tests** (append inside the `describe` of `math-geometry.e2e.test.ts`; add `import * as generationRepository from "@pp/db/admin"` at the top). The import test must be the LAST `it` in the file: it leaves approved, imported candidates behind (their hashes stay owned), and a later test could draw the same problem and see a duplicate.

```ts
  function review(id: string, decision: string, reason?: string) {
    return request(server()).patch(`${base}/candidates/${id}/review`).set("Authorization", admin).send({ decision, reason })
  }
  const detail = (id: string) =>
    request(server()).get(`${base}/candidates/${id}`).set("Authorization", admin)
  const list = (query: Record<string, string>) =>
    request(server()).get(`${base}/candidates`).query(query).set("Authorization", admin)

  it("lists candidates across requests by status with a stable cursor", async () => {
    const first = await queue("rectangle-area-v1", 2)
    const second = await queue("triangle-third-angle-v1", 2)
    await candidates(first.candidatesUrl, 2)
    await candidates(second.candidatesUrl, 2)

    const page1 = await list({ status: "in_review", limit: "3" }).expect(200)
    const page2 = await list({ status: "in_review", limit: "3", cursor: page1.body.nextCursor }).expect(200)
    const ids = [...page1.body.items, ...page2.body.items].map((c: { id: string }) => c.id)

    expect(page1.body.items).toHaveLength(3)
    expect(page2.body.items).toHaveLength(1)
    expect(new Set(ids).size).toBe(4)
    expect((await list({ requestId: second.requestId }).expect(200)).body.items).toHaveLength(2)
    expect((await list({ status: "approved", unimported: "true" }).expect(200)).body.items).toEqual([])
  })

  it.each([
    { status: "done" },
    { requestId: "nope" },
    { cursor: "nope" },
    { surprise: "1" },
    { unimported: "yes" },
  ])("refuses the candidate list query %j with a problem", async (query) => {
    const res = await list(query).expect(400)

    expect(res.headers["content-type"]).toMatch(/^application\/problem\+json/u)
    expect(res.body).toMatchObject({ type: "invalid_math_request" })
  })

  it("shows the five checks, and a tampered figure fails them and blocks approval", async () => {
    const receipt = await queue("triangle-third-angle-v1", 1)
    const [row] = await candidates(receipt.candidatesUrl, 1)
    const clean = await detail(row.id).expect(200)

    expect(clean.body.checks).toEqual([
      { id: "answer", label: "Answer recomputed", passed: true },
      { id: "choices", label: "Exactly one correct choice", passed: true },
      { id: "wording", label: "Wording matches the pattern", passed: true },
      { id: "formulas", label: "Formulas can be shown", passed: true },
      { id: "figure", label: "Figure matches the numbers", passed: true },
    ])

    await pool().query(
      "UPDATE ai_generation_candidate SET canonical_spec = jsonb_set(canonical_spec, '{figure,a}', '31') WHERE id=$1",
      [row.id],
    )
    const bad = await detail(row.id).expect(200)

    expect(bad.body.checks.filter((c: { passed: boolean }) => !c.passed).map((c: { id: string }) => c.id)).toEqual(["answer", "choices", "wording", "figure"])
    await review(row.id, "approved").expect(409)
    await review(row.id, "rejected", "Figure was edited").expect(200)
  })

  it("reports a failed wording check on a candidate whose prompt lost the angles", async () => {
    const receipt = await queue("triangle-third-angle-v1", 1)
    const [row] = await candidates(receipt.candidatesUrl, 1)
    await pool().query(
      `UPDATE ai_generation_candidate SET prompt_blocks = '[{"kind":"text","value":"What is the third angle?"}]'::jsonb WHERE id=$1`,
      [row.id],
    )

    const res = await detail(row.id).expect(200)

    expect(res.body.checks.find((c: { id: string }) => c.id === "wording")).toMatchObject({ passed: false })
    expect(res.body.checks.find((c: { id: string }) => c.id === "figure")).toMatchObject({ passed: false })
  })

  it("asks again: replaces the candidate with a different problem, audited, once", async () => {
    const receipt = await queue("rectangle-area-v1", 1)
    const [original] = await candidates(receipt.candidatesUrl, 1)
    const detailBefore = (await detail(original.id).expect(200)).body as CandidateDetail
    const create = generationRepository.createReplacementGenerationRequest
    // Force the replacement onto the SAME random draw, so only the skip can save it.
    vi.spyOn(generationRepository, "createReplacementGenerationRequest").mockImplementationOnce(
      async (tx, id) => {
        const made = await create(tx, id)
        await tx.query("UPDATE ai_generation_request SET seed=$2 WHERE id=$1", [made?.id, detailBefore.provenance.seed])

        return made
      },
    )

    const res = await review(original.id, "regeneration_requested", "Too easy").expect(200)

    expect(res.body).toMatchObject({ status: "regeneration_requested", reviewReason: "Too easy" })
    const replacement = await vi.waitFor(
      async () => {
        const found = await list({ status: "in_review" }).expect(200)
        expect(found.body.items).toHaveLength(1)

        return found.body.items[0] as CandidateDetail
      },
      { timeout: 8000 },
    )

    expect(replacement.id).not.toBe(original.id)
    expect(replacement.contentHash).not.toBe(original.contentHash)
    expect(replacement.requestId).not.toBe(original.requestId)
    const params = await pool().query("SELECT parameters FROM ai_generation_request WHERE id=$1", [replacement.requestId])

    expect(params.rows[0].parameters).toMatchObject({ count: 1, replacesCandidateId: original.id })
    const audit = (action: string, id: string) =>
      pool().query(
        "SELECT admin_subject, resource_type, metadata FROM admin_audit_log WHERE action=$1 AND resource_id=$2",
        [action, id],
      )

    // Both rows share one transaction timestamp, so each is read by its own key.
    expect((await audit("math_candidate_reviewed", original.id)).rows).toEqual([
      { admin_subject: SUBJECT, resource_type: "math_candidate", metadata: { decision: "regeneration_requested", reason: "Too easy", clientId: "quiz-admin-web" } },
    ])
    expect((await audit("math_generation_requested", replacement.requestId)).rows).toEqual([
      { admin_subject: SUBJECT, resource_type: "math_generation_request", metadata: { replacesCandidateId: original.id, clientId: "quiz-admin-web" } },
    ])
    await review(original.id, "regeneration_requested").expect(409)
    await review(original.id, "approved").expect(409)
    await review("not-a-uuid", "regeneration_requested").expect(404)
  })

  it("does not ask again on a candidate that is already decided", async () => {
    const receipt = await queue("rectangle-area-v1", 1)
    const [row] = await candidates(receipt.candidatesUrl, 1)
    await review(row.id, "approved").expect(200)

    await review(row.id, "regeneration_requested").expect(409)
    expect((await pool().query("SELECT count(*)::int AS n FROM ai_generation_request WHERE parameters ? 'replacesCandidateId'")).rows[0].n).toBe(0)
  })

  it("imports approved geometry into a locked, publishable geometry draft (keep this test last)", async () => {
    const receipt = await queue("rectangle-area-v1", 4)
    const all = await candidates(receipt.candidatesUrl, 4)

    for (const row of all) {
      await review(row.id, "approved").expect(200)
    }

    const rows = all.slice(0, 2)
    const body = { candidateIds: rows.map((r) => r.id), title: "Shape Practice", slug: "shape-practice", durationSeconds: 600, level: "primary-step-1" }
    const res = await request(server()).post(`${base}/imports`).set("Authorization", admin).send(body).expect(201)
    const imported = await pool().query(
      "SELECT s.type, q.figure, m.solution_blocks FROM test_section s JOIN question_group g ON g.test_section_id=s.id JOIN question q ON q.question_group_id=g.id JOIN question_math m ON m.question_id=q.id WHERE s.test_version_id=$1 ORDER BY q.ordinal",
      [res.body.versionId],
    )

    expect(imported.rows.map((r) => r.type)).toEqual(["geometry", "geometry"])
    expect(imported.rows.map((r) => r.figure.kind)).toEqual(["rect", "rect"])
    expect(imported.rows[0].solution_blocks).toHaveLength(2)
    expect((await pool().query("SELECT metadata FROM admin_audit_log WHERE action='math_candidates_imported' AND resource_id=$1", [res.body.versionId])).rows).toEqual([
      { metadata: { candidateIds: body.candidateIds, clientId: "quiz-admin-web" } },
    ])
    // Two other approved candidates, the same slug: refused before anything is written.
    const taken = await request(server())
      .post(`${base}/imports`)
      .set("Authorization", admin)
      .send({ ...body, candidateIds: all.slice(2).map((r) => r.id) })
      .expect(409)

    expect(taken.body).toMatchObject({ type: "quiz_exists", title: "A quiz with this title already exists." })
    // Publication checks (plan 2) agree with the generated labels and prompts.
    const validation = await request(server())
      .get(`/api/admin/drafts/${res.body.versionId}/validation`)
      .set("Authorization", admin)
      .expect(200)

    expect(validation.body.violations).toEqual([])
  })
```

The math import route is `POST /api/admin/math/imports` (served by `AdminController`, `math/imports`), under the same `/api/admin/math` base used above.

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/server exec vitest run test/math-geometry.e2e.test.ts`
Expected: FAIL: `GET /candidates` is 404 and `regeneration_requested` is a 400.

- [ ] **Step 3: Implement the checks** (`packages/server/src/math/candidate-checks.ts`)

```ts
import {
  geometryPromptErrors,
  isGeometryFamily,
  verifyMathProblem,
  type ContentBlock,
} from "@pp/common"
import { blocksCanBeShown, type CandidateDetail } from "@pp/db/admin"

export interface CandidateCheck {
  readonly id: "answer" | "choices" | "wording" | "formulas" | "figure"
  readonly label: string
  readonly passed: boolean
}

type Checked = Pick<
  CandidateDetail,
  "canonicalSpec" | "validation" | "promptBlocks" | "choices" | "solutionBlocks"
>

const textOf = (blocks: ContentBlock[] | null) =>
  (blocks ?? []).map((b) => (b.kind === "text" ? b.value : "")).join(" ")

// The stored wording is checked again on every read, not trusted from generation.
function geometryWordingFits(c: Checked): boolean {
  const spec = c.canonicalSpec

  if (!spec || !isGeometryFamily(spec.family)) {
    return true
  }

  try {
    return (
      geometryPromptErrors(spec.family, spec.figure, textOf(c.promptBlocks))
        .length === 0
    )
  } catch {
    return false
  }
}

export function candidateChecks(c: Checked): CandidateCheck[] {
  const spec = c.canonicalSpec
  const answer = spec !== null && verifyMathProblem({ ...spec, choices: undefined }).valid
  const choices =
    spec !== null &&
    c.choices !== null &&
    c.choices.filter((choice) => choice.isCorrect).length === 1 &&
    verifyMathProblem(spec).valid
  const source = c.validation?.source
  const wording =
    c.validation !== null &&
    source !== "presentation" &&
    source !== "provider" &&
    geometryWordingFits(c)
  const formulas =
    c.promptBlocks !== null &&
    c.choices !== null &&
    c.solutionBlocks !== null &&
    [c.promptBlocks, ...c.choices.map((x) => x.labelBlocks), c.solutionBlocks].every(
      (blocks) => blocksCanBeShown(blocks),
    )
  const checks: CandidateCheck[] = [
    { id: "answer", label: "Answer recomputed", passed: answer },
    { id: "choices", label: "Exactly one correct choice", passed: choices },
    { id: "wording", label: "Wording matches the pattern", passed: wording },
    { id: "formulas", label: "Formulas can be shown", passed: formulas },
  ]

  if (spec !== null && isGeometryFamily(spec.family)) {
    checks.push({
      id: "figure",
      label: "Figure matches the numbers",
      passed: answer && geometryWordingFits(c),
    })
  }

  return checks
}
```

- [ ] **Step 4: Implement the service and controller**

`math-generation.service.ts`: import `createReplacementGenerationRequest`, `listCandidatePage`, and `type CandidateStatus` from `@pp/db/admin`, `InvalidCursorError` is thrown by the repository; add `import { candidateChecks } from "./candidate-checks.js"`. Schemas:

```ts
const candidateStatuses = [
  "draft",
  "in_review",
  "approved",
  "rejected",
  "regeneration_requested",
] as const
const candidatePageSchema = z.strictObject({
  limit: pageSchema.shape.limit,
  cursor: pageSchema.shape.cursor,
  status: z.enum(candidateStatuses).optional(),
  requestId: z.uuid().optional(),
  unimported: z.enum(["true", "false"]).optional(),
})
const reviewSchema = z.strictObject({
  decision: z.enum(["approved", "rejected", "regeneration_requested"]),
  reason: z.string().trim().min(1).max(2000).refine(databaseText).optional(),
})
```

(`reviewSchema` replaces the existing one; `candidatePageSchema` goes after `pageSchema`.) Helper above the class:

```ts
type ReviewRow = Pick<CandidateDetail, "status" | "validation" | "canonicalSpec"> & {
  ownsContent: boolean
}

function canReview(decision: z.infer<typeof reviewSchema>["decision"], row: ReviewRow) {
  if (decision === "rejected") {
    return row.status === "in_review" || row.status === "draft"
  }

  if (row.status !== "in_review") {
    return false
  }

  return (
    decision === "regeneration_requested" ||
    (row.validation?.valid === true &&
      row.ownsContent &&
      row.canonicalSpec !== null &&
      verifyMathProblem(row.canonicalSpec).valid)
  )
}

const withChecks = (candidate: CandidateDetail) => ({
  ...candidate,
  checks: candidateChecks(candidate),
})
```

`detail` returns `withChecks(candidate)`. Add:

```ts
  candidatePage(query: unknown) {
    const { limit, cursor, status, requestId, unimported } = parse(candidatePageSchema, query)

    return listCandidatePage(
      this.pool,
      { status, requestId, unimported: unimported === "true" },
      { limit, cursor },
    )
  }
```

The Zod schema rejects a malformed `cursor` (it must be a UUID) before the repository sees it, exactly as `GET /generation-requests?cursor=broken` already answers 400.

Replace `review`:

```ts
  async review(id: string, body: unknown, actor: AuditActor) {
    const decision = parse(reviewSchema, body)

    if (!z.uuid().safeParse(id).success) {
      throw missing()
    }

    // The decision, the replacement request and both audit rows commit together.
    const updated = await withTransaction(this.pool, async (tx) => {
      const { rows } = await tx.query<ReviewRow>(
        `SELECT status, validator_reports->'validation' AS validation, canonical_spec AS "canonicalSpec",
                content_hash = math_candidate_content_hash(canonical_spec) AS "ownsContent"
           FROM ai_generation_candidate WHERE id=$1 FOR UPDATE`,
        [id],
      )
      const candidate = rows.at(0)

      if (!candidate) {
        throw missing()
      }

      if (!canReview(decision.decision, candidate)) {
        throw new ProblemException({
          type: "invalid_candidate_transition",
          status: 409,
          title: "This candidate cannot make the requested review transition.",
        })
      }

      await tx.query(
        `UPDATE ai_generation_candidate SET status=$2, reviewer_subject=$3,
          reviewed_at=now(), updated_at=now(), validator_reports=(
            CASE WHEN validator_reports IS NULL THEN '{}'::jsonb
                 WHEN jsonb_typeof(validator_reports)='object' THEN validator_reports
                 ELSE jsonb_build_object('previousReports',validator_reports) END
          ) || jsonb_build_object('reviewReason',$4::text)
          WHERE id=$1`,
        [id, decision.decision, actor.subject, decision.reason ?? null],
      )
      await insertAdminAudit(tx, actor, {
        action: "math_candidate_reviewed",
        resourceType: "math_candidate",
        resourceId: id,
        metadata: decision,
      })

      if (decision.decision === "regeneration_requested") {
        const replacement = await createReplacementGenerationRequest(tx, id)

        if (!replacement) {
          throw missing()
        }

        await insertAdminAudit(tx, actor, {
          action: "math_generation_requested",
          resourceType: "math_generation_request",
          resourceId: replacement.id,
          metadata: { replacesCandidateId: id },
        })
      }

      const result = await loadCandidateDetail(tx, id)

      if (!result) {
        throw missing()
      }

      return result
    })

    if (decision.decision === "regeneration_requested") {
      this.wakeWorker()
    }

    return withChecks(updated)
  }
```

Controller: pass `actorOf(request)` to `review`; add

```ts
  @Get("candidates")
  candidatePage(@Query() query: Record<string, unknown>) {
    return this.generation.candidatePage(query)
  }
```

placed before `@Get("candidates/:id")`.

`AdminService.importApprovedMathCandidates(body: unknown, actor: AuditActor)`: pass `{ ...parsed.data, adminSubject: actor.subject, clientId: actor.clientId }`; in the `catch`, before the existing `InvalidMathCandidateImportError` branch add

```ts
      if (error instanceof MathImportQuizExistsError) {
        throw new ProblemException({
          type: "quiz_exists",
          title: error.message,
          status: HttpStatus.CONFLICT,
        })
      }
```

(import `MathImportQuizExistsError` from `@pp/db/admin`). `AdminController`: pass `actorOf(request)` instead of `request.claims.sub` to `importApprovedMathCandidates`.

- [ ] **Step 5: Fix the expectations that now carry the client ID**

`test/math-generation.e2e.test.ts`, "audits decisions" test: both `audits(a.id)` metadata and `reason` become

```ts
        metadata: { decision: "approved", reason: "Verified arithmetic", clientId: "quiz-admin-web" },
```

`test/admin.e2e.test.ts` (around line 303): replace `metadata: { candidateIds: ids },` with `metadata: expect.objectContaining({ candidateIds: ids }),`.

- [ ] **Step 6: Run to verify it passes**

Run: `pnpm --filter @pp/server exec vitest run test/math-geometry.e2e.test.ts test/math-generation.e2e.test.ts test/admin.e2e.test.ts`
Expected: PASS. If the import test's final validation assertion fails because P2-3 differs, adapt only that property name.

- [ ] **Step 7: Commit**

```bash
git add packages/server/src packages/server/test
git commit -m "feat(server): Ask again, candidate checks, candidate list, quiz-exists conflict, actor audit"
```

---

### Task 9: OpenAPI

**Files:**
- Modify: `docs/api/openapi.yaml`

**Interfaces:**
- Consumes: Task 3 to 8 shapes.
- Produces: the contract Task 10's MCP test pins (`contractPath` keys `/admin/math/generation-requests`, `/admin/math/candidates`, `/admin/math/candidates/{id}`, `/admin/math/candidates/{id}/review`, `/admin/math/imports` must exist).

- [ ] **Step 1: Edit the contract** (anchors are unique strings in the current file)

1. `MathGenerationInput.templateCode` enum: replace `enum: [fraction-addition-v1, percentage-of-quantity-v1]` with
   `enum: [fraction-addition-v1, percentage-of-quantity-v1, rectangle-area-v1, triangle-third-angle-v1]`.
2. `MathRequest`: add to `properties` (and append the three names to its `required` list)
   ```yaml
        candidateCount: { type: integer, minimum: 0 }
        validCount: { type: integer, minimum: 0 }
        inReviewCount: { type: integer, minimum: 0 }
   ```
3. `MathProblemSpec.family` enum: append `rectangle_area, triangle_third_angle`; add property `figure: { $ref: "#/components/schemas/MathFigure" }`. Add, next to `MathAnswer`:
   ```yaml
    MathFigure:
      oneOf:
        - type: object
          required: [kind, w, h]
          properties:
            kind: { const: rect }
            w: { type: integer, minimum: 1 }
            h: { type: integer, minimum: 1 }
          additionalProperties: false
        - type: object
          required: [kind, a, b]
          properties:
            kind: { const: triangle }
            a: { type: integer, minimum: 1 }
            b: { type: integer, minimum: 1 }
          additionalProperties: false
    MathCandidateCheck:
      type: object
      required: [id, label, passed]
      properties:
        id: { type: string, enum: [answer, choices, wording, formulas, figure] }
        label: { type: string }
        passed: { type: boolean }
   ```
4. `MathCandidate`: add properties `family: { type: [string, "null"] }` and `figure: { anyOf: [{ $ref: "#/components/schemas/MathFigure" }, { type: "null" }] }`, and append `family, figure` to its `required` list.
5. `MathCandidateDetail`: add `checks` (array of `MathCandidateCheck`) to its properties and `required: [canonicalSpec, provenance, checks]`.
6. Review operation (`/admin/math/candidates/{id}/review`): summary `Approve, reject or ask again for a math candidate`; `decision.enum: [approved, rejected, regeneration_requested]`; add under the description of the operation: `regeneration_requested rejects nothing yet: the candidate leaves the review queue and one replacement is queued (a different problem). Needs status in_review.`
7. New path, inserted before `/admin/math/candidates/{id}:`:
   ```yaml
  /admin/math/candidates:
    get:
      tags: [Admin]
      operationId: listMathCandidatesAcrossRequests
      summary: List candidates across requests
      description: in_review lists oldest first; every other filter lists newest first.
      parameters:
        - name: status
          in: query
          schema:
            type: string
            enum: [draft, in_review, approved, rejected, regeneration_requested]
        - name: requestId
          in: query
          schema: { type: string, format: uuid }
        - name: unimported
          in: query
          description: true keeps only candidates not yet in a draft quiz.
          schema: { type: boolean }
        - name: limit
          in: query
          schema: { type: integer, minimum: 1, maximum: 100, default: 25 }
        - name: cursor
          in: query
          schema: { type: string, format: uuid }
      responses:
        "200":
          description: List candidates across requests.
          content:
            application/json:
              schema:
                type: object
                required: [items, nextCursor]
                properties:
                  items:
                    type: array
                    items: { $ref: "#/components/schemas/MathCandidate" }
                  nextCursor: { type: [string, "null"] }
        "400":
          description: Invalid status, request ID, pagination or query key (invalid_math_request).
          content:
            application/problem+json:
              schema: { $ref: "#/components/schemas/Problem" }
        "401": { $ref: "#/components/responses/Unauthorized" }
        "403": { $ref: "#/components/responses/AdminOnly" }
   ```
8. `/admin/math/imports`: its `409` description becomes `Missing, ineligible, changed or already imported candidates (invalid_candidate_selection), or a quiz with this slug already exists (quiz_exists).` Its `201` description gains: `All geometry candidates open a geometry section, otherwise a math section; each geometry question keeps its figure.` And `SectionType` enum `[listening, reading, vocabulary, grammar, math]` gains `geometry` only if plan 2 has not already added it (check first with `grep -n "enum: \[listening" docs/api/openapi.yaml`).
9. `/admin/math/generation-requests` (`get`): its `200` description gains the three counts line `Each item carries candidateCount, validCount and inReviewCount.`

- [ ] **Step 2: Lint the contract**

Run: `pnpm lint:api`
Expected: no errors (the same command passed on the unmodified file in this environment).

- [ ] **Step 3: Pin it with a server test**

Append to `packages/server/test/math-geometry.e2e.test.ts` is not possible (the import test must stay last), so add a tiny file `packages/server/test/math-openapi.test.ts`:

```ts
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const contract = readFileSync(new URL("../../../docs/api/openapi.yaml", import.meta.url), "utf8")

describe("math contract", () => {
  it.each([
    "\n  /admin/math/candidates:\n",
    "\n  /admin/math/candidates/{id}:\n",
    "\n  /admin/math/candidates/{id}/review:\n",
    "\n  /admin/math/imports:\n",
    "\n  /admin/math/generation-requests:\n",
  ])("documents %j", (path) => {
    expect(contract).toContain(path)
  })

  it("lists the four templates, the new decision and the figure schema", () => {
    for (const word of ["rectangle-area-v1", "triangle-third-angle-v1", "regeneration_requested", "MathFigure:", "quiz_exists"]) {
      expect(contract, word).toContain(word)
    }
  })
})
```

Run: `pnpm --filter @pp/server exec vitest run test/math-openapi.test.ts`
Expected: PASS.

- [ ] **Step 4: Typecheck common, db and server**

Run: `pnpm build && pnpm --filter @pp/common exec tsc --noEmit && pnpm --filter @pp/db exec tsc --noEmit && pnpm --filter @pp/server exec tsc --noEmit && pnpm exec oxlint packages/common packages/db packages/server && pnpm exec prettier --check packages/common packages/db packages/server docs/api`
Expected: clean. Fix reports (run `pnpm exec oxlint --fix` and `pnpm exec prettier --write` on the touched files first; the code blocks above are compact).

- [ ] **Step 5: Commit**

```bash
git add docs/api/openapi.yaml packages/server/test/math-openapi.test.ts
git commit -m "docs(api): geometry templates, Ask again, candidate list and checks"
```

---

### Task 10: MCP tools: request, list, get, review and import math questions

**Files:**
- Create: `packages/mcp/src/protocol/math-tools.ts`
- Modify: `packages/mcp/src/protocol/admin-tools.ts` (register), `packages/mcp/src/protocol/admin-tools.test.ts` (name list)
- Test: `packages/mcp/src/protocol/math-tools.test.ts`

**Interfaces:**
- Consumes: M-1 and M-2; `@pp/common` as a devDependency of the gateway (plan 1 Task 16, used by the test only); the endpoints of Tasks 7 to 9 (`docs/api/openapi.yaml` keys `/admin/math/generation-requests`, `/admin/math/candidates`, `/admin/math/candidates/{id}`, `/admin/math/candidates/{id}/review`, `/admin/math/imports`).
- Produces:
  - `MATH_LIST_LIMIT = { minimum: 1, maximum: 100 } as const` (pinned to `adminPaginationSchema` by a test), `slugify(title: string): string`, `mathTools: readonly AdminTool[]` in the order below. `src/` code imports nothing from `@pp/common` (it is a devDependency of the gateway, plan 1 Task 16).
  - Tool to request map:

| Tool | Request | Annotations |
| --- | --- | --- |
| `request_math_questions` | `POST /api/admin/math/generation-requests` body `{ templateCode, count, curriculumBrief: { level, objectiveTags, language: "en", difficulty: "introductory", solutionPolicy } }` | not read-only, not destructive |
| `list_math_requests` | `GET /api/admin/math/generation-requests?limit&cursor` | read-only |
| `list_math_candidates` | `GET /api/admin/math/candidates?status&requestId&unimported&limit&cursor` (`unimported` only when `true`) | read-only |
| `get_math_candidate` | `GET /api/admin/math/candidates/{candidateId}` (never `includeAudit`) | read-only |
| `review_math_candidate` | `PATCH /api/admin/math/candidates/{candidateId}/review` body `{ decision, reason? }` | `destructiveHint: true` |
| `import_math_candidates` | `POST /api/admin/math/imports` body `{ candidateIds, title, slug, durationSeconds: minutes * 60, level? }` | not read-only, not destructive |

- [ ] **Step 1: Write the failing test** (`packages/mcp/src/protocol/math-tools.test.ts`)

```ts
import { readFileSync } from "node:fs"
import { adminPaginationSchema } from "@pp/common"
import { describe, expect, it, vi } from "vitest"
import { ZodError } from "zod"
import { createApiClient } from "../api/client.js"
import { MATH_LIST_LIMIT, mathTools, slugify } from "./math-tools.js"

const UUID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const OTHER = "9b2f8c3e-1d4a-4c6b-8e7f-2a5d6c7b8e90"
const byName = (name: string) => mathTools.find((tool) => tool.name === name)!
const contract = readFileSync(
  new URL("../../../../docs/api/openapi.yaml", import.meta.url),
  "utf8",
)

function operations(path: string): string[] {
  const start = contract.indexOf(`\n  ${path}:\n`)
  const next = contract.indexOf("\n  /", start + 1)
  const block = contract.slice(start, next === -1 ? undefined : next)

  return [...block.matchAll(/^ {4}(get|post|put|patch|delete):$/gmu)].map(
    (match) => match[1],
  )
}

describe("math tool surface", () => {
  it("is exactly the six tools, in order", () => {
    expect(mathTools.map((tool) => tool.name)).toEqual([
      "request_math_questions",
      "list_math_requests",
      "list_math_candidates",
      "get_math_candidate",
      "review_math_candidate",
      "import_math_candidates",
    ])
  })

  it("marks only the review as destructive and only the reads as read-only", () => {
    const hints = Object.fromEntries(
      mathTools.map((t) => [t.name, [t.annotations?.readOnlyHint, t.annotations?.destructiveHint]]),
    )

    expect(hints).toEqual({
      request_math_questions: [false, false],
      list_math_requests: [true, undefined],
      list_math_candidates: [true, undefined],
      get_math_candidate: [true, undefined],
      review_math_candidate: [false, true],
      import_math_candidates: [false, false],
    })
  })

  it("tells Claude to review only when the admin asks", () => {
    expect(byName("review_math_candidate").description).toMatch(
      /only when the admin (has )?asks?/iu,
    )
  })

  it("documents exactly the arguments the validator accepts", () => {
    for (const tool of mathTools) {
      expect(Object.keys(tool.inputSchema.properties ?? {}).sort(), tool.name).toEqual(
        [...tool.argumentNames].sort(),
      )
      expect(tool.inputSchema.additionalProperties, tool.name).toBe(false)
    }
  })

  it("points every tool at an operation that exists in the contract", () => {
    const samples: Record<string, unknown> = {
      request_math_questions: { templateCode: "rectangle-area-v1", count: 1, level: "primary-step-1", objectiveTags: ["area"] },
      list_math_requests: {},
      list_math_candidates: {},
      get_math_candidate: { candidateId: UUID },
      review_math_candidate: { candidateId: UUID, decision: "approved" },
      import_math_candidates: { candidateIds: [UUID], title: "Shapes", minutes: 5 },
    }

    for (const tool of mathTools) {
      const call = tool.requestFor(samples[tool.name])

      expect(operations(tool.contractPath), tool.name).toContain(call.method.toLowerCase())
    }
  })
})

describe("limits equal the API's limits", () => {
  it("pins the gateway range to adminPaginationSchema", () => {
    const limit = adminPaginationSchema.shape.limit

    expect(limit.safeParse(MATH_LIST_LIMIT.minimum).success).toBe(true)
    expect(limit.safeParse(MATH_LIST_LIMIT.minimum - 1).success).toBe(false)
    expect(limit.safeParse(MATH_LIST_LIMIT.maximum).success).toBe(true)
    expect(limit.safeParse(MATH_LIST_LIMIT.maximum + 1).success).toBe(false)
  })

  it.each(["list_math_requests", "list_math_candidates"])("%s advertises and enforces it", (name) => {
    expect(byName(name).inputSchema.properties?.limit).toMatchObject({
      type: "integer",
      minimum: MATH_LIST_LIMIT.minimum,
      maximum: MATH_LIST_LIMIT.maximum,
    })
    expect(() => byName(name).requestFor({ limit: 101 })).toThrow(ZodError)
    expect(() => byName(name).requestFor({ limit: 0 })).toThrow(ZodError)
  })
})

describe("tool to endpoint mapping", () => {
  const brief = { level: "primary-step-1", objectiveTags: ["area"], language: "en", difficulty: "introductory" }

  it.each([
    [
      "request_math_questions",
      { templateCode: "rectangle-area-v1", count: 5, level: "primary-step-1", objectiveTags: ["area"] },
      { method: "POST", path: "/api/admin/math/generation-requests", body: { templateCode: "rectangle-area-v1", count: 5, curriculumBrief: { ...brief, solutionPolicy: "after_test" } } },
    ],
    [
      "request_math_questions",
      { templateCode: "triangle-third-angle-v1", count: 20, level: "primary-step-1", objectiveTags: ["angles", "shapes:triangles"], solutionPolicy: "hidden" },
      { method: "POST", path: "/api/admin/math/generation-requests", body: { templateCode: "triangle-third-angle-v1", count: 20, curriculumBrief: { ...brief, objectiveTags: ["angles", "shapes:triangles"], solutionPolicy: "hidden" } } },
    ],
    ["list_math_requests", {}, { method: "GET", path: "/api/admin/math/generation-requests" }],
    ["list_math_requests", { limit: 10, cursor: "c1" }, { method: "GET", path: "/api/admin/math/generation-requests?limit=10&cursor=c1" }],
    ["list_math_candidates", { status: "in_review", limit: 5 }, { method: "GET", path: "/api/admin/math/candidates?status=in_review&limit=5" }],
    ["list_math_candidates", { requestId: UUID, unimported: true }, { method: "GET", path: `/api/admin/math/candidates?requestId=${UUID}&unimported=true` }],
    ["list_math_candidates", { unimported: false }, { method: "GET", path: "/api/admin/math/candidates" }],
    ["get_math_candidate", { candidateId: UUID }, { method: "GET", path: `/api/admin/math/candidates/${UUID}` }],
    ["review_math_candidate", { candidateId: UUID, decision: "regeneration_requested", reason: "Too easy" }, { method: "PATCH", path: `/api/admin/math/candidates/${UUID}/review`, body: { decision: "regeneration_requested", reason: "Too easy" } }],
    ["review_math_candidate", { candidateId: UUID, decision: "approved" }, { method: "PATCH", path: `/api/admin/math/candidates/${UUID}/review`, body: { decision: "approved" } }],
    [
      "import_math_candidates",
      { candidateIds: [UUID, OTHER], title: "Shape Practice!", minutes: 10, level: "primary-step-1" },
      { method: "POST", path: "/api/admin/math/imports", body: { candidateIds: [UUID, OTHER], title: "Shape Practice!", slug: "shape-practice", durationSeconds: 600, level: "primary-step-1" } },
    ],
    [
      "import_math_candidates",
      { candidateIds: [UUID], title: "Fractions", slug: "fractions-1", minutes: 1 },
      { method: "POST", path: "/api/admin/math/imports", body: { candidateIds: [UUID], title: "Fractions", slug: "fractions-1", durationSeconds: 60 } },
    ],
  ])("%s %j", (name, args, expected) => {
    expect(byName(name).requestFor(args)).toEqual(expected)
  })

  it("derives a slug without leading, trailing or repeated dashes", () => {
    expect(slugify("  Shape   Practice! ")).toBe("shape-practice")
    expect(slugify("Ünïcode & 3 more")).toBe("n-code-3-more")
    expect(slugify("x".repeat(200))).toHaveLength(80)
    expect(slugify("!!!")).toBe("")
  })
})

describe("arguments are refused before any path or body is built", () => {
  it.each([
    ["get_math_candidate", { candidateId: "../me" }],
    ["get_math_candidate", { candidateId: `${UUID}/review` }],
    ["get_math_candidate", { candidateId: `${UUID}?includeAudit=true` }],
    ["get_math_candidate", { candidateId: UUID, includeAudit: true }],
    ["review_math_candidate", { candidateId: UUID, decision: "deleted" }],
    ["review_math_candidate", { candidateId: UUID, decision: "approved", reason: "" }],
    ["review_math_candidate", { candidateId: UUID, decision: "approved", reason: "x".repeat(2001) }],
    ["request_math_questions", { templateCode: "circle-area-v1", count: 1, level: "primary-step-1", objectiveTags: ["a"] }],
    ["request_math_questions", { templateCode: "rectangle-area-v1", count: 21, level: "primary-step-1", objectiveTags: ["a"] }],
    ["request_math_questions", { templateCode: "rectangle-area-v1", count: 0, level: "primary-step-1", objectiveTags: ["a"] }],
    ["request_math_questions", { templateCode: "rectangle-area-v1", count: 1, level: "primary-step-1", objectiveTags: [] }],
    ["request_math_questions", { templateCode: "rectangle-area-v1", count: 1, level: "primary-step-1", objectiveTags: ["Has Space"] }],
    ["request_math_questions", { templateCode: "rectangle-area-v1", count: 1, level: "primary-step-1", objectiveTags: ["a"], replacesCandidateId: UUID }],
    ["list_math_candidates", { status: "done" }],
    ["list_math_candidates", { requestId: "nope" }],
    ["list_math_candidates", { path: "/api/me" }],
    ["import_math_candidates", { candidateIds: [], title: "T", minutes: 5 }],
    ["import_math_candidates", { candidateIds: [UUID, UUID], title: "T", minutes: 5 }],
    ["import_math_candidates", { candidateIds: [UUID], title: "   ", minutes: 5 }],
    ["import_math_candidates", { candidateIds: [UUID], title: "!!!", minutes: 5 }],
    ["import_math_candidates", { candidateIds: [UUID], title: "T", minutes: 0 }],
    ["import_math_candidates", { candidateIds: [UUID], title: "T", minutes: 601 }],
    ["import_math_candidates", { candidateIds: [UUID], title: "T", minutes: 5, slug: "../x" }],
  ])("%s %j", (name, args) => {
    expect(() => byName(name).requestFor(args)).toThrow(ZodError)
  })
})

describe("API problems reach Claude", () => {
  it("keeps the type and title of a refused review", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          type: "invalid_candidate_transition",
          title: "This candidate cannot make the requested review transition.",
          status: 409,
          authorization: "Bearer header.payload.signature",
        }),
        { status: 409, headers: { "content-type": "application/problem+json" } },
      ),
    )
    const api = createApiClient(
      { apiBaseUrl: "https://api.example.test", apiTimeoutMs: 1000 },
      "header.payload.signature",
      fetchFn,
    )
    const call = byName("review_math_candidate").requestFor({ candidateId: UUID, decision: "approved" })
    const error = await api.request(call).catch((e: unknown) => e)

    expect(error).toMatchObject({
      status: 409,
      problem: { type: "invalid_candidate_transition", title: "This candidate cannot make the requested review transition." },
    })
    expect(JSON.stringify(error)).not.toContain("header.payload.signature")
    expect(fetchFn).toHaveBeenCalledWith(
      `https://api.example.test/api/admin/math/candidates/${UUID}/review`,
      expect.objectContaining({ method: "PATCH" }),
    )
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/mcp exec vitest run src/protocol/math-tools.test.ts`
Expected: FAIL: `Failed to resolve import "./math-tools.js"`.

- [ ] **Step 3: Implement** `packages/mcp/src/protocol/math-tools.ts`

```ts
import type { Tool } from "@modelcontextprotocol/sdk/types.js"
import { z } from "zod"
import type { AdminTool } from "./admin-tools.js"

/**
 * The API's own list limits (`adminPaginationSchema`: 1..100). A test pins
 * this range to the schema; it is declared here, not imported from
 * admin-tools.ts, so the two modules have no runtime import cycle.
 */
export const MATH_LIST_LIMIT = { minimum: 1, maximum: 100 } as const

const TEMPLATES = [
  "fraction-addition-v1",
  "percentage-of-quantity-v1",
  "rectangle-area-v1",
  "triangle-third-angle-v1",
] as const
const LEVELS = ["primary-step-1", "primary-step-2"] as const
const STATUSES = ["draft", "in_review", "approved", "rejected", "regeneration_requested"] as const
const DECISIONS = ["approved", "rejected", "regeneration_requested"] as const
const TAG = /^[a-z0-9][a-z0-9:-]{0,79}$/u

const READ: Tool["annotations"] = {
  readOnlyHint: true,
  idempotentHint: true,
  openWorldHint: false,
}
const WRITE: Tool["annotations"] = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
}
const DECIDE: Tool["annotations"] = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: false,
}

const id = z.uuid()
const limit = z.number().int().min(MATH_LIST_LIMIT.minimum).max(MATH_LIST_LIMIT.maximum).optional()
const cursor = z.string().min(1).max(2_000).optional()
const uuidProperty = { type: "string", format: "uuid" }
const limitProperty = {
  type: "integer",
  minimum: MATH_LIST_LIMIT.minimum,
  maximum: MATH_LIST_LIMIT.maximum,
  description: "Page size. The API default is 25.",
}
const cursorProperty = { type: "string", description: "nextCursor from the previous page." }

/** Lower-case words joined by single dashes; empty when no letter or digit is left. */
export function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 80)
    .replace(/-+$/u, "")
}

function withQuery(path: string, params: Record<string, string | number | undefined>) {
  const query = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      query.set(key, String(value))
    }
  }

  return query.size > 0 ? `${path}?${query}` : path
}

interface Call {
  readonly method: "GET" | "POST" | "PATCH"
  readonly path: string
  readonly body?: unknown
}

function defineTool<Shape extends z.ZodRawShape>(spec: {
  name: string
  description: string
  contractPath: string
  annotations: Tool["annotations"]
  schema: z.ZodObject<Shape>
  properties: Record<string, object>
  required?: string[]
  call: (args: z.infer<z.ZodObject<Shape>>) => Call
}): AdminTool {
  return {
    name: spec.name,
    description: spec.description,
    contractPath: spec.contractPath,
    inputSchema: {
      type: "object",
      properties: spec.properties,
      required: spec.required ?? [],
      additionalProperties: false,
    },
    annotations: spec.annotations,
    argumentNames: Object.keys(spec.schema.shape),
    requestFor: (rawArguments) => spec.call(spec.schema.parse(rawArguments)),
  }
}

export const mathTools: readonly AdminTool[] = [
  defineTool({
    name: "request_math_questions",
    description:
      "Queue a batch of generated math questions (1 to 20) from a template: fraction-addition-v1, percentage-of-quantity-v1, rectangle-area-v1 (candidates carry a rectangle figure) or triangle-third-angle-v1 (a triangle figure). Nothing is shown to learners: every candidate waits for the admin's approval. Candidates appear within seconds; list them with list_math_candidates.",
    contractPath: "/admin/math/generation-requests",
    annotations: WRITE,
    schema: z.strictObject({
      templateCode: z.enum(TEMPLATES),
      count: z.number().int().min(1).max(20),
      level: z.enum(LEVELS),
      objectiveTags: z.array(z.string().regex(TAG)).min(1).max(10),
      solutionPolicy: z.enum(["after_test", "hidden"]).default("after_test"),
    }),
    properties: {
      templateCode: { type: "string", enum: [...TEMPLATES] },
      count: { type: "integer", minimum: 1, maximum: 20 },
      level: { type: "string", enum: [...LEVELS] },
      objectiveTags: {
        type: "array",
        minItems: 1,
        maxItems: 10,
        items: { type: "string", pattern: TAG.source },
        description: "Learning goals, for example [\"area\"].",
      },
      solutionPolicy: {
        type: "string",
        enum: ["after_test", "hidden"],
        description: "Whether the worked solution is shown after the test. Default after_test.",
      },
    },
    required: ["templateCode", "count", "level", "objectiveTags"],
    call: (a) => ({
      method: "POST",
      path: "/api/admin/math/generation-requests",
      body: {
        templateCode: a.templateCode,
        count: a.count,
        curriculumBrief: {
          level: a.level,
          objectiveTags: a.objectiveTags,
          language: "en",
          difficulty: "introductory",
          solutionPolicy: a.solutionPolicy,
        },
      },
    }),
  }),
  defineTool({
    name: "list_math_requests",
    description:
      "List math generation requests, newest first, with how many candidates each produced (candidateCount, validCount, inReviewCount). Page with cursor.",
    contractPath: "/admin/math/generation-requests",
    annotations: READ,
    schema: z.strictObject({ limit, cursor }),
    properties: { limit: limitProperty, cursor: cursorProperty },
    call: (a) => ({
      method: "GET",
      path: withQuery("/api/admin/math/generation-requests", { limit: a.limit, cursor: a.cursor }),
    }),
  }),
  defineTool({
    name: "list_math_candidates",
    description:
      "List generated math candidates across requests. status in_review is the review queue (oldest first); approved with unimported true is what can still be made into a quiz. Each item shows its prompt, choices, family and figure. Page with cursor.",
    contractPath: "/admin/math/candidates",
    annotations: READ,
    schema: z.strictObject({
      status: z.enum(STATUSES).optional(),
      requestId: id.optional(),
      unimported: z.boolean().optional(),
      limit,
      cursor,
    }),
    properties: {
      status: { type: "string", enum: [...STATUSES] },
      requestId: uuidProperty,
      unimported: { type: "boolean", description: "True keeps only candidates not yet in a draft quiz." },
      limit: limitProperty,
      cursor: cursorProperty,
    },
    call: (a) => ({
      method: "GET",
      path: withQuery("/api/admin/math/candidates", {
        status: a.status,
        requestId: a.requestId,
        unimported: a.unimported ? "true" : undefined,
        limit: a.limit,
        cursor: a.cursor,
      }),
    }),
  }),
  defineTool({
    name: "get_math_candidate",
    description:
      "One math candidate with what learners would see, the worked solution, the canonical spec (including the figure) and the five checks (answer recomputed, one correct choice, wording, formulas, figure). Does not return the raw generator output.",
    contractPath: "/admin/math/candidates/{id}",
    annotations: READ,
    schema: z.strictObject({ candidateId: id }),
    properties: { candidateId: uuidProperty },
    required: ["candidateId"],
    call: (a) => ({ method: "GET", path: `/api/admin/math/candidates/${a.candidateId}` }),
  }),
  defineTool({
    name: "review_math_candidate",
    description:
      "Record the admin's decision on ONE math candidate. Use it only when the admin asks for that decision on that question; never decide on your own. approved makes it importable (needs all checks passed); rejected discards it; regeneration_requested (Ask again) takes it out of the queue and queues one different replacement. Only a candidate in review can be decided.",
    contractPath: "/admin/math/candidates/{id}/review",
    annotations: DECIDE,
    schema: z.strictObject({
      candidateId: id,
      decision: z.enum(DECISIONS),
      reason: z.string().trim().min(1).max(2_000).optional(),
    }),
    properties: {
      candidateId: uuidProperty,
      decision: { type: "string", enum: [...DECISIONS] },
      reason: { type: "string", minLength: 1, maxLength: 2000, description: "Optional note kept with the decision." },
    },
    required: ["candidateId", "decision"],
    call: (a) => ({
      method: "PATCH",
      path: `/api/admin/math/candidates/${a.candidateId}/review`,
      body: { decision: a.decision, ...(a.reason ? { reason: a.reason } : {}) },
    }),
  }),
  defineTool({
    name: "import_math_candidates",
    description:
      "Make a new draft quiz from approved, not-yet-imported candidates, in the order given. All geometry candidates open a Geometry section with their figures, otherwise a Math section. Imported questions are locked (they cannot be edited, only moved or removed). The draft is not visible to learners until published. Fails if a quiz with the same slug exists.",
    contractPath: "/admin/math/imports",
    annotations: WRITE,
    schema: z
      .strictObject({
        candidateIds: z
          .array(id)
          .min(1)
          .max(50)
          .refine((ids) => new Set(ids.map((x) => x.toLowerCase())).size === ids.length, "Pick each candidate once"),
        title: z.string().trim().min(1).max(120),
        slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/u).optional(),
        minutes: z.number().int().min(1).max(600),
        level: z.enum(LEVELS).optional(),
      })
      .refine((a) => a.slug !== undefined || slugify(a.title) !== "", {
        message: "The title needs a letter or digit, or pass a slug",
        path: ["title"],
      }),
    properties: {
      candidateIds: { type: "array", minItems: 1, maxItems: 50, uniqueItems: true, items: uuidProperty },
      title: { type: "string", minLength: 1, maxLength: 120 },
      slug: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{0,79}$", description: "Defaults to the title in lower case with dashes." },
      minutes: { type: "integer", minimum: 1, maximum: 600, description: "Time limit of the section." },
      level: { type: "string", enum: [...LEVELS] },
    },
    required: ["candidateIds", "title", "minutes"],
    call: (a) => ({
      method: "POST",
      path: "/api/admin/math/imports",
      body: {
        candidateIds: a.candidateIds,
        title: a.title,
        slug: a.slug ?? slugify(a.title),
        durationSeconds: a.minutes * 60,
        ...(a.level ? { level: a.level } : {}),
      },
    }),
  }),
]
```

Note for `defineTool` with a refined schema: `z.strictObject(...).refine(...)` is a `ZodObject` in Zod 4 (refinements no longer wrap it), so `spec.schema.shape` is still available.

- [ ] **Step 4: Register the tools** (`packages/mcp/src/protocol/admin-tools.ts`)

Add `import { mathTools } from "./math-tools.js"` with the other imports. Rename the existing declaration `export const adminTools: readonly AdminTool[] = [` to `const baseTools: readonly AdminTool[] = [`, and after that array's closing `]` add:

```ts
export const adminTools: readonly AdminTool[] = [...baseTools, ...mathTools]
```

In `admin-tools.test.ts`: append the six names, in the order of `math-tools.test.ts`, to the end of the exact-name list; and add `request_math_questions`, `review_math_candidate` and `import_math_candidates` to whichever set that file uses for tools exempt from the "read-only" assertion (plan 2 introduced write tools there). If a test there checks every tool's `contractPath` against the contract with a bare path check, the six new paths already exist (Task 9).

- [ ] **Step 5: Run to verify it passes**

Run: `pnpm --filter @pp/mcp exec vitest run src/protocol`
Expected: PASS. Mutation check, once, then revert: change `DECIDE` to `WRITE` in `review_math_candidate`; the annotations test must fail. Then `pnpm --filter @pp/mcp build` Expected: no type errors.

- [ ] **Step 6: Document the tools**

Run: `grep -rn "get_result_rollups" README.md docs --include=*.md`
If a tool list exists (plan 1 Task 19), add one row per new tool next to it, copying the first sentence of each description above. If nothing is found, change nothing.

- [ ] **Step 7: Commit**

```bash
git add packages/mcp/src docs README.md
git commit -m "feat(mcp): request, list, get, review and import math questions"
```

---

Part 2 ends here. Continue with `docs/superpowers/plans/2026-12-02-phase-4-math-generation-c.md` (Task 11 onward).

## Interfaces for the next file

HTTP (all `/api/admin/math/...`, admin only):
- `POST /generation-requests` body `{ templateCode, count, curriculumBrief }` -> 202 `{ requestId, status, candidatesUrl }`.
- `GET /generation-requests?limit&cursor` -> `{ items: MathRequest[], nextCursor }` where each item has `id, status, createdAt, seed, provider, model, parameters` (`parameters.templateCode`, `.count`, `.curriculumBrief.level`, `.replacesCandidateId?`) and `candidateCount, validCount, inReviewCount`.
- `GET /candidates?status&requestId&unimported&limit&cursor` -> `{ items: CandidateSummary[], nextCursor }`; `CandidateSummary` adds `family: string | null` and `figure: { kind: "rect"; w; h } | { kind: "triangle"; a; b } | null`.
- `GET /candidates/:id` -> `CandidateDetail` with `canonicalSpec`, `provenance { templateId, provider, model, promptTemplateVersion, seed }` and `checks: { id: "answer" | "choices" | "wording" | "formulas" | "figure"; label: string; passed: boolean }[]`.
- `PATCH /candidates/:id/review` body `{ decision: "approved" | "rejected" | "regeneration_requested", reason? }` -> `CandidateDetail`; 409 `invalid_candidate_transition`; 404 `math_candidate_not_found`.
- `POST /imports` body `{ candidateIds, title, slug, durationSeconds, level? }` -> 201 `{ testId, versionId, version }`; 409 `invalid_candidate_selection` or `quiz_exists`; 400 `invalid_math_import`.

MCP: the six tools above; `slugify` (gateway copy) matches the admin app's `slugify` (Task 11) by test fixture, not by import.

## Self-review (this file)

- Spec coverage: the two geometry templates with figures, solutions and verification (Tasks 6, 7); locked import into a geometry section (Task 8 test, repository in `-a` Task 5); Ask again (Task 8); audit rows with client ID (Tasks 7, 8); OpenAPI (Task 9); the six MCP tools with `destructiveHint` on the review and problem-format errors (Task 10); tests named in the brief: generator determinism (Task 6), import keeps figure and worked solution (Task 8), MCP mapping (Task 10).
- Placeholder scan: every step has code or an exact command; assumptions are listed in the table with a check command each.
- Names: `geometry-templates` exports, `candidateChecks`, `CandidateCheck`, `regeneration_requested`, `mathTools`, `MATH_LIST_LIMIT`, `slugify` are spelled the same wherever used.
