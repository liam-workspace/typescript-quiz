# Phase 4: Math Generation, Part 1 of 4 (Common and Database) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two geometry generator templates ("Area of a rectangle", "Angles in a triangle") whose candidates carry a verified figure and import into a Geometry section as locked questions; an "Ask again" review decision; a cross-request candidate list; audit rows with the client ID; OpenAPI.

**Architecture (whole phase):** The pure verifier in `@pp/common` gains two families and a `figure` field; it recomputes the answer from the figure's numbers and compares it with the expression and the marked answer. The generator stays "canonical spec first": a new pure module builds the spec, four choices and the solution, and the existing wording provider only supplies the sentences. Existing endpoints stay; the review endpoint gains `regeneration_requested` ("Ask again", which also queues a one-question replacement request), and one list endpoint is added. This file is the common and database layer. The server, OpenAPI and MCP tools are `-b`; the admin app's lib, components and first screens are `-c`; the remaining screens, the final gate and the rollout are `-d`.

**Tech Stack:** NestJS 11, TypeScript 6 (ESM, no semicolons, double quotes, trailing commas, Prettier), Vitest 4 with Testcontainers PostgreSQL 16, Zod 4, node-pg-migrate 8, KaTeX (already used by `@pp/db`). No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 4, Geometry figures, Errors and audit, Testing). Related: `docs/superpowers/specs/2026-11-16-ai-math-generation-design.md`, `docs/superpowers/specs/2026-11-16-admin-module-design.md`. Prototype: `docs/prototype/split/src/admin.js` ("Math generation" block), `base.js` (`figOk`, `figAlt`).

**Continuation:** this phase is four files, split by layer, executed in order with one task numbering: `2026-12-02-phase-4-math-generation-a.md` (this file, Tasks 1-5: `@pp/common` and `@pp/db`), `-b.md` (Tasks 6-10: server, OpenAPI, MCP tools), `-c.md` (Tasks 11-13: admin lib, components, requests and new request) and `-d.md` (Tasks 14-17: review, make a quiz, final gate, rollout). Do not start a file before the previous one is committed.

## Environment notes (verified 2026-12-02)

- Vitest runs. `@pp/db` and `@pp/server` tests start PostgreSQL 16 (`postgres:16-alpine`) with Testcontainers, about 70 seconds per test file. Per-task commands below run only the touched files; the full suite is reserved for Task 17 in `-d`.
- `packages/{common,db,server,mcp}/vitest.config.ts` alias `@pp/common`, `@pp/db` and `@pp/db/admin` to `src`, so tests need no `pnpm build`. `tsc` (typecheck) does need `pnpm build` first.
- `pnpm install` cannot run here (no registry token). This plan adds no dependency.
- Branch `feature/admin-management` stays checked out. Commit after each task. Never push, merge or tag.

## Conventions assumed from plans 2 and 1b part 2

Plan 2 (`2026-12-02-phase-2-quizzes-questions-media*.md`) and plan 1b part 2 did not exist when this plan was written. Everything below is taken from the spec and from plan 1b's "What is left" section. Before Task 1, run the check commands; if a name differs, change only the lines named in "If different".

| # | Assumed | Check | If different |
| --- | --- | --- | --- |
| P2-1 | Migration `1018` adds `question.figure jsonb`, the `geometry` section type and `test_version.revision`; plan 3 adds `1019`. This plan adds `1020` | `ls packages/db/migrations \| tail -4` | Renumber Task 2's file to the next free number |
| P2-2 | `testDocumentSchema` accepts section `type: "geometry"` and a question `figure` (`{kind:"rect",w,h}` or `{kind:"triangle",a,b}`, plus circle and angle), `insertTestDocument` writes `question.figure`, export returns it | `grep -n "figure" packages/common/src/interchange/test-document.ts packages/db/src/repositories/test-import.repository.ts` | None: Tasks 5 and 8 fail their tests until this exists, which is the intended signal |
| P2-3 | `GET /api/admin/drafts/:versionId/validation` returns `{ violations: [...] }` and a draft with a correct figure question returns `[]` | `grep -n "validation" docs/api/openapi.yaml` | Only Task 8's last assertion; adapt the property name |
| P2-4 | Plan 1's `AuditActor` and `insertAdminAudit` exist in `@pp/db/admin` (verified in plan 1's text) | `grep -n "insertAdminAudit" packages/db/src/admin.ts` | None |
| P2-5 | Plan 1's `actorOf(request)` pattern: `{ subject: claims.sub, clientId: claims.clientId }`; an `isAdmin` test token defaults to client `quiz-admin-web` | `grep -n "actorOf" packages/server/src/admin/admin.controller.ts` | Task 7 and 8 use their own copy in the math controller |

Files `-b`, `-c` and `-d` list their own assumptions (MCP tool shape, figure renderer, admin routes).

## Global Constraints

Copied from the spec, one line each:

- "Generation gains two geometry templates, 'Area of a rectangle' and 'Angles in a triangle', whose candidates carry a figure and are checked against it. The two existing templates stay."
- "Generation otherwise stays limited to the templates above." No server-side AI provider (out of scope).
- Figure kinds: `{kind:"rect",w,h}` and `{kind:"triangle",a,b}` are the two a template emits. "Numbers are above zero; triangle `a + b < 180`." Units are cm.
- Violation `figure_mismatch` for the recognised prompts: area of a rectangle (marked answer equals `w x h`, written `40 cm²`), third angle of a triangle (written `70°`). The generated labels and prompts must match those spellings exactly so a generated question can be published.
- A question with a verified solution (`question_math`) is locked: it can be moved, or removed and replaced.
- "Every admin change inserts an audit row in the same transaction, with the admin subject and the client ID." API errors keep the problem format.
- "Uses the existing endpoints; no new rules." The only additions are the ones the prototype needs: the review decision `regeneration_requested`, `GET /admin/math/candidates`, and one guard: a quiz title whose slug already exists is refused (409 `quiz_exists`), because an import into an existing slug would silently open a new version of that quiz.
- Human approval stays: nothing generated is student-visible until an admin approves it, imports it, and publishes the draft.
- Style (`pnpm lint`): no semicolons, double quotes, trailing commas, 80 columns, `curly` always, no `++`, max 3 parameters per function (use an object), blank lines around `if`/`return`/`export`, comments above the line and capitalised, no nested ternary, `.js` suffix on relative imports.

## Review Focus

Inputs the spec implies and a happy path misses, each pinned by a named test:

1. A stored spec edited after generation (figure changed, answer changed, expression changed) must show a failed check, refuse approval (409) and refuse import, never import a question whose figure disagrees with its answer. Tasks 1, 5, 8.
2. "Ask again" twice on one candidate, on an approved or rejected one, or with a malformed ID is 409/404, never a second replacement; and the replacement is never the same problem the admin just turned down. Tasks 4, 8.
3. A provider sentence that drops the triangle's angles or the word "area" must become a rejected candidate with a failed wording check, never a reviewable one. Tasks 1, 6, 7.
4. An import of only geometry candidates opens a `geometry` section, a mix opens a `math` section and still keeps each figure, and an existing slug is refused without writing anything. Task 5.
5. A bad `status`, `requestId` or `cursor` on the new list is a 400 problem, never a 500, and a page boundary never repeats or skips a candidate. Tasks 3, 8.

## File structure (this file)

Common (`packages/common`): create `src/math/geometry.ts`; modify `src/math/verify.ts`, `src/index.ts`; test `test/geometry.test.ts`.

DB (`packages/db`): create `migrations/1020_geometry_math_families.cjs`; modify `src/repositories/math-generation.repository.ts`, `src/repositories/test-import.repository.ts`, `src/admin.ts`; test `test/math-geometry.test.ts` (created in Task 2, extended in Tasks 3 to 5, so one container start per run).

Later files: `-b` touches `packages/server`, `packages/mcp` and `docs/api/openapi.yaml`; `-c` and `-d` touch `packages/admin` (and `README.md` if it lists admin screens).

## Task overview

1. Geometry families and figure verifier in `@pp/common`
2. Migration 1020: geometry families own a content hash
3. Repository reads: figure and family on summaries, request counts, cross-request candidate page
4. Repository: replacement request for "Ask again" and the taken-problem check
5. Import: geometry section, figure, units, quiz-exists guard, audit actor

In `-b`: 6. Server geometry templates; 7. Generation service; 8. Review (Ask again, checks, list, import wiring); 9. OpenAPI; 10. MCP tools. In `-c`: 11. Admin API client and pure form logic; 12. Candidate review components; 13. Requests and New request screens. In `-d`: 14. Review queue and candidate review; 15. Make a quiz; 16. Navigation, route wiring and route test; 17. Final gate and rollout.

---

### Task 1: Geometry families and figure verifier in `@pp/common`

**Files:**
- Create: `packages/common/src/math/geometry.ts`
- Modify: `packages/common/src/math/verify.ts` (imports; `MathProblemSpec`; `solve`; `verifyMathProblem`), `packages/common/src/index.ts`
- Test: `packages/common/test/geometry.test.ts`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces (all exported from `@pp/common`):
  - `type GeometryFigure = { kind: "rect"; w: number; h: number } | { kind: "triangle"; a: number; b: number }`
  - `type GeometryFamily = "rectangle_area" | "triangle_third_angle"`; `isGeometryFamily(family: string): family is GeometryFamily`
  - `GEOMETRY_ANSWER_SUFFIX: Record<GeometryFamily, string>` (`" cm²"`, `"°"`), `GEOMETRY_CONSTRAINTS: Record<GeometryFamily, { min: number; max: number; nonNegative: boolean }>`, `GEOMETRY_TAG: Record<GeometryFamily, string>` (`"area"`, `"angles"`)
  - `geometryFigure(family, figure: unknown): GeometryFigure` (throws `Error` with a plain message), `geometryAnswer(family, figure: unknown): number`, `geometryPromptErrors(family, figure: unknown, prompt: string): string[]`
  - `MathProblemSpec.family` also accepts `"rectangle_area" | "triangle_third_angle"`; `MathProblemSpec.figure?: GeometryFigure`. `verifyMathProblem` for these families recomputes the answer from the figure and requires expression, answer and figure to agree; a `figure` on any other family is invalid.
  - Canonical expression shapes: rectangle `multiply(integer w, integer h)`; triangle `subtract(subtract(integer 180, integer a), integer b)`.

- [ ] **Step 1: Write the failing test** (`packages/common/test/geometry.test.ts`)

```ts
import { describe, expect, it } from "vitest"
import {
  GEOMETRY_CONSTRAINTS,
  geometryAnswer,
  geometryPromptErrors,
  isGeometryFamily,
  verifyMathProblem,
  type MathAnswer,
  type MathProblemSpec,
} from "../src/index.js"

const int = (value: number) => ({ kind: "integer" as const, value })
const answer = (n: number): MathAnswer => ({
  kind: "integer",
  numerator: n,
  denominator: 1,
})
const rect = (w: number, h: number): MathProblemSpec => ({
  family: "rectangle_area",
  seed: "s:0",
  variables: {},
  expression: { kind: "multiply", left: int(w), right: int(h) },
  answer: answer(w * h),
  constraints: GEOMETRY_CONSTRAINTS.rectangle_area,
  figure: { kind: "rect", w, h },
})
const triangle = (a: number, b: number): MathProblemSpec => ({
  family: "triangle_third_angle",
  seed: "s:0",
  variables: {},
  expression: {
    kind: "subtract",
    left: { kind: "subtract", left: int(180), right: int(a) },
    right: int(b),
  },
  answer: answer(180 - a - b),
  constraints: GEOMETRY_CONSTRAINTS.triangle_third_angle,
  figure: { kind: "triangle", a, b },
})
const errorsOf = (spec: unknown) =>
  verifyMathProblem(spec as MathProblemSpec).errors.join(";")

describe("geometry verifier", () => {
  it("accepts a rectangle and a triangle whose figure, expression and answer agree", () => {
    expect(verifyMathProblem(rect(8, 5))).toEqual({ valid: true, errors: [] })
    expect(verifyMathProblem(triangle(50, 60))).toEqual({
      valid: true,
      errors: [],
    })
  })

  it("checks four choices: one correct, no duplicates", () => {
    const choices = [40, 26, 13, 45].map((n, i) => ({
      answer: answer(n),
      isCorrect: i === 0,
    }))

    expect(verifyMathProblem({ ...rect(8, 5), choices }).valid).toBe(true)
    expect(
      verifyMathProblem({
        ...rect(8, 5),
        choices: [...choices.slice(0, 3), { answer: answer(13), isCorrect: false }],
      }).errors.join(),
    ).toContain("duplicate")
  })

  it("rejects an answer that does not match the figure", () => {
    expect(errorsOf({ ...rect(8, 5), answer: answer(41) })).toContain(
      "answer does not match the figure",
    )
  })

  it("recomputes from the figure, so a consistent but different expression and answer still fail", () => {
    const other = rect(9, 5)

    expect(
      errorsOf({ ...rect(8, 5), expression: other.expression, answer: other.answer }),
    ).toContain("expression does not match the figure")
    expect(
      errorsOf({ ...triangle(50, 60), figure: { kind: "triangle", a: 50, b: 61 } }),
    ).toContain("expression does not match the figure")
  })

  it("requires a figure for the geometry families and refuses one elsewhere", () => {
    const { figure: _figure, ...withoutFigure } = rect(8, 5)

    expect(errorsOf(withoutFigure)).toContain("a figure is required")
    expect(
      errorsOf({
        family: "ratio",
        seed: "s",
        variables: {},
        expression: { kind: "divide", left: int(6), right: int(8) },
        answer: { kind: "rational", numerator: 3, denominator: 4 },
        constraints: { min: 0, max: 10, nonNegative: true },
        figure: { kind: "rect", w: 1, h: 1 },
      }),
    ).toContain("unexpected figure")
  })

  it.each([
    ["zero side", { kind: "rect", w: 0, h: 5 }],
    ["fractional side", { kind: "rect", w: 2.5, h: 4 }],
    ["wrong kind", { kind: "triangle", a: 50, b: 60 }],
    ["extra field", { kind: "rect", w: 8, h: 5, unit: "cm" }],
    ["string number", { kind: "rect", w: "8", h: 5 }],
  ])("rejects a rectangle figure with a %s", (_label, figure) => {
    expect(verifyMathProblem({ ...rect(8, 5), figure } as never).valid).toBe(false)
  })

  it("rejects angles that add up to 180 or more", () => {
    expect(errorsOf(triangle(90, 90))).toContain("less than 180")
    expect(errorsOf(triangle(100, 80))).toContain("less than 180")
  })
})

describe("geometry helpers", () => {
  it("answers from the figure", () => {
    expect(geometryAnswer("rectangle_area", { kind: "rect", w: 9, h: 4 })).toBe(36)
    expect(
      geometryAnswer("triangle_third_angle", { kind: "triangle", a: 50, b: 60 }),
    ).toBe(70)
    expect(isGeometryFamily("rectangle_area")).toBe(true)
    expect(isGeometryFamily("ratio")).toBe(false)
  })

  it("checks the question text against the figure", () => {
    const tri = { kind: "triangle", a: 50, b: 60 }

    expect(geometryPromptErrors("rectangle_area", { kind: "rect", w: 8, h: 5 }, "What is the area of this rectangle?")).toEqual([])
    expect(geometryPromptErrors("rectangle_area", { kind: "rect", w: 8, h: 5 }, "How big is it?")).toHaveLength(1)
    expect(
      geometryPromptErrors("triangle_third_angle", tri, "Two angles of this triangle are 50° and 60°. What is the third angle?"),
    ).toEqual([])
    expect(
      geometryPromptErrors("triangle_third_angle", tri, "Two angles of this triangle are 50° and 70°. What is the third angle?"),
    ).toEqual(["The angles in the question text do not match the figure."])
    expect(
      geometryPromptErrors("triangle_third_angle", tri, "What is the third angle?"),
    ).toHaveLength(1)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/common exec vitest run test/geometry.test.ts`
Expected: FAIL: `GEOMETRY_CONSTRAINTS` / `geometryAnswer` are not exported.

- [ ] **Step 3: Implement** `packages/common/src/math/geometry.ts`

```ts
/** A figure a generated geometry question carries. Whole numbers only. */
export type GeometryFigure =
  | { readonly kind: "rect"; readonly w: number; readonly h: number }
  | { readonly kind: "triangle"; readonly a: number; readonly b: number }

export type GeometryFamily = "rectangle_area" | "triangle_third_angle"

/** How a correct choice is written; the figure checker compares these exactly. */
export const GEOMETRY_ANSWER_SUFFIX: Record<GeometryFamily, string> = {
  rectangle_area: " cm²",
  triangle_third_angle: "°",
}
export const GEOMETRY_CONSTRAINTS: Record<
  GeometryFamily,
  { min: number; max: number; nonNegative: boolean }
> = {
  rectangle_area: { min: 0, max: 500, nonNegative: true },
  triangle_third_angle: { min: 0, max: 180, nonNegative: true },
}
export const GEOMETRY_TAG: Record<GeometryFamily, string> = {
  rectangle_area: "area",
  triangle_third_angle: "angles",
}

export function isGeometryFamily(family: string): family is GeometryFamily {
  return family === "rectangle_area" || family === "triangle_third_angle"
}

const whole = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0

/** Returns the figure when it fits the family exactly, otherwise throws. */
export function geometryFigure(
  family: GeometryFamily,
  figure: unknown,
): GeometryFigure {
  if (typeof figure !== "object" || figure === null || Array.isArray(figure)) {
    throw new Error("a figure is required")
  }

  const record = figure as Record<string, unknown>
  const kind = family === "rectangle_area" ? "rect" : "triangle"
  const keys = kind === "rect" ? "h,kind,w" : "a,b,kind"

  if (record.kind !== kind || Object.keys(record).sort().join() !== keys) {
    throw new Error("the figure does not fit the question family")
  }

  if (kind === "rect") {
    const { w, h } = record

    if (!whole(w) || !whole(h)) {
      throw new Error("figure sizes must be whole numbers above zero")
    }

    return { kind, w, h }
  }

  const { a, b } = record

  if (!whole(a) || !whole(b)) {
    throw new Error("figure sizes must be whole numbers above zero")
  }

  if (a + b >= 180) {
    throw new Error("the angles must add up to less than 180")
  }

  return { kind, a, b }
}

/** The answer, recomputed from the figure's own numbers. */
export function geometryAnswer(family: GeometryFamily, figure: unknown): number {
  const f = geometryFigure(family, figure)

  return f.kind === "rect" ? f.w * f.h : 180 - f.a - f.b
}

/**
 * Checks the question text for what the learner needs to see. The wording
 * must say what is asked, and a triangle's text must repeat its two angles.
 */
export function geometryPromptErrors(
  family: GeometryFamily,
  figure: unknown,
  prompt: string,
): string[] {
  const f = geometryFigure(family, figure)
  const text = prompt.toLowerCase()

  if (f.kind === "rect") {
    return text.includes("area")
      ? []
      : ["The question text does not ask for the area."]
  }

  return text.includes("third angle") &&
    text.includes(`${f.a}°`) &&
    text.includes(`${f.b}°`)
    ? []
    : ["The angles in the question text do not match the figure."]
}
```

- [ ] **Step 4: Wire the verifier** (`packages/common/src/math/verify.ts`)

Add after the leading comment lines (line 3), before `export type MathAst`:

```ts
import {
  geometryAnswer,
  geometryFigure,
  isGeometryFamily,
  type GeometryFamily,
  type GeometryFigure,
} from "./geometry.js"

```

In `MathProblemSpec`, extend the family union and add the figure:

```ts
export interface MathProblemSpec {
  family:
    | "fraction_addition"
    | "percentage_of_quantity"
    | "ratio"
    | "linear_equation"
    | "rectangle_area"
    | "triangle_third_angle"
  seed: string
  variables: Record<string, number>
  expression: MathAst
  answer: MathAnswer
  constraints: { min: number; max: number; nonNegative: boolean }
  choices?: Array<{ answer: MathAnswer; isCorrect: boolean }>
  /** Only the geometry families carry one; the verifier recomputes from it. */
  figure?: GeometryFigure
}
```

Add above `function solve`:

```ts
function expectGeometryExpression(
  family: GeometryFamily,
  ast: MathAst,
  figure: unknown,
): void {
  const f = geometryFigure(family, figure)
  const same = (node: MathAst, value: number) =>
    node.kind === "integer" && node.value === value
  const matches =
    f.kind === "rect"
      ? ast.kind === "multiply" && same(ast.left, f.w) && same(ast.right, f.h)
      : ast.kind === "subtract" &&
        ast.left.kind === "subtract" &&
        same(ast.left.left, 180) &&
        same(ast.left.right, f.a) &&
        same(ast.right, f.b)

  if (!matches) {
    throw new Error("expression does not match the figure")
  }
}

```

In `solve`, replace the tail of the family chain and the final return. The block that currently reads

```ts
  } else {
    throw new Error("unsupported family")
  }

  return evaluate(ast, {
    variable: null,
    constraints: spec.constraints,
    budget: { nodes: 0 },
  }).constant
}
```

becomes

```ts
  } else if (isGeometryFamily(spec.family)) {
    expectGeometryExpression(spec.family, ast, spec.figure)
  } else {
    throw new Error("unsupported family")
  }

  const value = evaluate(ast, {
    variable: null,
    constraints: spec.constraints,
    budget: { nodes: 0 },
  }).constant

  if (isGeometryFamily(spec.family)) {
    const fromFigure = rational(
      numberInteger(geometryAnswer(spec.family, spec.figure)),
      1n,
    )

    if (!equal(value, fromFigure)) {
      throw new Error("expression does not match the figure")
    }
  }

  return value
}
```

In `verifyMathProblem`, after the `variables` loop (just before `const actual = solve(spec)`) add:

```ts
    if (spec.figure !== undefined && !isGeometryFamily(spec.family)) {
      throw new Error("unexpected figure")
    }

```

and replace the mismatch throw:

```ts
    if (!equal(actual, expected)) {
      throw new Error(
        isGeometryFamily(spec.family)
          ? "answer does not match the figure"
          : "answer does not match expression",
      )
    }
```

Export from `packages/common/src/index.ts` (after `export * from "./math/verify.js"`):

```ts
export * from "./math/geometry.js"
```

- [ ] **Step 5: Run to verify it passes, and that the old verifier suite still does**

Run: `pnpm --filter @pp/common exec vitest run test/geometry.test.ts test/math-verify.test.ts`
Expected: PASS (both files). Mutation check, once, then revert: in `verifyMathProblem` delete the `expectGeometryExpression` call; the "recomputes from the figure" test must fail.

- [ ] **Step 6: Commit**

```bash
git add packages/common/src/math packages/common/src/index.ts packages/common/test/geometry.test.ts
git commit -m "feat(common): geometry families verified against their figure"
```

---

### Task 2: Migration 1020: geometry families own a content hash

**Files:**
- Create: `packages/db/migrations/1020_geometry_math_families.cjs`
- Create: `packages/db/test/math-geometry.test.ts`
- Modify: `docs/db/schema.sql` (the function text, mirrored by hand like every migration)

**Interfaces:**
- Consumes: Task 1's `GeometryFigure`/spec shape.
- Produces: `math_candidate_content_hash(spec jsonb)` returns a hash for `rectangle_area` and `triangle_third_angle` (it returned NULL for any family outside its list, which made `writeCandidate` insert a NULL `content_hash` and fail). The hash input stays `[family, normalised expression]`, so the existing four families hash exactly as before. Test helpers in `test/math-geometry.test.ts` (module-private, reused by Tasks 3 to 5 because they append to the same file): `rectSpec(w,h)`, `rectPresentation(w,h)`, `geoRequest`.

- [ ] **Step 1: Write the failing test** (`packages/db/test/math-geometry.test.ts`)

```ts
import { GEOMETRY_CONSTRAINTS, type MathProblemSpec } from "@pp/common"
import type pg from "pg"
import { expect, it, vi } from "vitest"
import {
  createGenerationRequest,
  insertGenerationCandidate,
  type CandidatePresentation,
} from "../src/admin.js"
import { withDatabase } from "./helpers/database.js"

vi.setConfig({ testTimeout: 30_000 })

const int = (value: number) => ({ kind: "integer" as const, value })
const ans = (n: number) => ({
  kind: "integer" as const,
  numerator: n,
  denominator: 1,
})
const text = (value: string) => ({ kind: "text" as const, value })
const math = (tex: string) => ({ kind: "math" as const, tex, display: false })

const geoRequest = {
  parameters: {
    templateCode: "rectangle-area-v1",
    count: 2,
    curriculumBrief: {
      level: "primary-step-1",
      objectiveTags: ["area"],
      language: "en",
      difficulty: "introductory",
      solutionPolicy: "after_test",
    },
  },
  provider: "test",
  model: "math",
  promptTemplateVersion: "1",
  seed: "geo",
}

/** Rectangle spec with four choices; the correct one is first. */
function rectSpec(w: number, h: number): MathProblemSpec {
  const wrong = [2 * (w + h), w + h, w * h + w]

  return {
    family: "rectangle_area",
    seed: `geo:${w}x${h}`,
    variables: {},
    expression: { kind: "multiply", left: int(w), right: int(h) },
    answer: ans(w * h),
    constraints: GEOMETRY_CONSTRAINTS.rectangle_area,
    figure: { kind: "rect", w, h },
    choices: [w * h, ...wrong].map((n, i) => ({
      answer: ans(n),
      isCorrect: i === 0,
    })),
  }
}

function rectPresentation(w: number, h: number): CandidatePresentation {
  const spec = rectSpec(w, h)

  return {
    promptBlocks: [text("What is the area of this rectangle?")],
    choices: (spec.choices ?? []).map((c) => ({
      label: `${c.answer.numerator} cm²`,
      labelBlocks: [text(`${c.answer.numerator} cm²`)],
      isCorrect: c.isCorrect,
    })),
    solutionBlocks: [
      text("Area is length times width."),
      math(`${w} \\times ${h} = ${w * h}`),
    ],
  }
}

it("gives a geometry candidate a content hash and enforces the duplicate rule", async () => {
  await withDatabase(async (pool) => {
    const job = await createGenerationRequest(pool, geoRequest)
    const first = await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: rectSpec(8, 5),
      presentation: rectPresentation(8, 5),
    })
    const again = await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: { ...rectSpec(8, 5), seed: "other-seed" },
      presentation: rectPresentation(8, 5),
    })
    const swapped = await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: rectSpec(5, 8),
      presentation: rectPresentation(5, 8),
    })

    expect(first.status).toBe("in_review")
    expect(first.contentHash).toMatch(/^[0-9a-f]{64}$/u)
    expect(again).toMatchObject({
      status: "rejected",
      validation: { source: "duplicate", duplicateContentHash: first.contentHash },
    })
    expect(swapped.status).toBe("in_review")
    expect(swapped.contentHash).not.toBe(first.contentHash)
  })
})

it("still returns no hash for a family it does not know", async () => {
  await withDatabase(async (pool) => {
    const { rows } = await pool.query<{ known: string | null; unknown: string | null }>(
      `SELECT math_candidate_content_hash($1::jsonb) AS known,
              math_candidate_content_hash($2::jsonb) AS unknown`,
      [
        JSON.stringify(rectSpec(8, 5)),
        JSON.stringify({ ...rectSpec(8, 5), family: "circle_area" }),
      ],
    )

    expect(rows[0].known).toMatch(/^[0-9a-f]{64}$/u)
    expect(rows[0].unknown).toBeNull()
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/db exec vitest run test/math-geometry.test.ts`
Expected: FAIL: the first test throws a `not-null` violation on `ai_generation_candidate.content_hash` (the function returns NULL for `rectangle_area`).

- [ ] **Step 3: Write the migration** (`packages/db/migrations/1020_geometry_math_families.cjs`)

```js
/* eslint-disable camelcase, typescript/no-unsafe-call, typescript/no-unsafe-member-access */
exports.shorthands = undefined

// Only the family allow-list changes; the normaliser (integer, subtract and
// multiply are already supported) and the hash input are untouched, so every
// existing candidate keeps its hash.
exports.up = (pgm) => {
  pgm.sql(`
CREATE OR REPLACE FUNCTION math_candidate_content_hash(spec jsonb) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
    SELECT encode(sha256(convert_to(jsonb_build_array(spec->'family', expression)::text, 'UTF8')), 'hex')
      FROM math_candidate_expression(spec->'expression') expression
     WHERE expression IS NOT NULL AND spec->>'family' IN
           ('fraction_addition', 'percentage_of_quantity', 'ratio', 'linear_equation',
            'rectangle_area', 'triangle_third_angle');
$$;
  `)
}

exports.down = (pgm) => {
  pgm.sql(`
CREATE OR REPLACE FUNCTION math_candidate_content_hash(spec jsonb) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
    SELECT encode(sha256(convert_to(jsonb_build_array(spec->'family', expression)::text, 'UTF8')), 'hex')
      FROM math_candidate_expression(spec->'expression') expression
     WHERE expression IS NOT NULL AND spec->>'family' IN
           ('fraction_addition', 'percentage_of_quantity', 'ratio', 'linear_equation');
$$;
  `)
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/db exec vitest run test/math-geometry.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Mirror the function in the schema document**

In `docs/db/schema.sql`, in `CREATE FUNCTION math_candidate_content_hash`, replace the line `           ('fraction_addition', 'percentage_of_quantity', 'ratio', 'linear_equation');` with

```sql
           ('fraction_addition', 'percentage_of_quantity', 'ratio', 'linear_equation',
            'rectangle_area', 'triangle_third_angle');
```

Run: `grep -n "triangle_third_angle" docs/db/schema.sql`
Expected: one line.

- [ ] **Step 6: Commit**

```bash
git add packages/db/migrations/1020_geometry_math_families.cjs packages/db/test/math-geometry.test.ts docs/db/schema.sql
git commit -m "feat(db): geometry math families own a canonical content hash"
```

---

### Task 3: Repository reads: figure and family on summaries, request counts, candidate page

**Files:**
- Modify: `packages/db/src/repositories/math-generation.repository.ts`, `packages/db/src/admin.ts`
- Test: `packages/db/test/math-geometry.test.ts` (append)

**Interfaces:**
- Consumes: Task 2 helpers; `InvalidCursorError` from `catalog.repository.js`.
- Produces from `@pp/db/admin`:
  - `CandidateSummary` gains `family: string | null` and `figure: GeometryFigure | null` (both read from `canonical_spec`).
  - `GenerationRequestListItem extends GenerationRequest { candidateCount: number; validCount: number; inReviewCount: number }`; `listGenerationRequests` now returns `{ items: GenerationRequestListItem[]; nextCursor }`.
  - `CandidateStatus = CandidateSummary["status"]`; `CandidateFilter { status?: CandidateStatus; requestId?: string; unimported?: boolean }`;
    `listCandidatePage(db, filter, page?: AdminPagination): Promise<{ items: CandidateSummary[]; nextCursor: string | null }>`. Order: `in_review` oldest first, any other filter newest first; `nextCursor` is the last item's ID; a malformed cursor throws `InvalidCursorError("bad_cursor")`. `unimported: true` keeps only candidates with no `test_version_id`.

- [ ] **Step 1: Write the failing tests** (append to `test/math-geometry.test.ts`; add to the import list `listCandidatePage`, `listCandidates`, `listGenerationRequests`, `reviewCandidate` from `../src/admin.js` and `InvalidCursorError` from `../src/repositories/catalog.repository.js`)

```ts
it("reports family and figure on every candidate summary", async () => {
  await withDatabase(async (pool) => {
    const job = await createGenerationRequest(pool, geoRequest)
    await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: rectSpec(8, 5),
      presentation: rectPresentation(8, 5),
    })
    await insertGenerationCandidate(pool, {
      requestId: job.id,
      providerFailure: "Provider request failed",
    })

    expect(await listCandidates(pool, job.id)).toMatchObject([
      { family: "rectangle_area", figure: { kind: "rect", w: 8, h: 5 } },
      { family: null, figure: null },
    ])
  })
})

it("counts candidates on each listed request", async () => {
  await withDatabase(async (pool) => {
    const job = await createGenerationRequest(pool, geoRequest)
    await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: rectSpec(8, 5),
      presentation: rectPresentation(8, 5),
    })
    await insertGenerationCandidate(pool, {
      requestId: job.id,
      providerFailure: "Provider request failed",
    })
    const empty = await createGenerationRequest(pool, { ...geoRequest, seed: "e" })

    const page = await listGenerationRequests(pool)

    expect(page.items.find((r) => r.id === job.id)).toMatchObject({
      candidateCount: 2,
      validCount: 1,
      inReviewCount: 1,
    })
    expect(page.items.find((r) => r.id === empty.id)).toMatchObject({
      candidateCount: 0,
      validCount: 0,
      inReviewCount: 0,
    })
  })
})

it("pages candidates across requests by status, oldest first for the review queue", async () => {
  await withDatabase(async (pool) => {
    const a = await createGenerationRequest(pool, geoRequest)
    const b = await createGenerationRequest(pool, { ...geoRequest, seed: "b" })
    const ids: string[] = []

    for (const [job, w] of [[a, 8], [a, 9], [b, 10]] as const) {
      const row = await insertGenerationCandidate(pool, {
        requestId: job.id,
        canonicalSpec: rectSpec(w, 4),
        presentation: rectPresentation(w, 4),
      })
      ids.push(row.id)
    }

    await reviewCandidate(pool, { candidateId: ids[2], decision: "approved", reviewerSubject: "r" })

    const first = await listCandidatePage(pool, { status: "in_review" }, { limit: 1, cursor: null })

    expect(first.items.map((c) => c.id)).toEqual([ids[0]])
    expect(first.nextCursor).toBe(ids[0])

    const second = await listCandidatePage(pool, { status: "in_review" }, { limit: 1, cursor: first.nextCursor })

    expect(second.items.map((c) => c.id)).toEqual([ids[1]])
    expect(second.nextCursor).toBeNull()
    expect((await listCandidatePage(pool, { requestId: b.id })).items.map((c) => c.id)).toEqual([ids[2]])
    expect((await listCandidatePage(pool, { status: "approved", unimported: true })).items.map((c) => c.id)).toEqual([ids[2]])
    await expect(
      listCandidatePage(pool, {}, { limit: 5, cursor: "not-a-uuid" }),
    ).rejects.toBeInstanceOf(InvalidCursorError)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/db exec vitest run test/math-geometry.test.ts`
Expected: FAIL: `listCandidatePage` is not exported; the first test sees no `family`.

- [ ] **Step 3: Implement** in `math-generation.repository.ts`

Add `type GeometryFigure` to the `@pp/common` import. Extend the summary and the columns:

```ts
export interface CandidateSummary {
  // ...existing fields unchanged, then:
  family: string | null
  figure: GeometryFigure | null
}
```

```ts
const candidateColumns = `id, request_id AS "requestId", status, content_hash AS "contentHash",
  prompt_blocks AS "promptBlocks", choices, solution_blocks AS "solutionBlocks",
  validator_reports->'validation' AS validation, validator_reports->>'reviewReason' AS "reviewReason",
  reviewer_subject AS "reviewerSubject", reviewed_at AS "reviewedAt",
  test_version_id AS "testVersionId", created_at AS "createdAt",
  canonical_spec->>'family' AS family, canonical_spec->'figure' AS figure`
```

Replace `listGenerationRequests` (same cursor rules; only the SELECT and the row type change):

```ts
export interface GenerationRequestListItem extends GenerationRequest {
  candidateCount: number
  validCount: number
  inReviewCount: number
}

const UUID_TEXT = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/iu

export async function listGenerationRequests(
  db: PgQueryable,
  page: AdminPagination = { limit: 25, cursor: null },
) {
  const { limit, cursor } = adminPaginationSchema.parse(page)

  if (cursor !== null && !UUID_TEXT.test(cursor)) {
    throw new InvalidCursorError("bad_cursor")
  }

  const { rows } = await db.query<GenerationRequestListItem>(
    `SELECT ${requestColumns},
        (SELECT count(*)::int FROM ai_generation_candidate c
          WHERE c.request_id = r.id) AS "candidateCount",
        (SELECT count(*)::int FROM ai_generation_candidate c
          WHERE c.request_id = r.id
            AND c.validator_reports #> '{validation,valid}' = 'true'::jsonb) AS "validCount",
        (SELECT count(*)::int FROM ai_generation_candidate c
          WHERE c.request_id = r.id AND c.status = 'in_review') AS "inReviewCount"
       FROM ai_generation_request r
      WHERE $1::uuid IS NULL OR (r.created_at, r.id) <
          (SELECT created_at, id FROM ai_generation_request WHERE id = $1)
      ORDER BY r.created_at DESC, r.id DESC LIMIT $2`,
    [cursor, limit + 1],
  )
  const items = rows.slice(0, limit)

  return { items, nextCursor: rows.length > limit ? items[limit - 1].id : null }
}
```

Add after `listCandidates`:

```ts
export type CandidateStatus = CandidateSummary["status"]

export interface CandidateFilter {
  status?: CandidateStatus
  requestId?: string
  unimported?: boolean
}

/**
 * Candidates across requests, for the review queue and the "make a quiz"
 * picker. The review queue works oldest first so "next" is stable; every other
 * status lists newest first.
 */
export async function listCandidatePage(
  db: PgQueryable,
  filter: CandidateFilter,
  page: AdminPagination = { limit: 25, cursor: null },
) {
  const { limit, cursor } = adminPaginationSchema.parse(page)

  if (cursor !== null && !UUID_TEXT.test(cursor)) {
    throw new InvalidCursorError("bad_cursor")
  }

  const oldestFirst = filter.status === "in_review"
  const order = oldestFirst ? "ASC" : "DESC"
  const after = oldestFirst ? ">" : "<"
  const { rows } = await db.query<CandidateSummary>(
    `SELECT ${candidateColumns} FROM ai_generation_candidate c
      WHERE ($1::text IS NULL OR c.status = $1)
        AND ($2::uuid IS NULL OR c.request_id = $2)
        AND (NOT $3::boolean OR c.test_version_id IS NULL)
        AND ($4::uuid IS NULL OR (c.created_at, c.id) ${after}
              (SELECT created_at, id FROM ai_generation_candidate WHERE id = $4))
      ORDER BY c.created_at ${order}, c.id ${order} LIMIT $5`,
    [
      filter.status ?? null,
      filter.requestId ?? null,
      filter.unimported ?? false,
      cursor,
      limit + 1,
    ],
  )
  const items = rows.slice(0, limit)

  return { items, nextCursor: rows.length > limit ? items[limit - 1].id : null }
}
```

`packages/db/src/admin.ts`: add `listCandidatePage` to the value export list and `type GenerationRequestListItem, type CandidateStatus, type CandidateFilter` to the type exports (both from `./repositories/math-generation.repository.js`).

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/db exec vitest run test/math-geometry.test.ts test/math-generation.repository.test.ts`
Expected: PASS. If an existing assertion that compares a whole summary with `toEqual` now fails on `family`/`figure`, add `family: null, figure: null` to that expectation (the existing file uses `toMatchObject`, so none is expected).

- [ ] **Step 5: Commit**

```bash
git add packages/db/src packages/db/test/math-geometry.test.ts
git commit -m "feat(db): candidate figure and family, request counts, cross-request candidate page"
```

---

### Task 4: Repository: replacement request for "Ask again" and the taken-problem check

**Files:**
- Modify: `packages/db/src/repositories/math-generation.repository.ts`, `packages/db/src/admin.ts`
- Test: `packages/db/test/math-geometry.test.ts` (append)

**Interfaces:**
- Consumes: Task 3's `UUID_TEXT`.
- Produces:
  - `createReplacementGenerationRequest(db: PgQueryable, candidateId: string): Promise<GenerationRequest | null>`: inserts a `queued` request that copies the candidate's request (template, provider, model, prompt template version), with `parameters.count = 1`, `parameters.replacesCandidateId = <candidateId>` and a fresh random seed. Returns `null` for an unknown candidate. It does not change the candidate (the caller does, in the same transaction).
  - `isMathProblemTaken(db: PgQueryable, spec: MathProblemSpec): Promise<boolean>`: true when a candidate already owns the spec's content hash.

- [ ] **Step 1: Write the failing tests** (append; import `createReplacementGenerationRequest`, `isMathProblemTaken` from `../src/admin.js`)

```ts
it("queues a one-question replacement that copies its source request", async () => {
  await withDatabase(async (pool) => {
    const job = await createGenerationRequest(pool, geoRequest)
    const candidate = await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: rectSpec(8, 5),
      presentation: rectPresentation(8, 5),
    })

    const replacement = await createReplacementGenerationRequest(pool, candidate.id)

    expect(replacement).toMatchObject({
      status: "queued",
      provider: "test",
      model: "math",
      promptTemplateVersion: "1",
      parameters: {
        templateCode: "rectangle-area-v1",
        count: 1,
        replacesCandidateId: candidate.id,
      },
    })
    expect(replacement?.seed).not.toBe(job.seed)
    expect(replacement?.id).not.toBe(job.id)
    expect(
      await createReplacementGenerationRequest(pool, "00000000-0000-4000-8000-000000000000"),
    ).toBeNull()
  })
})

it("knows which problems the queue already holds", async () => {
  await withDatabase(async (pool) => {
    const job = await createGenerationRequest(pool, geoRequest)
    await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: rectSpec(8, 5),
      presentation: rectPresentation(8, 5),
    })

    expect(await isMathProblemTaken(pool, rectSpec(8, 5))).toBe(true)
    expect(await isMathProblemTaken(pool, { ...rectSpec(8, 5), seed: "x" })).toBe(true)
    expect(await isMathProblemTaken(pool, rectSpec(9, 5))).toBe(false)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/db exec vitest run test/math-geometry.test.ts`
Expected: FAIL: the two functions are not exported.

- [ ] **Step 3: Implement** (append to `math-generation.repository.ts`)

```ts
/**
 * "Ask again": a new queued request for one replacement question. The seed is
 * random so the replacement is a different draw; the service skips problems
 * the queue already holds, so it is never the one the admin turned down.
 */
export async function createReplacementGenerationRequest(
  db: PgQueryable,
  candidateId: string,
): Promise<GenerationRequest | null> {
  const { rows } = await db.query<GenerationRequest>(
    `INSERT INTO ai_generation_request
       (template_id, parameters, provider, model, prompt_template_version, seed)
     SELECT r.template_id,
            r.parameters || jsonb_build_object('count', 1, 'replacesCandidateId', c.id::text),
            r.provider, r.model, r.prompt_template_version, gen_random_uuid()::text
       FROM ai_generation_candidate c JOIN ai_generation_request r ON r.id = c.request_id
      WHERE c.id = $1
     RETURNING ${requestColumns}`,
    [candidateId],
  )

  return rows.at(0) ?? null
}

/** True when some candidate already owns this problem's canonical hash. */
export async function isMathProblemTaken(
  db: PgQueryable,
  spec: MathProblemSpec,
): Promise<boolean> {
  const { rows } = await db.query<{ taken: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM ai_generation_candidate
                     WHERE content_hash = math_candidate_content_hash($1::jsonb)) AS taken`,
    [JSON.stringify(spec)],
  )

  return rows[0].taken
}
```

Export both from `packages/db/src/admin.ts` (value list).

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/db exec vitest run test/math-geometry.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src packages/db/test/math-geometry.test.ts
git commit -m "feat(db): replacement request for Ask again and the taken-problem check"
```

---

### Task 5: Import: geometry section, figure, units, quiz-exists guard, audit actor

**Files:**
- Modify: `packages/db/src/repositories/test-import.repository.ts`, `packages/db/src/admin.ts`
- Test: `packages/db/test/math-geometry.test.ts` (append)

**Interfaces:**
- Consumes: Task 1 (`isGeometryFamily`, `GEOMETRY_ANSWER_SUFFIX`, `GEOMETRY_TAG`), plan 1's `insertAdminAudit(db, actor, entry)` and `AuditActor` (`./admin-audit.repository.js`), plan 2 (P2-2).
- Produces:
  - `importApprovedMathCandidates(pool, input)` where `input` gains `clientId?: string | null` (existing callers pass only `adminSubject`; `clientId` then records as `null`). All candidates geometry: one section of type `geometry`; otherwise `math`. Each geometry question carries `figure` and one tag (`area` or `angles`). A choice label must read exactly `<number><suffix>` (`40 cm²`, `70°`) and agree with the canonical choice.
  - `class MathImportQuizExistsError extends Error` (thrown when `slug` already exists, before anything is written).
  - `blocksCanBeShown(blocks: ContentBlock[]): boolean`, the KaTeX/safety policy the import enforces (Task 8 uses it for the "Formulas can be shown" check).
  - The import audit row is `math_candidates_imported` / `test_version`, metadata `{ candidateIds, clientId }`, written by `insertAdminAudit` in the import transaction.

- [ ] **Step 1: Write the failing tests** (append; add imports `importApprovedMathCandidates`, `InvalidMathCandidateImportError`, `MathImportQuizExistsError`, `reviewCandidate` from `../src/admin.js`)

```ts
async function approvedRect(
  pool: pg.Pool,
  requestId: string,
  w: number,
  h: number,
  mutate: (p: CandidatePresentation) => CandidatePresentation = (p) => p,
) {
  const row = await insertGenerationCandidate(pool, {
    requestId,
    canonicalSpec: rectSpec(w, h),
    presentation: mutate(rectPresentation(w, h)),
  })
  await reviewCandidate(pool, {
    candidateId: row.id,
    decision: "approved",
    reviewerSubject: "reviewer",
  })

  return row.id
}
const importInput = (candidateIds: string[], slug = "shape-practice") => ({
  candidateIds,
  adminSubject: "admin-1",
  clientId: "quiz-admin-web",
  title: "Shape Practice",
  slug,
  durationSeconds: 600,
  level: "primary-step-1" as const,
})

it("imports geometry candidates into a geometry section with figure, tags and worked solution", async () => {
  await withDatabase(async (pool) => {
    const job = await createGenerationRequest(pool, geoRequest)
    const ids = [await approvedRect(pool, job.id, 8, 5), await approvedRect(pool, job.id, 9, 4)]

    const result = await importApprovedMathCandidates(pool, importInput(ids))

    const sections = await pool.query(
      "SELECT type FROM test_section WHERE test_version_id=$1",
      [result.versionId],
    )
    const questions = await pool.query(
      `SELECT q.question_key, q.figure, (SELECT array_agg(tag) FROM question_tag t WHERE t.question_id=q.id) AS tags,
              (SELECT array_agg(label ORDER BY ordinal) FROM choice c WHERE c.question_id=q.id) AS labels
         FROM question q WHERE q.test_version_id=$1 ORDER BY q.ordinal`,
      [result.versionId],
    )
    const locked = await pool.query(
      `SELECT canonical_spec->'figure' AS figure, solution_blocks, after_test_solution_hash IS NOT NULL AS has_hash
         FROM question_math m JOIN question q ON q.id=m.question_id
        WHERE q.test_version_id=$1 ORDER BY q.ordinal`,
      [result.versionId],
    )
    const audit = await pool.query(
      "SELECT admin_subject, metadata FROM admin_audit_log WHERE action='math_candidates_imported'",
    )

    expect(sections.rows).toEqual([{ type: "geometry" }])
    expect(questions.rows.map((r) => [r.question_key, r.figure, r.tags])).toEqual([
      ["q1", { kind: "rect", w: 8, h: 5 }, ["area"]],
      ["q2", { kind: "rect", w: 9, h: 4 }, ["area"]],
    ])
    expect(questions.rows[0].labels[0]).toBe("40 cm²")
    expect(locked.rows[0]).toMatchObject({
      figure: { kind: "rect", w: 8, h: 5 },
      has_hash: true,
    })
    expect(locked.rows[0].solution_blocks).toHaveLength(2)
    expect(audit.rows).toEqual([
      { admin_subject: "admin-1", metadata: { candidateIds: ids, clientId: "quiz-admin-web" } },
    ])
  })
})

it("opens a math section for a mixed selection and keeps each figure", async () => {
  await withDatabase(async (pool) => {
    const job = await createGenerationRequest(pool, geoRequest)
    const geometry = await approvedRect(pool, job.id, 8, 5)
    const ratio = await insertGenerationCandidate(pool, {
      requestId: job.id,
      canonicalSpec: {
        family: "ratio",
        seed: "r",
        variables: {},
        expression: { kind: "divide", left: int(6), right: int(8) },
        answer: { kind: "rational", numerator: 3, denominator: 4 },
        constraints: { min: 0, max: 10, nonNegative: true },
      },
      presentation: {
        promptBlocks: [math("\\frac{6}{8}")],
        choices: [
          { label: "3:4", labelBlocks: [math("\\frac{3}{4}")], isCorrect: true },
          { label: "4:3", labelBlocks: [text("4:3")], isCorrect: false },
        ],
        solutionBlocks: [text("Divide both terms by two.")],
      },
    })
    await reviewCandidate(pool, { candidateId: ratio.id, decision: "approved", reviewerSubject: "r" })

    const result = await importApprovedMathCandidates(pool, importInput([geometry, ratio.id]))

    expect(
      (await pool.query("SELECT type FROM test_section WHERE test_version_id=$1", [result.versionId])).rows,
    ).toEqual([{ type: "math" }])
    expect(
      (await pool.query("SELECT figure FROM question WHERE test_version_id=$1 ORDER BY ordinal", [result.versionId])).rows,
    ).toEqual([{ figure: { kind: "rect", w: 8, h: 5 } }, { figure: null }])
  })
})

it("refuses a tampered figure, a wrong unit and an existing slug, writing nothing", async () => {
  await withDatabase(async (pool) => {
    const job = await createGenerationRequest(pool, geoRequest)
    const tampered = await approvedRect(pool, job.id, 8, 5)
    await pool.query(
      "UPDATE ai_generation_candidate SET canonical_spec = jsonb_set(canonical_spec, '{figure,w}', '9') WHERE id=$1",
      [tampered],
    )
    const unit = await approvedRect(pool, job.id, 9, 4, (p) => ({
      ...p,
      choices: p.choices.map((c) => ({
        ...c,
        label: c.label.replace(" cm²", " cm"),
        labelBlocks: [text(c.label.replace(" cm²", " cm"))],
      })),
    }))
    const good = await approvedRect(pool, job.id, 10, 3)

    await expect(importApprovedMathCandidates(pool, importInput([tampered]))).rejects.toBeInstanceOf(InvalidMathCandidateImportError)
    await expect(importApprovedMathCandidates(pool, importInput([unit]))).rejects.toBeInstanceOf(InvalidMathCandidateImportError)
    expect((await pool.query("SELECT 1 FROM test")).rowCount).toBe(0)

    await importApprovedMathCandidates(pool, importInput([good], "taken"))
    const other = await approvedRect(pool, job.id, 11, 3)

    await expect(importApprovedMathCandidates(pool, importInput([other], "taken"))).rejects.toBeInstanceOf(MathImportQuizExistsError)
    expect((await pool.query("SELECT 1 FROM test_version")).rowCount).toBe(1)
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @pp/db exec vitest run test/math-geometry.test.ts`
Expected: FAIL: `MathImportQuizExistsError` is not exported; the section type is `math` and `figure` is null (needs P2-2).

- [ ] **Step 3: Implement** in `test-import.repository.ts`

Imports: add `GEOMETRY_ANSWER_SUFFIX`, `GEOMETRY_TAG`, `isGeometryFamily` to the `@pp/common` import and `import { insertAdminAudit } from "./admin-audit.repository.js"`.

Input and errors:

```ts
type MathImportInput = Omit<TestDocument, "sections"> & {
  candidateIds: string[]
  adminSubject: string
  clientId?: string | null
}

export class MathImportQuizExistsError extends Error {
  constructor() {
    super("A quiz with this title already exists.")
  }
}

export function blocksCanBeShown(blocks: ContentBlock[]): boolean {
  return hasReviewedContent(blocks)
}
```

Let `displayedAnswer` take the unit suffix (replace its signature and first lines; the rest of the function is unchanged):

```ts
function displayedAnswer(text: string, suffix = ""): MathAnswer {
  const trimmed = text.trim()

  if (suffix !== "" && !trimmed.endsWith(suffix)) {
    throw new InvalidMathCandidateImportError()
  }

  const literal = (suffix === "" ? trimmed : trimmed.slice(0, -suffix.length))
    .replace(/^\\frac\{(-?\d+)\}\{(-?\d+)\}$/u, "$1/$2")
```

In `candidateQuestion`, compute the suffix from the spec and pass it to both `displayedAnswer` calls, and add the figure and tag to the returned question:

```ts
  const family = candidate.canonicalSpec.family
  const geometry = isGeometryFamily(family) ? family : null
  const suffix = geometry ? GEOMETRY_ANSWER_SUFFIX[geometry] : ""
```

(`displayedAnswer(choice.label, suffix)` and `displayedAnswer(blockText(choice.labelBlocks), suffix)`), and

```ts
  return {
    questionKey: `q${ordinal}`,
    prompt: blockText(prompt.data),
    promptBlocks: prompt.data,
    choices: presentation.data,
    type: "single_choice",
    points: 1,
    ...(geometry
      ? { figure: candidate.canonicalSpec.figure, tags: [GEOMETRY_TAG[geometry]] }
      : {}),
  }
```

In `importApprovedMathCandidates`: after the `rows.length` check and before building `questions`:

```ts
    const taken = await tx.query("SELECT 1 FROM test WHERE slug=$1", [input.slug])

    if (taken.rowCount) {
      throw new MathImportQuizExistsError()
    }

    const allGeometry = rows.every((row) => isGeometryFamily(row.canonicalSpec.family))
```

set the section `type: allGeometry ? "geometry" : "math"`, and replace the raw audit insert with:

```ts
    await insertAdminAudit(
      tx,
      { subject: input.adminSubject, clientId: input.clientId ?? null },
      {
        action: "math_candidates_imported",
        resourceType: "test_version",
        resourceId: result.versionId,
        metadata: { candidateIds: input.candidateIds },
      },
    )
```

The input spread into `testDocumentSchema.safeParse({...input, sections})` now also carries `adminSubject`/`clientId`; the schema is non-strict and already ignored `adminSubject`, so no change is needed.

`packages/db/src/admin.ts`: export `MathImportQuizExistsError` and `blocksCanBeShown` from `./repositories/test-import.repository.js`.

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/db exec vitest run test/math-geometry.test.ts test/math-generation.repository.test.ts`
Expected: PASS. The old file passes `adminSubject` only, so its audit calls now write `clientId: null`; it asserts no audit metadata (verify with `grep -n "math_candidates_imported" packages/db/test`).

- [ ] **Step 5: Commit**

```bash
git add packages/db/src packages/db/test/math-geometry.test.ts
git commit -m "feat(db): import geometry candidates with figure, units and a quiz-exists guard"
```

---

Part 1 ends here. Continue with `docs/superpowers/plans/2026-12-02-phase-4-math-generation-b.md` (Task 6 onward).

## Interfaces for the next files

Produced by this file (`@pp/common`, `@pp/db/admin`):
- `GeometryFigure`, `GeometryFamily`, `isGeometryFamily`, `geometryFigure`, `geometryAnswer`, `geometryPromptErrors`, `GEOMETRY_ANSWER_SUFFIX`, `GEOMETRY_CONSTRAINTS`, `GEOMETRY_TAG`; `MathProblemSpec.figure?`, families `rectangle_area` and `triangle_third_angle`.
- `listCandidatePage(db, { status?, requestId?, unimported? }, { limit, cursor })`, `createReplacementGenerationRequest(db, candidateId)`, `isMathProblemTaken(db, spec)`, `blocksCanBeShown(blocks)`, `MathImportQuizExistsError`, `GenerationRequestListItem`, `CandidateStatus`, `CandidateFilter`; `CandidateSummary.family` and `.figure`.
- `importApprovedMathCandidates(pool, { ...document, candidateIds, adminSubject, clientId? })`: geometry section type when every candidate is geometry; figure and tag on each geometry question; audit `math_candidates_imported` through `insertAdminAudit`.
- Migration `1020_geometry_math_families.cjs`.

## Self-review (this file)

- Spec coverage: verifier recomputes the answer from the figure and rejects a mismatched figure (Task 1); geometry candidates can be stored and deduplicated (Task 2); candidate summaries, request counts and the cross-request page the review queue needs (Task 3); the Ask again building blocks (Task 4); import into a Geometry section with the figure, locked solution and audit (Task 5).
- Placeholder scan: every step carries code or an exact command.
- Names: spelled the same in every task of this file and in the interface list above.
