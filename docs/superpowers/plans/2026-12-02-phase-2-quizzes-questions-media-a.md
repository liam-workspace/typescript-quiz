# Phase 2 (a): Quizzes, Questions and Media, the Shared Figure and Draft Contract

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every surface (API, MCP, admin app, learner app) one definition of a geometry figure and of the draft-authoring requests and responses, in `@pp/common`.

**Architecture:** `@pp/common` gets one pure figure module (schema, SVG string, text alternative, answer check), the interchange schema learns `geometry` sections and question figures, and one draft-authoring contract (Zod request schemas and wire types) that the server, the MCP gateway tests and the admin app all import. Nothing here touches a database.

**Tech Stack:** TypeScript (ESM), Zod 4, Vitest 4. These tests need no Docker: `cd packages/common && npx vitest run test/<file>`.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 2: Lifecycle, Draft editing, Concurrency, Publication checks, API, Media upload, Surfaces, Geometry figures, Data; Errors and audit; Testing). Earlier plans, executed before this one: `2026-12-02-phase-1-security-and-admin-mcp.md` (token policy, guards, `AuditActor`/`insertAdminAudit`, `GET /api/admin/me`, MCP read tools and `defineTool`), `2026-12-02-phase-1b-admin-app-split.md` (`packages/admin` shell and API client) and `2026-12-02-phase-1b-part-2-admin-ui-kit-and-screens.md` (UI kit, quizzes/results/learners screens; read its "Interfaces" section first).

**This plan is split by layer into ordered files** (task numbers are continuous, execute in this order):
  - `2026-12-02-phase-2-quizzes-questions-media-a.md`: Tasks 1-3, the shared figure renderer, interchange schema and draft contract in `@pp/common` (this file)
  - `2026-12-02-phase-2-quizzes-questions-media-a2.md`: Tasks 4-8, migration 1018 and the database core: lock and revision, version read, create, archive, delete, revise
  - `2026-12-02-phase-2-quizzes-questions-media-a3.md`: Tasks 9-11, draft editing in the database: settings, sections, groups, questions, reorder
  - `2026-12-02-phase-2-quizzes-questions-media-a4.md`: Tasks 12-15, validation and publish by revision, admin reads, media upload tickets, archived-quiz rules
  - `2026-12-02-phase-2-quizzes-questions-media-a5.md`: Tasks 16-18, the HTTP API: lifecycle, draft content, media library and upload tickets
  - `2026-12-02-phase-2-quizzes-questions-media-a6.md`: Tasks 19-21, audit completeness, OpenAPI and the learner app (geometry and figures)
  - `2026-12-02-phase-2-quizzes-questions-media-b.md`: Tasks 22-26, the MCP write tools
  - `2026-12-02-phase-2-quizzes-questions-media-c.md`: Tasks 27-30, the admin app foundations: API clients, form model, previews, figure editor
  - `2026-12-02-phase-2-quizzes-questions-media-c2.md`: Tasks 31-33, the admin app: editor shell, create/import/export, quiz page and publish
  - `2026-12-02-phase-2-quizzes-questions-media-c3.md`: Tasks 34-36, the admin app: section, group and question forms, questions list
  - `2026-12-02-phase-2-quizzes-questions-media-c4.md`: Tasks 37-39, the admin app: media, the browser upload page, nav and the final gate

**This is the first file of the series.** **This file is continued by `2026-12-02-phase-2-quizzes-questions-media-a2.md`.**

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

1. A figure with extreme sizes (`w: 100000, h: 0.00001`, `r: 0.0001`, `a: 179.9, b: 0.05`) must render finite numbers only: no `NaN`, `Infinity` or `e+` exponents in the SVG. Task 1 (`figure.test.ts`, "extreme sizes").
2. Numbers that look right but are not (`"8"` as a string, `NaN`, `Infinity`, `-0`, a triangle at exactly 180, an angle at 0 or 180, an extra `unit` key) are refused as `invalid_figure`, never drawn. Task 1.
3. A recognised prompt whose marked answer is written differently (`40 cm2`, `40  CM²`, two marked answers in a multi-choice question) must still match when it equals the computed value, and mismatch only when it does not. Task 1 (`figureProblem` table).
4. A stimulus the table would refuse (an audio stimulus with no file, a passage with a media file) is a readable 400 from the schema, never a 500 from a CHECK constraint. Task 3 (`stimulusIssues`).
5. Editor text with an unmatched `$` or an empty formula is refused with a message, never silently dropped into plain text. Task 3 (`inline-math.test.ts`).

## File structure

- `packages/common/src`: create `figure.ts`, `draft-contract.ts`, `inline-math.ts`; modify `interchange/test-document.ts`, `domain/test.ts`, `admin-contract.ts`, `index.ts`.
- `packages/common/test`: create `figure.test.ts`, `test-document-figure.test.ts`, `draft-contract.test.ts`, `inline-math.test.ts`; modify `admin-contract.test.ts`.

---

### Task 1: Figure schema, renderer, text alternative and answer check (`@pp/common`)

**Files:**
- Create: `packages/common/src/figure.ts`
- Modify: `packages/common/src/index.ts`
- Test: `packages/common/test/figure.test.ts`

**Interfaces:**
- Consumes: `zod`.
- Produces (all exported from `@pp/common`):
  - `figureSchema` (Zod) and `type Figure = { kind: "rect"; w: number; h: number } | { kind: "triangle"; a: number; b: number } | { kind: "circle"; r: number } | { kind: "angle"; deg: number | "?" }`
  - `interface FigureRender { readonly svg: string; readonly alt: string; readonly caption: "Not drawn to scale" }`
  - `renderFigure(input: unknown): FigureRender | null` (null when the input is not a valid figure)
  - `figureHtml(input: unknown): string | null` (`<figure class="fig">` + svg + `<figcaption>Not drawn to scale</figcaption>` + `</figure>`)
  - `figureAlt(figure: Figure): string`, `formatSize(n: number): string`
  - `interface FigureProblem { readonly rule: "invalid_figure" | "figure_mismatch"; readonly detail: string }`
  - `figureProblem(question: { prompt: string; choices: ReadonlyArray<{ label: string; isCorrect: boolean }>; figure: unknown }): FigureProblem | null` (null when `figure` is `undefined` or `null`)
  - `expectedAnswer(prompt: string, figure: Figure): string | null`

- [ ] **Step 1: Write the failing test** `packages/common/test/figure.test.ts`

```ts
import { describe, expect, it } from "vitest"
import {
  figureAlt,
  figureHtml,
  figureProblem,
  figureSchema,
  renderFigure,
} from "../src/index.js"

const choices = (labels: string[], correct: number[]) =>
  labels.map((label, i) => ({ label, isCorrect: correct.includes(i) }))

describe("figureSchema", () => {
  it.each([
    { kind: "rect", w: 8, h: 5 },
    { kind: "rect", w: 0.5, h: 100000 },
    { kind: "triangle", a: 50, b: 60 },
    { kind: "triangle", a: 89.9, b: 90 },
    { kind: "circle", r: 6 },
    { kind: "angle", deg: 40 },
    { kind: "angle", deg: "?" },
    { kind: "angle", deg: 179.5 },
  ])("accepts %j", (figure) => {
    expect(figureSchema.safeParse(figure).success).toBe(true)
  })

  it.each([
    { kind: "rect", w: 0, h: 5 },
    { kind: "rect", w: -1, h: 5 },
    { kind: "rect", w: "8", h: 5 },
    { kind: "rect", w: Number.NaN, h: 5 },
    { kind: "rect", w: Number.POSITIVE_INFINITY, h: 5 },
    { kind: "rect", w: -0, h: 5 },
    { kind: "rect", w: 100001, h: 5 },
    { kind: "rect", w: 8, h: 5, unit: "cm" },
    { kind: "triangle", a: 90, b: 90 },
    { kind: "triangle", a: 100, b: 80.5 },
    { kind: "circle", r: 0 },
    { kind: "angle", deg: 0 },
    { kind: "angle", deg: 180 },
    { kind: "angle", deg: "40" },
    { kind: "hexagon", r: 3 },
    null,
    "rect",
  ])("refuses %j", (figure) => {
    expect(figureSchema.safeParse(figure).success).toBe(false)
  })
})

describe("renderFigure", () => {
  it("draws a rectangle with its sizes and describes it", () => {
    const out = renderFigure({ kind: "rect", w: 8, h: 5 })

    expect(out?.alt).toBe(
      "Rectangle, 8 cm long and 5 cm wide. Not drawn to scale.",
    )
    expect(out?.caption).toBe("Not drawn to scale")
    expect(out?.svg).toContain('viewBox="0 0 240 140"')
    expect(out?.svg).toContain('role="img"')
    expect(out?.svg).toContain(`aria-label="${out?.alt}"`)
    expect(out?.svg).toContain(">8 cm<")
    expect(out?.svg).toContain(">5 cm<")
  })

  it("describes every kind", () => {
    expect(figureAlt({ kind: "triangle", a: 50, b: 60 })).toBe(
      "Triangle with angles of 50° and 60° and one angle to find. Not drawn to scale.",
    )
    expect(figureAlt({ kind: "circle", r: 6 })).toBe(
      "Circle with a radius of 6 cm. Not drawn to scale.",
    )
    expect(figureAlt({ kind: "angle", deg: 40 })).toBe(
      "An angle of 40°. Not drawn to scale.",
    )
    expect(figureAlt({ kind: "angle", deg: "?" })).toBe(
      "An angle to find. Not drawn to scale.",
    )
  })

  it("labels an unknown angle with a question mark, not a number", () => {
    expect(renderFigure({ kind: "angle", deg: "?" })?.svg).toContain(">?<")
    expect(renderFigure({ kind: "triangle", a: 50, b: 60 })?.svg).toContain(
      ">?<",
    )
  })

  it.each([
    { kind: "rect", w: 100000, h: 0.00001 },
    { kind: "rect", w: 0.00001, h: 100000 },
    { kind: "circle", r: 0.0001 },
    { kind: "circle", r: 100000 },
    { kind: "triangle", a: 179.9, b: 0.05 },
    { kind: "angle", deg: 0.0001 },
    { kind: "angle", deg: 179.9999 },
  ])("extreme sizes draw finite numbers only: %j", (figure) => {
    const svg = renderFigure(figure)?.svg ?? ""
    const drawn = svg.replace(/aria-label="[^"]*"/u, "")

    expect(svg).not.toBe("")
    expect(drawn).not.toMatch(/NaN|Infinity/u)
    expect(drawn).not.toMatch(/\d[eE][+-]?\d/u)
  })

  it("returns null instead of drawing something wrong", () => {
    expect(renderFigure({ kind: "rect", w: 0, h: 5 })).toBeNull()
    expect(renderFigure(undefined)).toBeNull()
    expect(figureHtml({ kind: "triangle", a: 100, b: 100 })).toBeNull()
  })

  it("wraps the drawing with the visible caption", () => {
    const html = figureHtml({ kind: "circle", r: 6 })

    expect(html?.startsWith('<figure class="fig"><svg')).toBe(true)
    expect(html?.endsWith("<figcaption>Not drawn to scale</figcaption></figure>")).toBe(true)
  })
})

describe("figureProblem", () => {
  const rect = { kind: "rect", w: 8, h: 5 }

  it("is silent without a figure", () => {
    expect(
      figureProblem({ prompt: "Area?", choices: [], figure: undefined }),
    ).toBeNull()
    expect(figureProblem({ prompt: "Area?", choices: [], figure: null })).toBeNull()
  })

  it("reports bad numbers as invalid_figure", () => {
    expect(
      figureProblem({ prompt: "Area?", choices: [], figure: { kind: "rect", w: 0, h: 1 } })
        ?.rule,
    ).toBe("invalid_figure")
  })

  it.each([
    ["What is the area of this rectangle?", "40 cm²"],
    ["What is the area of this rectangle?", "40 cm2"],
    ["What is the area of this rectangle?", "  40   CM²  "],
    ["What is the perimeter of this rectangle?", "26 cm"],
  ])("%s accepts %s", (prompt, label) => {
    expect(
      figureProblem({ prompt, choices: choices([label, "13 cm", "9 cm"], [0]), figure: rect }),
    ).toBeNull()
  })

  it("names the expected answer when the marked one is wrong", () => {
    expect(
      figureProblem({
        prompt: "What is the area of this rectangle?",
        choices: choices(["13 cm²", "40 cm²"], [0]),
        figure: rect,
      }),
    ).toEqual({
      rule: "figure_mismatch",
      detail: "The marked answer does not match the figure. It should be 40 cm².",
    })
  })

  it("a multi-choice question matches when the computed answer is among the marked ones", () => {
    expect(
      figureProblem({
        prompt: "Which are the area of this rectangle?",
        choices: choices(["40 cm²", "13 cm²", "80 cm²"], [0, 1]),
        figure: rect,
      }),
    ).toBeNull()
    expect(
      figureProblem({
        prompt: "Which are the area of this rectangle?",
        choices: choices(["40 cm²", "13 cm²", "80 cm²"], [1, 2]),
        figure: rect,
      })?.rule,
    ).toBe("figure_mismatch")
  })

  it.each([
    [{ kind: "triangle", a: 50, b: 60 }, "What is the third angle?", "70°"],
    [{ kind: "circle", r: 6 }, "What is the diameter of this circle?", "12 cm"],
    [{ kind: "rect", w: 2.5, h: 4 }, "What is the area?", "10 cm²"],
  ])("computes %j", (figure, prompt, answer) => {
    expect(
      figureProblem({ prompt, choices: choices([answer, "1 cm"], [0]), figure }),
    ).toBeNull()
  })

  it("checks the angles quoted in a triangle's text against the figure", () => {
    const figure = { kind: "triangle", a: 50, b: 60 }

    expect(
      figureProblem({
        prompt: "Two angles of this triangle are 55° and 60°. Find x.",
        choices: choices(["a", "b"], [0]),
        figure,
      })?.detail,
    ).toBe("The angles in the question text do not match the figure.")
    expect(
      figureProblem({
        prompt: "Two angles of this triangle are 50° and 60°. Find x.",
        choices: choices(["a", "b"], [0]),
        figure,
      }),
    ).toBeNull()
  })

  it("does not guess at prompts it does not recognise", () => {
    expect(
      figureProblem({
        prompt: "Which shape is shown?",
        choices: choices(["a", "b"], [1]),
        figure: rect,
      }),
    ).toBeNull()
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/common && npx vitest run test/figure.test.ts`
Expected: FAIL (`figureSchema` is not exported from `../src/index.js`).

- [ ] **Step 3: Implement** `packages/common/src/figure.ts`

```ts
import { z } from "zod"

const size = z.number().gt(0).max(100_000)

/**
 * Four figure kinds, drawn from numbers so the picture can never disagree with
 * the question. Units are always cm. Strict objects: an unknown key (a `unit`)
 * is refused rather than silently dropped.
 */
export const figureSchema = z
  .discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("rect"), w: size, h: size }),
    z.strictObject({ kind: z.literal("triangle"), a: size, b: size }),
    z.strictObject({ kind: z.literal("circle"), r: size }),
    z.strictObject({
      kind: z.literal("angle"),
      deg: z.union([z.literal("?"), z.number().gt(0).lt(180)]),
    }),
  ])
  .refine((f) => f.kind !== "triangle" || f.a + f.b < 180, {
    message: "the two angles of a triangle must add up to less than 180",
    path: ["b"],
  })

export type Figure = z.infer<typeof figureSchema>

export interface FigureRender {
  readonly svg: string
  readonly alt: string
  readonly caption: "Not drawn to scale"
}

const CAPTION = "Not drawn to scale" as const

/** Six significant digits, never an exponent for the sizes this app allows. */
export function formatSize(n: number): string {
  return String(Number(n.toPrecision(6)))
}

const n1 = (n: number): string => String(Math.round(n * 10) / 10)

const escapeText = (s: string): string =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")

const label = (x: number, y: number, value: string, anchor = "middle") =>
  `<text x="${n1(x)}" y="${n1(y)}" text-anchor="${anchor}">${escapeText(value)}</text>`

export function figureAlt(f: Figure): string {
  switch (f.kind) {
    case "rect":
      return `Rectangle, ${formatSize(f.w)} cm long and ${formatSize(f.h)} cm wide. ${CAPTION}.`
    case "triangle":
      return `Triangle with angles of ${formatSize(f.a)}° and ${formatSize(f.b)}° and one angle to find. ${CAPTION}.`
    case "circle":
      return `Circle with a radius of ${formatSize(f.r)} cm. ${CAPTION}.`
    case "angle":
      return f.deg === "?"
        ? `An angle to find. ${CAPTION}.`
        : `An angle of ${formatSize(f.deg)}°. ${CAPTION}.`
  }
}

function shapes(f: Figure): string {
  if (f.kind === "rect") {
    const k = Math.min(128 / f.w, 74 / f.h)
    const w = Math.max(40, f.w * k)
    const h = Math.max(30, f.h * k)
    const x = 120 - w / 2
    const y = 62 - h / 2
    const corners = `M${n1(x)} ${n1(y + 9)}h9v-9M${n1(x + w - 9)} ${n1(y)}v9h9M${n1(x + w)} ${n1(y + h - 9)}h-9v9M${n1(x + 9)} ${n1(y + h)}v-9h-9`

    return (
      `<rect class="sh" x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}"/>` +
      `<path class="mk" d="${corners}"/>` +
      label(120, y + h + 20, `${formatSize(f.w)} cm`) +
      label(x + w + 10, 66, `${formatSize(f.h)} cm`, "start")
    )
  }

  if (f.kind === "triangle") {
    return (
      `<path class="sh" d="M36 112 204 112 112 22z"/>` +
      label(74, 104, `${formatSize(f.a)}°`) +
      label(166, 104, `${formatSize(f.b)}°`) +
      label(112, 62, "?")
    )
  }

  if (f.kind === "circle") {
    return (
      `<circle class="sh" cx="120" cy="66" r="52"/><path d="M120 66h52"/>` +
      `<circle class="dot" cx="120" cy="66" r="3"/>` +
      label(146, 58, `${formatSize(f.r)} cm`)
    )
  }

  const degrees = f.deg === "?" ? 55 : f.deg
  const rad = (degrees * Math.PI) / 180
  const ox = 48
  const oy = 112
  const ex = ox + 150 * Math.cos(rad)
  const ey = oy - 150 * Math.sin(rad)
  const ax = ox + 34 * Math.cos(rad)
  const ay = oy - 34 * Math.sin(rad)
  const mx = ox + 52 * Math.cos(rad / 2)
  const my = oy - 52 * Math.sin(rad / 2)

  return (
    `<path class="sh" fill="none" d="M${ox + 170} ${oy}H${ox}L${n1(ex)} ${n1(ey)}"/>` +
    `<path d="M${ox + 34} ${oy}A34 34 0 0 0 ${n1(ax)} ${n1(ay)}"/>` +
    label(mx + 12, my + 6, f.deg === "?" ? "?" : `${formatSize(f.deg)}°`)
  )
}

/** The picture and its text alternative, or null for anything not a valid figure. */
export function renderFigure(input: unknown): FigureRender | null {
  const parsed = figureSchema.safeParse(input)

  if (!parsed.success) {
    return null
  }

  const alt = figureAlt(parsed.data)

  return {
    svg: `<svg class="figsvg" viewBox="0 0 240 140" role="img" aria-label="${escapeText(alt)}">${shapes(parsed.data)}</svg>`,
    alt,
    caption: CAPTION,
  }
}

/** Markup safe to inject: built only from validated numbers. */
export function figureHtml(input: unknown): string | null {
  const out = renderFigure(input)

  return out === null
    ? null
    : `<figure class="fig">${out.svg}<figcaption>${out.caption}</figcaption></figure>`
}

export interface FigureProblem {
  readonly rule: "invalid_figure" | "figure_mismatch"
  readonly detail: string
}

/** The answer a recognised prompt asks for, or null when the prompt is not one. */
export function expectedAnswer(prompt: string, f: Figure): string | null {
  const p = prompt.toLowerCase()

  if (f.kind === "rect" && p.includes("area")) {
    return `${formatSize(f.w * f.h)} cm²`
  }

  if (f.kind === "rect" && p.includes("perimeter")) {
    return `${formatSize(2 * (f.w + f.h))} cm`
  }

  if (f.kind === "triangle" && p.includes("third angle")) {
    return `${formatSize(180 - f.a - f.b)}°`
  }

  if (f.kind === "circle" && p.includes("diameter")) {
    return `${formatSize(2 * f.r)} cm`
  }

  return null
}

const normalise = (s: string): string =>
  s.trim().replace(/\s+/gu, " ").toLowerCase().replace("cm2", "cm²")

export function figureProblem(question: {
  prompt: string
  choices: ReadonlyArray<{ label: string; isCorrect: boolean }>
  figure: unknown
}): FigureProblem | null {
  if (question.figure === undefined || question.figure === null) {
    return null
  }

  const parsed = figureSchema.safeParse(question.figure)

  if (!parsed.success) {
    return {
      rule: "invalid_figure",
      detail:
        "The figure sizes do not work. Sizes must be above zero, and the two angles of a triangle must add up to less than 180.",
    }
  }

  const f = parsed.data
  const want = expectedAnswer(question.prompt, f)

  if (want !== null) {
    const marked = question.choices
      .filter((c) => c.isCorrect)
      .map((c) => normalise(c.label))

    return marked.includes(normalise(want))
      ? null
      : {
          rule: "figure_mismatch",
          detail: `The marked answer does not match the figure. It should be ${want}.`,
        }
  }

  if (
    f.kind === "triangle" &&
    question.prompt.includes("°") &&
    !question.prompt.includes(`${formatSize(f.a)}°`)
  ) {
    return {
      rule: "figure_mismatch",
      detail: "The angles in the question text do not match the figure.",
    }
  }

  return null
}
```

Append to `packages/common/src/index.ts`: `export * from "./figure.js"` (after the `rules.js` line).

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/common && npx vitest run test/figure.test.ts`
Expected: PASS. If the `-0` row passes `gt(0)` unexpectedly, it cannot (`-0 > 0` is false); if `e+` appears for an extreme row, lower `toPrecision` is not the cause: check `n1` (it only rounds) and confirm the failing figure is in the table.

- [ ] **Step 5: Commit**

```bash
git add packages/common/src/figure.ts packages/common/src/index.ts packages/common/test/figure.test.ts
git commit -m "feat(common): geometry figure schema, SVG renderer, text alternative and answer check"
```

---

### Task 2: Interchange schema: geometry sections, question figure, shared pieces

**Files:**
- Modify: `packages/common/src/interchange/test-document.ts`, `packages/common/src/domain/test.ts`
- Test: `packages/common/test/test-document-figure.test.ts`

**Interfaces:**
- Consumes: `figureSchema`, `figureProblem` (Task 1).
- Produces: `SECTION_TYPES` (`readonly ["listening","reading","vocabulary","grammar","math","geometry"]`), `sectionTypeSchema`, `playbackSchema`, `stimulusSchema`, `questionBaseSchema` (no refinements, so later schemas can `.extend`), `choiceIssues(q): string[]`, `playbackProblems(playback, stimulus): string[]`; `Question.figure?: Figure` in `testDocumentSchema`; `SectionType` gains `"geometry"`; `RunnerQuestion.figure?: Figure`.

- [ ] **Step 1: Write the failing test** `packages/common/test/test-document-figure.test.ts`

```ts
import { describe, expect, it } from "vitest"
import {
  SECTION_TYPES,
  choiceIssues,
  playbackProblems,
  questionBaseSchema,
  stimulusSchema,
  testDocumentSchema,
} from "../src/index.js"

function doc(question: Record<string, unknown>, type = "geometry") {
  return {
    title: "Shapes",
    slug: "shapes",
    durationSeconds: 60,
    sections: [
      {
        title: "Geometry",
        type,
        durationSeconds: 60,
        navigation: "free",
        allowAnswerChange: true,
        playback: null,
        groups: [
          {
            questions: [
              {
                questionKey: "g1",
                prompt: "What is the area of this rectangle?",
                type: "single_choice",
                points: 1,
                choices: [
                  { label: "40 cm²", isCorrect: true },
                  { label: "13 cm²", isCorrect: false },
                ],
                ...question,
              },
            ],
          },
        ],
      },
    ],
  }
}

describe("geometry in the interchange document", () => {
  it("lists geometry among the section types", () => {
    expect(SECTION_TYPES).toContain("geometry")
  })

  it("accepts a geometry section with a figure", () => {
    const parsed = testDocumentSchema.safeParse(
      doc({ figure: { kind: "rect", w: 8, h: 5 } }),
    )

    expect(parsed.success).toBe(true)
  })

  it("refuses a bad figure at the figure path", () => {
    const parsed = testDocumentSchema.safeParse(
      doc({ figure: { kind: "rect", w: 0, h: 5 } }),
    )

    expect(parsed.success).toBe(false)
    expect(parsed.error?.issues.some((i) => i.path.includes("figure"))).toBe(true)
  })

  it("refuses a marked answer that disagrees with the figure", () => {
    const parsed = testDocumentSchema.safeParse(
      doc({
        figure: { kind: "rect", w: 9, h: 5 },
      }),
    )

    expect(parsed.success).toBe(false)
    expect(JSON.stringify(parsed.error?.issues)).toContain("It should be 45 cm²")
  })

  it("keeps the old choice rules", () => {
    const parsed = testDocumentSchema.safeParse(
      doc({
        type: "single_choice",
        choices: [
          { label: "a", isCorrect: true },
          { label: "b", isCorrect: true },
        ],
      }),
    )

    expect(parsed.success).toBe(false)
    expect(JSON.stringify(parsed.error?.issues)).toContain(
      "a single_choice question needs exactly one correct choice, found 2",
    )
  })
})

describe("shared pieces", () => {
  it("choiceIssues names each broken rule", () => {
    expect(choiceIssues({ type: "single_choice", choices: [{ isCorrect: false }] })).toEqual([
      "a single_choice question needs exactly one correct choice, found 0",
    ])
    expect(choiceIssues({ type: "multi_choice", choices: [{ isCorrect: false }] })).toEqual([
      "a multi_choice question needs a correct choice",
    ])
    expect(choiceIssues({ type: "multi_choice", choices: [{ isCorrect: true }] })).toEqual([])
  })

  it("playbackProblems lets a stimulus only tighten the section", () => {
    const section = { maxPlays: 2, allowPause: false, allowSeek: false }

    expect(playbackProblems(section, { maxPlays: 3 })).toEqual([
      "a stimulus may only tighten the section cap (3 > 2)",
    ])
    expect(playbackProblems(section, { allowPause: true, allowSeek: true })).toEqual([
      "a stimulus may only tighten allowPause",
      "a stimulus may only tighten allowSeek",
    ])
    expect(playbackProblems(section, { maxPlays: 1 })).toEqual([])
    expect(playbackProblems(null, { maxPlays: 9 })).toEqual([])
    expect(playbackProblems(section, undefined)).toEqual([])
  })

  it("exports the pieces later schemas extend", () => {
    expect(questionBaseSchema.shape.figure).toBeDefined()
    expect(stimulusSchema.shape.type).toBeDefined()
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/common && npx vitest run test/test-document-figure.test.ts`
Expected: FAIL (`SECTION_TYPES` is not exported).

- [ ] **Step 3: Implement**

In `packages/common/src/interchange/test-document.ts`:

(a) Add under the `import { z } from "zod"` line: `import { figureProblem, figureSchema } from "../figure.js"`.

(b) Replace `const playbackSchema = z` with `export const playbackSchema = z`, and `const stimulusSchema = z.object({` with `export const stimulusSchema = z.object({`.

(c) Directly above `export const contentBlockSchema` add:

```ts
export const SECTION_TYPES = [
  "listening",
  "reading",
  "vocabulary",
  "grammar",
  "math",
  "geometry",
] as const

export const sectionTypeSchema = z.enum(SECTION_TYPES)
```

(d) Replace the whole `const questionSchema = z ... })` statement (from the line `const questionSchema = z` down to its closing `  })` just before the comment `// \`.min(1)\` on the three text fields`) with:

```ts
/** The question fields, with no refinements so other schemas can extend it. */
export const questionBaseSchema = z.object({
  questionKey: z.string().min(1),
  prompt: z.string().min(1),
  promptBlocks: z.array(contentBlockSchema).optional(),
  type: z.enum(["single_choice", "multi_choice"]),
  points: z.number().int().positive(),
  tags: z.array(z.string().min(1)).optional(),
  choices: z
    .array(testChoiceSchema)
    .min(2, "a question needs at least 2 choices"),
  figure: figureSchema.optional(),
})

/** Why a question's correct-answer marks do not fit its type (empty = fine). */
export function choiceIssues(q: {
  type: "single_choice" | "multi_choice"
  choices: ReadonlyArray<{ isCorrect: boolean }>
}): string[] {
  const correct = q.choices.filter((c) => c.isCorrect).length

  if (q.type === "single_choice" && correct !== 1) {
    return [
      `a single_choice question needs exactly one correct choice, found ${correct}`,
    ]
  }

  if (q.type === "multi_choice" && correct < 1) {
    return ["a multi_choice question needs a correct choice"]
  }

  return []
}

const questionSchema = questionBaseSchema.superRefine((q, ctx) => {
  for (const message of choiceIssues(q)) {
    ctx.addIssue({ code: "custom", message })
  }

  const problem = figureProblem({
    prompt: q.prompt,
    choices: q.choices,
    figure: q.figure,
  })

  if (problem) {
    ctx.addIssue({ code: "custom", message: problem.detail, path: ["figure"] })
  }
})
```

(e) In `sectionSchema` replace `    type: z.enum(["listening", "reading", "vocabulary", "grammar", "math"]),` with `    type: sectionTypeSchema,`.

(f) Replace the `.superRefine((s, ctx) => { ... })` block of `sectionSchema` (from `  .superRefine((s, ctx) => {` / `// A stimulus override may TIGHTEN the section default, never loosen it.` through its closing `  })`) with:

```ts
  .superRefine((s, ctx) => {
    for (const g of s.groups) {
      for (const message of playbackProblems(s.playback, g.stimulus)) {
        ctx.addIssue({ code: "custom", message })
      }
    }
  })
```

and add above `const sectionSchema`:

```ts
/** A stimulus override may TIGHTEN the section default, never loosen it. */
export function playbackProblems(
  playback: z.infer<typeof playbackSchema>,
  st:
    | { maxPlays?: number; allowPause?: boolean; allowSeek?: boolean }
    | undefined,
): string[] {
  if (!st || !playback) {
    return []
  }

  const out: string[] = []

  if (
    st.maxPlays !== undefined &&
    playback.maxPlays !== null &&
    st.maxPlays > playback.maxPlays
  ) {
    out.push(
      `a stimulus may only tighten the section cap (${st.maxPlays} > ${playback.maxPlays})`,
    )
  }

  if (st.allowPause === true && !playback.allowPause) {
    out.push("a stimulus may only tighten allowPause")
  }

  if (st.allowSeek === true && !playback.allowSeek) {
    out.push("a stimulus may only tighten allowSeek")
  }

  return out
}
```

In `packages/common/src/domain/test.ts`: add `| "geometry"` to `SectionType`, add `import type { Figure } from "../figure.js"` below the existing `ContentBlock` import, and add `figure?: Figure` after `promptBlocks?: ContentBlock[]` in `RunnerQuestion`.

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/common && npx vitest run`
Expected: PASS for the whole common suite (the old `test-document.test.ts` still passes: messages are unchanged). Then `pnpm --filter @pp/common build`.

- [ ] **Step 5: Commit**

```bash
git add packages/common/src packages/common/test/test-document-figure.test.ts
git commit -m "feat(common): geometry sections and question figures in the interchange schema"
```

---

### Task 3: Draft authoring contract and inline-math helper (`@pp/common`)

**Files:**
- Create: `packages/common/src/draft-contract.ts`, `packages/common/src/inline-math.ts`
- Modify: `packages/common/src/admin-contract.ts`, `packages/common/src/index.ts`, `packages/common/test/admin-contract.test.ts`
- Test: `packages/common/test/draft-contract.test.ts`, `packages/common/test/inline-math.test.ts`

**Interfaces:**
- Consumes: Task 2 exports (`questionBaseSchema`, `stimulusSchema`, `playbackSchema`, `sectionTypeSchema`, `testChoiceSchema`, `contentBlockSchema`, `choiceIssues`), `Figure`.
- Produces (from `@pp/common`): request schemas `createQuizSchema`, `patchDraftSchema`, `addSectionSchema`, `updateSectionSchema`, `addGroupSchema`, `updateGroupSchema` (both refuse a stimulus the table would refuse, via `stimulusIssues`), `addQuestionSchema`, `updateQuestionSchema` (also exported under the old name `draftQuestionPatchSchema`, type `DraftQuestionPatch`), `reorderSchema` (type `DraftOrder`), `publishSchema`, `revisionQuerySchema`, `uploadTicketRequestSchema`; `idSchema` (any 8-4-4-4-12 hex id, because the fixtures' ids are not RFC-4122), `revisionSchema`, `levelSchema`, `slugSchema`, `slugify(title)`; input types `AddSectionInput`, `UpdateSectionInput`, `AddQuestionInput`, `StimulusInput`; wire types `DraftViolation`, `VersionDetail` (with `VersionSection`, `VersionGroup`, `VersionQuestion`, `VersionChoice`, `VersionStimulus`), `ValidationResult`, `DraftMutation { revision: number }`, `AdminMediaItem`, `AdminMediaPage`, `UploadTicketCreated`, `UploadTicketStatus`, `MEDIA_MIME_TYPES`; from `inline-math.ts`: `parseInlineMath`, `formatInlineMath`, `inlineToPayload`, `blocksText`.
- `admin-contract.ts` changes: `draftQuestionPatchSchema`/`DraftQuestionPatch` move to `draft-contract.ts` (same names, new shape: `revision` required, `choices[].id` optional, whole list replaced); `AdminTestSummary` and `AdminTestDetail` gain optional fields (always sent by the server from Task 13 on); `AdminQuestion` gains `revision?`; `AdminAuditAction` gains the new action names.

- [ ] **Step 1: Write the failing tests**

`packages/common/test/inline-math.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import {
  blocksText,
  formatInlineMath,
  inlineToPayload,
  parseInlineMath,
} from "../src/index.js"

describe("parseInlineMath", () => {
  it("splits text and formulas", () => {
    expect(parseInlineMath("What is $\\frac{1}{4}$ of 8?")).toEqual({
      ok: true,
      blocks: [
        { kind: "text", value: "What is " },
        { kind: "math", tex: "\\frac{1}{4}", display: false },
        { kind: "text", value: " of 8?" },
      ],
    })
  })

  it("keeps plain text as one block and nothing as none", () => {
    expect(parseInlineMath("Plain")).toEqual({ ok: true, blocks: [{ kind: "text", value: "Plain" }] })
    expect(parseInlineMath("")).toEqual({ ok: true, blocks: [] })
  })

  it.each([
    ["Costs 5$", "A formula is missing its closing $ sign."],
    ["Empty $$ formula", "A formula between $ signs is empty."],
    ["Blank $  $ formula", "A formula between $ signs is empty."],
  ])("refuses %j", (source, message) => {
    expect(parseInlineMath(source)).toEqual({ ok: false, message })
  })
})

describe("payload and display helpers", () => {
  it("sends blocks only when a formula is present", () => {
    expect(inlineToPayload("  Plain  ")).toEqual({ ok: true, text: "Plain", blocks: null })
    expect(inlineToPayload("Add $1+1$")).toEqual({
      ok: true,
      text: "Add 1+1",
      blocks: [
        { kind: "text", value: "Add " },
        { kind: "math", tex: "1+1", display: false },
      ],
    })
    expect(inlineToPayload("Bad $x").ok).toBe(false)
  })

  it("round-trips through the editor text", () => {
    const blocks = [
      { kind: "text" as const, value: "Add " },
      { kind: "math" as const, tex: "1+1", display: false },
    ]

    expect(formatInlineMath(blocks, "Add 1+1")).toBe("Add $1+1$")
    expect(formatInlineMath(null, "Just text")).toBe("Just text")
    expect(blocksText(blocks)).toBe("Add 1+1")
  })
})
```

`packages/common/test/draft-contract.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import {
  addGroupSchema,
  addQuestionSchema,
  addSectionSchema,
  createQuizSchema,
  patchDraftSchema,
  reorderSchema,
  revisionQuerySchema,
  slugify,
  updateGroupSchema,
  updateQuestionSchema,
  updateSectionSchema,
  uploadTicketRequestSchema,
} from "../src/index.js"

const ID = "e0000000-0000-0000-0000-000000000001"
const choices = [
  { label: "yes", isCorrect: true },
  { label: "no", isCorrect: false },
]

describe("slugify and create", () => {
  it("makes a url-safe slug", () => {
    expect(slugify("Practice Test 4!")).toBe("practice-test-4")
    expect(slugify("  Café  Déjà vu ")).toBe("cafe-deja-vu")
    expect(slugify("数学")).toBe("")
    expect(slugify("a".repeat(120))).toHaveLength(80)
  })

  it("requires a title and refuses unknown keys", () => {
    expect(createQuizSchema.safeParse({ title: "  " }).success).toBe(false)
    expect(createQuizSchema.safeParse({ title: "T", level: null }).success).toBe(true)
    expect(createQuizSchema.safeParse({ title: "T", id: ID }).success).toBe(false)
    expect(createQuizSchema.safeParse({ title: "T", slug: "Bad Slug" }).success).toBe(false)
  })
})

describe("revision on every change", () => {
  it("patchDraft needs a revision and one field", () => {
    expect(patchDraftSchema.safeParse({ title: "x" }).success).toBe(false)
    expect(patchDraftSchema.safeParse({ revision: 1 }).success).toBe(false)
    expect(patchDraftSchema.safeParse({ revision: 0, title: "x" }).success).toBe(false)
    expect(patchDraftSchema.safeParse({ revision: 2, level: null }).success).toBe(true)
  })

  it("revisionQuery reads a positive integer string", () => {
    expect(revisionQuerySchema.parse({ revision: "7" })).toEqual({ revision: 7 })
    for (const bad of ["0", "x", "3.5", "", "-1", "99999999999"]) {
      expect(revisionQuerySchema.safeParse({ revision: bad }).success, bad).toBe(false)
    }
    expect(revisionQuerySchema.safeParse({}).success).toBe(false)
  })
})

describe("sections and groups", () => {
  const section = { revision: 1, title: "Geo", type: "geometry", durationSeconds: 600, navigation: "free", allowAnswerChange: true }

  it("adds a geometry section; playback and instructions are optional", () => {
    expect(addSectionSchema.safeParse(section).success).toBe(true)
    expect(addSectionSchema.safeParse({ ...section, durationSeconds: 0 }).success).toBe(false)
    expect(addSectionSchema.safeParse({ ...section, type: "art" }).success).toBe(false)
  })

  it("updates a section partially but not with nothing", () => {
    expect(updateSectionSchema.safeParse({ revision: 3, title: "New" }).success).toBe(true)
    expect(updateSectionSchema.safeParse({ revision: 3, playback: null }).success).toBe(true)
    expect(updateSectionSchema.safeParse({ revision: 3 }).success).toBe(false)
  })

  it("a group names its section; removing a stimulus is an explicit null", () => {
    expect(addGroupSchema.safeParse({ revision: 1, sectionId: ID }).success).toBe(true)
    expect(addGroupSchema.safeParse({ revision: 1 }).success).toBe(false)
    expect(updateGroupSchema.safeParse({ revision: 1, stimulus: null }).success).toBe(true)
    expect(updateGroupSchema.safeParse({ revision: 1 }).success).toBe(false)
  })

  it("refuses a stimulus the table would refuse, with a readable message", () => {
    const bad = (stimulus: object) => addGroupSchema.safeParse({ revision: 1, sectionId: ID, stimulus })

    expect(bad({ type: "audio" }).success).toBe(false)
    expect(bad({ type: "passage" }).success).toBe(false)
    expect(bad({ type: "passage", bodyText: "x", mediaFilename: "a.mp3" }).success).toBe(false)
    expect(bad({ type: "mixed", bodyText: "x" }).success).toBe(false)
    expect(bad({ type: "image" }).success).toBe(false)
    expect(bad({ type: "image", imageSvg: "<svg></svg>" }).success).toBe(true)
    expect(bad({ type: "audio", mediaFilename: "a.mp3", maxPlays: 1 }).success).toBe(true)
    expect(JSON.stringify(bad({ type: "audio" }).error?.issues)).toContain("an audio stimulus needs mediaFilename")
  })
})

describe("questions", () => {
  const base = { revision: 2, groupId: ID, prompt: "Q?", type: "single_choice", points: 1, choices }

  it("adds a question; questionKey and figure are optional", () => {
    expect(addQuestionSchema.safeParse(base).success).toBe(true)
    expect(addQuestionSchema.safeParse({ ...base, figure: { kind: "rect", w: 1, h: 1 } }).success).toBe(true)
  })

  it("leaves figure checking to figureProblem, so a bad figure still parses here", () => {
    expect(addQuestionSchema.safeParse({ ...base, figure: { kind: "rect", w: 0, h: 1 } }).success).toBe(true)
  })

  it("keeps the choice rules", () => {
    expect(addQuestionSchema.safeParse({ ...base, choices: [choices[0]] }).success).toBe(false)
    expect(
      addQuestionSchema.safeParse({ ...base, choices: [choices[0], choices[0]] }).success,
    ).toBe(false)
  })

  it("update replaces the choice list, with ids optional, and never changes the key", () => {
    expect(
      updateQuestionSchema.safeParse({
        revision: 2,
        choices: [{ id: ID, label: "yes", isCorrect: true }, { label: "new", isCorrect: false }],
      }).success,
    ).toBe(true)
    expect(updateQuestionSchema.safeParse({ revision: 2, questionKey: "x", prompt: "p" }).success).toBe(false)
    expect(updateQuestionSchema.safeParse({ revision: 2, figure: null }).success).toBe(true)
    expect(updateQuestionSchema.safeParse({ revision: 2 }).success).toBe(false)
  })
})

describe("reorder and upload tickets", () => {
  it("needs something to reorder", () => {
    expect(reorderSchema.safeParse({ revision: 1 }).success).toBe(false)
    expect(reorderSchema.safeParse({ revision: 1, sections: [ID] }).success).toBe(true)
    expect(reorderSchema.safeParse({ revision: 1, questions: { [ID]: [ID] } }).success).toBe(true)
    expect(reorderSchema.safeParse({ revision: 1, questions: { nope: [ID] } }).success).toBe(false)
  })

  it("a ticket request binds a kind to a matching MIME type", () => {
    expect(uploadTicketRequestSchema.safeParse({ kind: "audio", mimeType: "audio/mpeg" }).success).toBe(true)
    expect(uploadTicketRequestSchema.safeParse({ kind: "audio", mimeType: "image/png" }).success).toBe(false)
    expect(uploadTicketRequestSchema.safeParse({ kind: "image", mimeType: "image/gif" }).success).toBe(false)
  })
})
```

Also in `packages/common/test/admin-contract.test.ts`: `grep -n "draftQuestionPatchSchema\|choicePatch" packages/common/test/admin-contract.test.ts` and rewrite those cases for the new shape: every valid example needs `revision: 1`; "requires exactly the existing ids" style cases are removed (the server, not the schema, checks which ids belong to the question); keep the cases for empty patch, unknown key and fewer than 2 choices.

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/common && npx vitest run test/draft-contract.test.ts test/inline-math.test.ts`
Expected: FAIL (`createQuizSchema` is not exported).

- [ ] **Step 3: Implement** `packages/common/src/inline-math.ts`

```ts
import type { ContentBlock } from "./interchange/test-document.js"

export type InlineMathResult =
  | { ok: true; blocks: ContentBlock[] }
  | { ok: false; message: string }

/** Text and formulas flattened for search and the legacy flat `prompt` column. */
export function blocksText(blocks: ReadonlyArray<ContentBlock>): string {
  return blocks
    .map((b) => (b.kind === "text" ? b.value : b.tex))
    .join(" ")
    .replace(/\s+/gu, " ")
    .trim()
}

/** `What is $\frac{1}{4}$?` into blocks. Inline formulas only (display false). */
export function parseInlineMath(source: string): InlineMathResult {
  const parts = source.split("$")

  if (parts.length % 2 === 0) {
    return { ok: false, message: "A formula is missing its closing $ sign." }
  }

  const blocks: ContentBlock[] = []

  for (const [index, part] of parts.entries()) {
    if (index % 2 === 0) {
      if (part !== "") {
        blocks.push({ kind: "text", value: part })
      }
    } else if (part.trim() === "") {
      return { ok: false, message: "A formula between $ signs is empty." }
    } else {
      blocks.push({ kind: "math", tex: part.trim(), display: false })
    }
  }

  return { ok: true, blocks }
}

/** Blocks back to editor text; a display formula comes back inline. */
export function formatInlineMath(
  blocks: ReadonlyArray<ContentBlock> | null | undefined,
  fallback: string,
): string {
  if (!blocks || blocks.length === 0) {
    return fallback
  }

  return blocks
    .map((b) => (b.kind === "text" ? b.value : `$${b.tex}$`))
    .join("")
}

/** The `prompt` text and `promptBlocks` to send: blocks only when a formula exists. */
export function inlineToPayload(
  source: string,
):
  | { ok: true; text: string; blocks: ContentBlock[] | null }
  | { ok: false; message: string } {
  const parsed = parseInlineMath(source)

  if (!parsed.ok) {
    return parsed
  }

  if (!parsed.blocks.some((b) => b.kind === "math")) {
    return { ok: true, text: source.trim(), blocks: null }
  }

  return { ok: true, text: blocksText(parsed.blocks), blocks: parsed.blocks }
}
```

`packages/common/src/draft-contract.ts`:

```ts
import { z } from "zod"
import type { NavigationMode, QuestionType, SectionType, StimulusType } from "./domain/test.js"
import type { Figure } from "./figure.js"
import {
  choiceIssues,
  contentBlockSchema,
  playbackSchema,
  questionBaseSchema,
  sectionTypeSchema,
  stimulusSchema,
  testChoiceSchema,
  type ContentBlock,
} from "./interchange/test-document.js"

/** Any 8-4-4-4-12 hex id. Not `z.uuid()`: seeded ids are not RFC-4122 variants. */
export const idSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu)
export const revisionSchema = z.number().int().min(1).max(2_147_483_647)
export const levelSchema = z.enum(["primary-step-1", "primary-step-2"])
export type QuizLevel = z.infer<typeof levelSchema>
export const slugSchema = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u, "use lowercase letters, digits and single hyphens")

export function slugify(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 80)
    .replace(/-+$/u, "")
}

const titleSchema = z.string().trim().min(1).max(200)
const beyondRevision = (value: Record<string, unknown>): boolean =>
  Object.keys(value).some((k) => k !== "revision" && value[k] !== undefined)

export const createQuizSchema = z.strictObject({
  title: titleSchema,
  slug: slugSchema.optional(),
  level: levelSchema.nullable().optional(),
})

export const patchDraftSchema = z
  .strictObject({
    revision: revisionSchema,
    title: titleSchema.optional(),
    level: levelSchema.nullable().optional(),
  })
  .refine(beyondRevision, { message: "title or level is required" })

const sectionFields = z.strictObject({
  title: titleSchema,
  type: sectionTypeSchema,
  durationSeconds: z.number().int().min(1).max(86_400),
  navigation: z.enum(["free", "forward_only"]),
  allowAnswerChange: z.boolean(),
  playback: playbackSchema,
  instructions: z.array(z.string().trim().min(1).max(500)).max(20),
})

export const addSectionSchema = sectionFields
  .partial({ playback: true, instructions: true })
  .extend({ revision: revisionSchema })
export const updateSectionSchema = sectionFields
  .partial()
  .extend({ revision: revisionSchema })
  .refine(beyondRevision, { message: "at least one editable field is required" })

export type StimulusInput = z.infer<typeof stimulusSchema>

/** The shapes the stimulus table accepts (its CHECK constraints), as readable messages. */
export function stimulusIssues(st: StimulusInput | null | undefined): string[] {
  if (!st) {
    return []
  }

  const out: string[] = []

  if (st.type === "passage" && (!st.bodyText || st.mediaFilename)) {
    out.push("a passage needs bodyText and no media file")
  }

  if (st.type === "audio" && !st.mediaFilename) {
    out.push("an audio stimulus needs mediaFilename")
  }

  if (st.type === "image" && !st.mediaFilename && !st.imageSvg) {
    out.push("an image stimulus needs mediaFilename or imageSvg")
  }

  if (st.type === "mixed" && (!st.bodyText || !st.mediaFilename)) {
    out.push("a mixed stimulus needs bodyText and mediaFilename")
  }

  return out
}

export const addGroupSchema = z
  .strictObject({
    revision: revisionSchema,
    sectionId: idSchema,
    stimulus: stimulusSchema.optional(),
  })
  .superRefine((g, ctx) => {
    for (const message of stimulusIssues(g.stimulus)) {
      ctx.addIssue({ code: "custom", message, path: ["stimulus"] })
    }
  })
export const updateGroupSchema = z
  .strictObject({
    revision: revisionSchema,
    stimulus: stimulusSchema.nullable(),
  })
  .superRefine((g, ctx) => {
    for (const message of stimulusIssues(g.stimulus)) {
      ctx.addIssue({ code: "custom", message, path: ["stimulus"] })
    }
  })

/**
 * `figure` is `unknown` here on purpose: the service runs `figureProblem`, which
 * answers a bad figure with a 422 `invalid_figure` violation instead of a 400.
 */
export const addQuestionSchema = questionBaseSchema
  .extend({
    revision: revisionSchema,
    groupId: idSchema,
    questionKey: z.string().min(1).max(64).optional(),
    figure: z.unknown().optional(),
    choices: z.array(testChoiceSchema).min(2).max(20),
  })
  .strict()
  .superRefine((q, ctx) => {
    for (const message of choiceIssues(q)) {
      ctx.addIssue({ code: "custom", message, path: ["choices"] })
    }
  })

const updateChoiceSchema = testChoiceSchema.extend({ id: idSchema.optional() })

/** `choices`, when sent, is the question's whole new list; `figure: null` removes it. */
export const updateQuestionSchema = z
  .strictObject({
    revision: revisionSchema,
    prompt: z.string().trim().min(1).max(20_000).optional(),
    promptBlocks: z.array(contentBlockSchema).nullable().optional(),
    type: z.enum(["single_choice", "multi_choice"]).optional(),
    points: z.number().int().positive().max(1000).optional(),
    tags: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
    figure: z.unknown().optional(),
    choices: z.array(updateChoiceSchema).min(2).max(20).optional(),
  })
  .refine(beyondRevision, { message: "at least one editable field is required" })

export const draftQuestionPatchSchema = updateQuestionSchema
export type DraftQuestionPatch = z.infer<typeof updateQuestionSchema>

export const reorderSchema = z
  .strictObject({
    revision: revisionSchema,
    sections: z.array(idSchema).max(100).optional(),
    groups: z.record(idSchema, z.array(idSchema).max(200)).optional(),
    questions: z.record(idSchema, z.array(idSchema).max(500)).optional(),
  })
  .refine(
    (o) => o.sections !== undefined || o.groups !== undefined || o.questions !== undefined,
    { message: "nothing to reorder" },
  )
export type DraftOrder = Omit<z.infer<typeof reorderSchema>, "revision">

export type AddSectionInput = Omit<z.infer<typeof addSectionSchema>, "revision">
export type UpdateSectionInput = Omit<z.infer<typeof updateSectionSchema>, "revision">
export type AddQuestionInput = Omit<
  z.infer<typeof addQuestionSchema>,
  "revision" | "groupId"
>

export const publishSchema = z.strictObject({ revision: revisionSchema })

/** `DELETE ...?revision=3` carries its revision in the query string. */
export const revisionQuerySchema = z.strictObject({
  revision: z
    .string()
    .regex(/^\d{1,10}$/u)
    .transform(Number)
    .pipe(revisionSchema),
})

export const MEDIA_MIME_TYPES = [
  "audio/mpeg",
  "audio/wav",
  "image/png",
  "image/jpeg",
  "image/webp",
] as const

export const uploadTicketRequestSchema = z
  .strictObject({
    kind: z.enum(["audio", "image"]),
    mimeType: z.enum(MEDIA_MIME_TYPES),
  })
  .refine((t) => t.mimeType.startsWith(`${t.kind}/`), {
    message: "mimeType does not match kind",
    path: ["mimeType"],
  })

export interface DraftViolation {
  rule: string
  detail: string
  questionId?: string
  sectionId?: string
  groupId?: string
}

export interface ValidationResult {
  versionId: string
  revision: number
  valid: boolean
  violations: DraftViolation[]
}

export interface DraftMutation {
  revision: number
}

export interface VersionChoice {
  id: string
  label: string
  labelBlocks: ContentBlock[] | null
  isCorrect: boolean
  imageSvg: string | null
}

export interface VersionQuestion {
  id: string
  questionKey: string
  ordinal: number
  prompt: string
  promptBlocks: ContentBlock[] | null
  type: QuestionType
  points: number
  tags: string[]
  figure: Figure | null
  /** A verified worked solution exists: the text cannot be edited. */
  locked: boolean
  solutionBlocks: ContentBlock[] | null
  choices: VersionChoice[]
}

export interface VersionStimulus {
  id: string
  type: StimulusType
  title: string | null
  bodyText: string | null
  mediaFilename: string | null
  mediaKind: "audio" | "image" | null
  imageSvg: string | null
  maxPlays: number | null
  allowPause: boolean | null
  allowSeek: boolean | null
}

export interface VersionGroup {
  id: string
  ordinal: number
  stimulus: VersionStimulus | null
  questions: VersionQuestion[]
}

export interface VersionSection {
  id: string
  ordinal: number
  title: string
  type: SectionType
  durationSeconds: number
  navigation: NavigationMode
  allowAnswerChange: boolean
  playback: { maxPlays: number | null; allowPause: boolean; allowSeek: boolean } | null
  instructions: string[]
  groups: VersionGroup[]
}

export interface VersionDetail {
  versionId: string
  testId: string
  slug: string
  version: number
  revision: number
  published: boolean
  title: string
  level: QuizLevel | null
  durationSeconds: number
  sections: VersionSection[]
}

export interface AdminMediaItem {
  id: string
  kind: "audio" | "image"
  filename: string
  originalName: string | null
  mimeType: string
  byteSize: number
  checksum: string
  createdAt: string
  usedBy: number
}

export interface AdminMediaPage {
  items: AdminMediaItem[]
  nextCursor: string | null
}

export interface UploadTicketCreated {
  id: string
  /** Shown once; only its SHA-256 is stored. */
  token: string
  expiresAt: string
  uploadUrl: string
  browserUrl: string
  curl: string
}

export interface UploadTicketStatus {
  id: string
  kind: "audio" | "image"
  mimeType: string
  status: "pending" | "used" | "expired"
  expiresAt: string
  usedAt: string | null
  media: AdminMediaItem | null
}
```

`packages/common/src/admin-contract.ts`: delete `choicePatchSchema`, `draftQuestionPatchSchema` and `DraftQuestionPatch` (the block from `const choicePatchSchema` through `export type DraftQuestionPatch = ...`). Replace `AdminTestSummary` and `AdminTestDetail` and `AdminQuestion` and `AdminAuditAction` with:

```ts
export interface AdminTestSummary {
  id: string
  title: string
  status: "draft" | "published" | "archived"
  currentVersionId: string | null
  updatedAt: string
  // Added in phase 2: always sent by the server, optional here so older
  // fixtures and clients still type-check.
  slug?: string
  level?: "primary-step-1" | "primary-step-2" | null
  archived?: boolean
  publishedVersion?: number | null
  draftVersionId?: string | null
  draftVersion?: number | null
  draftRevision?: number | null
  questionCount?: number
  durationSeconds?: number
}

export interface AdminVersionRow {
  versionId: string
  version: number
  publishedAt: string | null
  revision: number
  attemptCount: number
}

export interface AdminTestDetail extends AdminTestSummary {
  versionId: string
  description: string | null
  durationSeconds: number
  sections: Array<{ id: string; title: string; questionCount: number }>
  versions?: AdminVersionRow[]
}

export interface AdminQuestion {
  id: string
  prompt: string
  choices: Array<{ id: string; label: string; isCorrect: boolean }>
  /** Returned by the draft patch: the draft's revision after the change. */
  revision?: number
}
```

and extend the `AdminAuditAction` union with: `"test_created" | "test_deleted" | "test_archived" | "test_unarchived" | "draft_revised" | "draft_deleted" | "draft_updated" | "draft_reordered" | "section_added" | "section_updated" | "section_removed" | "group_added" | "group_updated" | "group_removed" | "question_added" | "question_removed" | "media_upload_ticket_created" | "media_upload_ticket_completed"`.

`packages/common/src/index.ts`: append `export * from "./draft-contract.js"` and `export * from "./inline-math.js"`.

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/common && npx vitest run && pnpm --filter @pp/common build`
Expected: PASS (all common tests), build succeeds. If `z.record(idSchema, ...)` rejects the `nope` key as expected but throws for valid keys, check the regex flag `i` is on `idSchema`.

- [ ] **Step 5: Commit**

```bash
git add packages/common
git commit -m "feat(common): draft authoring contract, version detail types and inline-math helper"
```

---


## Interfaces for later plans (this file's output, used by every later file)

- `@pp/common` (all from the package root): `figureSchema`, `Figure`, `renderFigure`, `figureHtml`, `figureAlt`, `figureProblem`, `expectedAnswer`, `formatSize`; `SECTION_TYPES`, `sectionTypeSchema`, `playbackSchema`, `stimulusSchema`, `questionBaseSchema`, `choiceIssues`, `playbackProblems`; request schemas `createQuizSchema`, `patchDraftSchema`, `addSectionSchema`, `updateSectionSchema`, `addGroupSchema`, `updateGroupSchema`, `addQuestionSchema`, `updateQuestionSchema` (alias `draftQuestionPatchSchema`), `reorderSchema`, `publishSchema`, `revisionQuerySchema`, `uploadTicketRequestSchema`; ids and helpers `idSchema`, `revisionSchema`, `levelSchema`, `slugify`, `stimulusIssues`; input and wire types `AddSectionInput`, `UpdateSectionInput`, `AddQuestionInput`, `StimulusInput`, `DraftOrder`, `DraftViolation`, `ValidationResult`, `DraftMutation`, `VersionDetail` (+ `VersionSection`, `VersionGroup`, `VersionQuestion`, `VersionChoice`, `VersionStimulus`), `AdminMediaItem`, `AdminMediaPage`, `UploadTicketCreated`, `UploadTicketStatus`, `AdminVersionRow`; `parseInlineMath`, `formatInlineMath`, `inlineToPayload`, `blocksText`.
- `SectionType` now includes `"geometry"`; `RunnerQuestion.figure?: Figure`; `testDocumentSchema` accepts and checks `figure`.
- Rule for later tasks: a new Zod request schema goes in `draft-contract.ts`, and the admin app imports it rather than redefining it.

## Self-review

- Spec coverage here: figure kinds, number rules, renderer in `@pp/common` returning an SVG string and a text alternative with "Not drawn to scale", `figure_mismatch` for the recognised prompts and `invalid_figure`, `geometry` section type, figure in the interchange format (so export and import carry it), the shared request contracts for lifecycle, draft editing, reorder, publish-by-revision and upload tickets, and the inline formula helper the editor needs. The database, API, MCP and screens are in the following files.
- Placeholders: none. Names used here are spelled identically in every later file (`figureProblem`, `DraftOrder`, `VersionDetail`, `inlineToPayload`).
