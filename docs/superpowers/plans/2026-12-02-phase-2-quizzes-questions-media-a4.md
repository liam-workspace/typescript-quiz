# Phase 2 (a4): Quizzes, Questions and Media, Validation, Reads, Upload Tickets and Archive Rules in the Database

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish the database layer: one validation module for the dry run and for publication, publish by revision, the quiz and media reads the admin screens need, hashed single-use media upload tickets, and archived-quiz rules for the learner.

**Architecture:** `collectViolations` is the only place publication checks live (the extended `publication_violation` view plus formula and figure checks in TypeScript); both `validateDraft` and `publishDraftVersion` call it. Tickets store only a SHA-256 and are redeemed by locking the ticket row, so racing uploads take turns.

**Tech Stack:** PostgreSQL 16 (Testcontainers), `katex` (already a `@pp/db` dependency), `@liam-workspace/node-postgres`, Vitest 4.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 2: Lifecycle, Draft editing, Concurrency, Publication checks, API, Media upload, Surfaces, Geometry figures, Data; Errors and audit; Testing). Earlier plans, executed before this one: `2026-12-02-phase-1-security-and-admin-mcp.md` (token policy, guards, `AuditActor`/`insertAdminAudit`, `GET /api/admin/me`, MCP read tools and `defineTool`), `2026-12-02-phase-1b-admin-app-split.md` (`packages/admin` shell and API client) and `2026-12-02-phase-1b-part-2-admin-ui-kit-and-screens.md` (UI kit, quizzes/results/learners screens; read its "Interfaces" section first).

**This plan is split by layer into ordered files** (task numbers are continuous, execute in this order):
  - `2026-12-02-phase-2-quizzes-questions-media-a.md`: Tasks 1-3, the shared figure renderer, interchange schema and draft contract in `@pp/common`
  - `2026-12-02-phase-2-quizzes-questions-media-a2.md`: Tasks 4-8, migration 1018 and the database core: lock and revision, version read, create, archive, delete, revise
  - `2026-12-02-phase-2-quizzes-questions-media-a3.md`: Tasks 9-11, draft editing in the database: settings, sections, groups, questions, reorder
  - `2026-12-02-phase-2-quizzes-questions-media-a4.md`: Tasks 12-15, validation and publish by revision, admin reads, media upload tickets, archived-quiz rules (this file)
  - `2026-12-02-phase-2-quizzes-questions-media-a5.md`: Tasks 16-18, the HTTP API: lifecycle, draft content, media library and upload tickets
  - `2026-12-02-phase-2-quizzes-questions-media-a6.md`: Tasks 19-21, audit completeness, OpenAPI and the learner app (geometry and figures)
  - `2026-12-02-phase-2-quizzes-questions-media-b.md`: Tasks 22-26, the MCP write tools
  - `2026-12-02-phase-2-quizzes-questions-media-c.md`: Tasks 27-30, the admin app foundations: API clients, form model, previews, figure editor
  - `2026-12-02-phase-2-quizzes-questions-media-c2.md`: Tasks 31-33, the admin app: editor shell, create/import/export, quiz page and publish
  - `2026-12-02-phase-2-quizzes-questions-media-c3.md`: Tasks 34-36, the admin app: section, group and question forms, questions list
  - `2026-12-02-phase-2-quizzes-questions-media-c4.md`: Tasks 37-39, the admin app: media, the browser upload page, nav and the final gate

**Earlier file:** `2026-12-02-phase-2-quizzes-questions-media-a3.md` (must be executed first; its "Interfaces for later plans" lists what this file consumes). **This file is continued by `2026-12-02-phase-2-quizzes-questions-media-a5.md`.**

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

1. A formula that renders on its own but is unsafe (`\href`, `\def`), over 4096 characters, or empty must be `invalid_formula`; plain text and a valid formula must not. Task 12 (`renderFormula` table).
2. Publishing an empty, newly created quiz must return the `no_sections` violation, not a check-constraint error from the duration rule. Task 12.
3. Two uploads racing on one ticket: one wins, the other is refused as used, and exactly one media row exists; a failed file write leaves the ticket usable. Task 14.
4. Identical bytes on a second ticket resolve to the existing asset without a second row or a second file write. Task 14.
5. An archived quiz disappears for a learner who has no attempt on it but not for one with an attempt in progress; an expired in-progress attempt cannot be replaced by a fresh one. Task 15.

## File structure

- `packages/db/src`: create `formula.ts`, `repositories/{draft-validation,media-upload-ticket}.repository.ts`; modify `repositories/{test-import,publish,media,admin-read,catalog,attempt}.repository.ts`, `admin.ts`.
- `packages/db/test`: create `draft-validation.test.ts`, `admin-library.test.ts`, `media-tickets.test.ts`, `archived-quiz.test.ts`; modify `admin-audit-writes.test.ts` (Phase 1: one expectation).

---

### Task 12: One validation module for the endpoint and for publication; publish by revision

**Files:**
- Create: `packages/db/src/formula.ts`, `packages/db/src/repositories/draft-validation.repository.ts`
- Modify: `packages/db/src/repositories/{test-import,publish}.repository.ts`, `packages/db/src/admin.ts`, `packages/db/test/admin-audit-writes.test.ts` (Phase 1 file, one expectation)
- Test: `packages/db/test/draft-validation.test.ts`

**Interfaces:**
- Consumes: the extended `publication_violation` view (Task 4), `figureProblem`, `renderFormula`.
- Produces:
  - `renderFormula(tex: string, display: boolean): string | null` (`packages/db/src/formula.ts`): the KaTeX options math import and the learner app use (`trust: false`, `strict: "error"`, `maxExpand: 100`, `maxSize: 10`, no `\href`/`\def`/`\newcommand`..., at most 4096 characters, not blank). `null` means the formula cannot be shown.
  - `interface PublishViolation { code: string; questionId?: string; sectionId?: string; groupId?: string; detail: string }` (moved here; still re-exported from `publish.repository.ts`), `collectViolations(tx: PgQueryable, versionId: string): Promise<PublishViolation[]>` (view rules `too_few_choices`, `wrong_correct_count`, `duration_mismatch`, `capped_image_unviewable`, `no_sections`, `empty_section`, `empty_group`; `missing_media_asset`; and per question `invalid_formula`, `invalid_figure`, `figure_mismatch`).
  - `validateDraft(db: PgQueryable, versionId: string): Promise<{ versionId: string; revision: number; violations: DraftViolation[] } | null>` (wire shape: `rule` instead of `code`).
  - `publishDraftVersion(db, { testId, now, actor?, revision? })`: with `revision` it throws `DraftChangedError(current)` when the draft moved, before validating; the audit metadata gains `revision`.

- [ ] **Step 1: Write the failing test** `packages/db/test/draft-validation.test.ts`

```ts
import { describe, expect, it } from "vitest"
import {
  DraftChangedError,
  addQuestion,
  addSection,
  createQuiz,
  publishDraftVersion,
  validateDraft,
} from "../src/admin.js"
import { renderFormula } from "../src/formula.js"
import { withDatabase } from "./helpers/database.js"
import { ACTOR, audits, idsOf, importDraft, publish, simpleDoc } from "./helpers/authoring.js"

const geo = { title: "G", type: "geometry" as const, durationSeconds: 60, navigation: "free" as const, allowAnswerChange: true }

describe("renderFormula", () => {
  it.each(["\\frac{1}{4}", "x^2 + 1", "\\sqrt{2}"])("renders %s", (tex) => {
    expect(renderFormula(tex, false)).toContain("katex")
  })

  it.each([
    ["an unclosed brace", "\\frac{1}{"],
    ["an unknown command", "\\nonsense{1}"],
    ["an unsafe command", "\\href{https://x.test}{a}"],
    ["a macro definition", "\\def\\a{b}"],
    ["blank", "   "],
    ["too long", "x".repeat(4097)],
  ])("refuses %s", (_name, tex) => {
    expect(renderFormula(tex, true)).toBeNull()
  })
})

describe("validateDraft", () => {
  it("a new quiz has no_sections; a section without groups and a group without questions follow", async () => {
    await withDatabase(async (pool) => {
      const made = await createQuiz(pool, { title: "Empty", slug: "empty", level: null, actor: ACTOR })

      expect((await validateDraft(pool, made.versionId))?.violations.map((v) => v.rule)).toEqual(["no_sections"])

      const section = await addSection(pool, { versionId: made.versionId, revision: 1, section: geo, actor: ACTOR })

      expect((await validateDraft(pool, made.versionId))?.violations).toEqual([
        { rule: "empty_section", detail: "Section G has no question groups", sectionId: section.id },
      ])

      const { rows } = await pool.query<{ id: string }>(
        `INSERT INTO question_group (test_version_id, test_section_id, ordinal) VALUES ($1, $2, 1) RETURNING id`,
        [made.versionId, section.id],
      )

      expect((await validateDraft(pool, made.versionId))?.violations).toEqual([
        { rule: "empty_group", detail: "A question group in section G has no questions", sectionId: section.id, groupId: rows[0].id },
      ])
    })
  }, 120_000)

  it("a valid draft has none, and an unknown version is null", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)

      expect(await validateDraft(pool, versionId)).toEqual({ versionId, revision: 1, violations: [] })
      expect(await validateDraft(pool, "00000000-0000-4000-8000-000000000000")).toBeNull()
    })
  }, 120_000)

  it("reports an unrenderable formula in a prompt or a choice, once per question, naming it", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool, simpleDoc(undefined, 3))
      const { questionIds } = await idsOf(pool, versionId)
      const bad = '[{"kind":"math","tex":"\\\\frac{1}{","display":false}]'
      const good = '[{"kind":"text","value":"x"},{"kind":"math","tex":"\\\\frac{1}{2}","display":false}]'

      await pool.query(`UPDATE question SET prompt_blocks = $2::jsonb WHERE id = $1`, [questionIds[0], bad])
      await pool.query(`UPDATE question SET prompt_blocks = $2::jsonb WHERE id = $1`, [questionIds[1], good])
      await pool.query(`UPDATE choice SET label_blocks = $2::jsonb WHERE question_id = $1 AND ordinal = 1`, [questionIds[2], bad])
      await pool.query(`UPDATE choice SET label_blocks = $2::jsonb WHERE question_id = $1 AND ordinal = 2`, [questionIds[2], bad])

      const found = (await validateDraft(pool, versionId))!.violations

      expect(found.map((v) => [v.rule, v.questionId])).toEqual([["invalid_formula", questionIds[0]], ["invalid_formula", questionIds[2]]])
      expect(found[0].detail).toContain("Question 1")
    })
  }, 120_000)

  it("reports invalid_figure and figure_mismatch against the stored rows", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool, simpleDoc(undefined, 2))
      const { questionIds } = await idsOf(pool, versionId)

      await pool.query(`UPDATE question SET prompt = 'What is the area?', figure = '{"kind":"rect","w":8,"h":5}' WHERE id = $1`, [questionIds[0]])
      await pool.query(`UPDATE question SET figure = '{"kind":"rect","w":-1,"h":5}' WHERE id = $1`, [questionIds[1]])

      const found = (await validateDraft(pool, versionId))!.violations

      expect(found.map((v) => [v.rule, v.questionId])).toEqual([["figure_mismatch", questionIds[0]], ["invalid_figure", questionIds[1]]])
      expect(found[0].detail).toBe("Question 1: The marked answer does not match the figure. It should be 40 cm².")
    })
  }, 120_000)
})

describe("publish by revision", () => {
  it("an empty created quiz is refused with no_sections, not a check-constraint error", async () => {
    await withDatabase(async (pool) => {
      const made = await createQuiz(pool, { title: "Empty", slug: "empty-2", level: null, actor: ACTOR })
      const out = await publishDraftVersion(pool, { testId: made.testId, now: new Date(), actor: ACTOR, revision: 1 })

      expect(out.ok).toBe(false)
      expect(out.ok === false && out.violations.map((v) => v.code)).toEqual(["no_sections"])
      expect(await audits(pool)).toHaveLength(1)
    })
  }, 120_000)

  it("a stale revision loses with the current one and publishes nothing; the right one publishes and audits it", async () => {
    await withDatabase(async (pool) => {
      const { testId, versionId } = await importDraft(pool)
      const { groupIds } = await idsOf(pool, versionId)

      await addQuestion(pool, { versionId, revision: 1, groupId: groupIds[0], question: { prompt: "More?", type: "single_choice", points: 1, choices: [{ label: "y", isCorrect: true }, { label: "n", isCorrect: false }] }, actor: ACTOR })

      const stale = publishDraftVersion(pool, { testId, now: new Date(), actor: ACTOR, revision: 1 })

      await expect(stale).rejects.toBeInstanceOf(DraftChangedError)
      await expect(stale).rejects.toMatchObject({ revision: 2 })
      expect((await pool.query(`SELECT published_at FROM test_version WHERE id = $1`, [versionId])).rows[0].published_at).toBeNull()

      const out = await publishDraftVersion(pool, { testId, now: new Date(), actor: ACTOR, revision: 2 })

      expect(out.ok).toBe(true)
      expect((await audits(pool)).at(-1)).toMatchObject({ action: "test_published", metadata: { testId, version: 1, revision: 2, clientId: ACTOR.clientId } })
    })
  }, 120_000)

  it("without a revision (operator scripts) it still publishes", async () => {
    await withDatabase(async (pool) => {
      const { testId } = await importDraft(pool)

      expect((await publish(pool, testId)).ok).toBe(true)
    })
  }, 120_000)
})
```

Also update the Phase 1 test `packages/db/test/admin-audit-writes.test.ts`: in the expectation for the published row change `metadata: { testId: imported.testId, version: imported.version, clientId: "quiz-admin-mcp" }` to include `revision: 1`.

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/draft-validation.test.ts`
Expected: FAIL (`Failed to resolve import "../src/formula.js"`).

- [ ] **Step 3: Implement.**

`packages/db/src/formula.ts`:

```ts
import katex from "katex"

const unsafeCommand =
  /\\(?:href|url|includegraphics|htmlClass|htmlId|htmlStyle|htmlData|def|gdef|edef|xdef|let|futurelet|newcommand|renewcommand|providecommand|global)(?![a-z])/u

/**
 * The one definition of "this formula can be shown": same KaTeX options as math
 * import and the learner app's `MathContent`. `null` means it cannot.
 */
export function renderFormula(tex: string, display: boolean): string | null {
  if (tex.length > 4096 || tex.trim() === "" || unsafeCommand.test(tex)) {
    return null
  }

  try {
    return katex.renderToString(tex, {
      displayMode: display,
      trust: false,
      throwOnError: true,
      strict: "error",
      maxExpand: 100,
      maxSize: 10,
      output: "htmlAndMathml",
    })
  } catch {
    return null
  }
}
```

`test-import.repository.ts`: add `import { renderFormula } from "../formula.js"`; in `hasReviewedContent` replace the block from `const { tex, display } = block` through the closing `}` of the `catch` with:

```ts
    const markup = renderFormula(block.tex, block.display)

    if (markup === null) {
      return false
    }

    meaningful ||= hasVisibleMathGlyph(markup)
```

then run `grep -n "unsafeCommand\|katex" packages/db/src/repositories/test-import.repository.ts` and delete the `import katex from "katex"` line and the `const unsafeCommand = ...` statement if nothing else uses them.

`packages/db/src/repositories/draft-validation.repository.ts`:

```ts
import type { PgQueryable } from "@liam-workspace/node-postgres"
import { figureProblem, type ContentBlock, type DraftViolation } from "@pp/common"
import { renderFormula } from "../formula.js"

export interface PublishViolation {
  code: string
  questionId?: string
  sectionId?: string
  groupId?: string
  detail: string
}

interface ViolationRow {
  question_id: string | null
  section_id: string | null
  group_id: string | null
  rule: string
  detail: string
}

/**
 * Read from the `publication_violation` view (migrations 1003, 1004, 1018), not
 * recomputed. `playback_loosened` is not listed: saving a section or group
 * already refuses it, and it is not a rule the API contract declares.
 */
const VIEW_RULES = [
  "too_few_choices",
  "wrong_correct_count",
  "duration_mismatch",
  "capped_image_unviewable",
  "no_sections",
  "empty_section",
  "empty_group",
]

/**
 * `missing_media_asset` has no row in the view: `stimulus.media_asset_id` is a
 * real foreign key. It is checked here anyway because publication is the last
 * gate before immutability and rows can arrive by paths that never saw the key
 * (a seed script, psql, a future editor).
 */
async function checkMissingMedia(tx: PgQueryable, versionId: string): Promise<PublishViolation[]> {
  const { rows } = await tx.query<{ stimulus_id: string; section_id: string | null }>(
    `SELECT st.id AS stimulus_id, qg.test_section_id AS section_id
       FROM stimulus st
  LEFT JOIN question_group qg ON qg.stimulus_id = st.id
      WHERE st.test_version_id = $1
        AND st.media_asset_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM media_asset ma WHERE ma.id = st.media_asset_id)`,
    [versionId],
  )

  return rows.map((row) => ({
    code: "missing_media_asset",
    ...(row.section_id ? { sectionId: row.section_id } : {}),
    detail: `Stimulus ${row.stimulus_id} cites a media asset that does not exist`,
  }))
}

async function checkViewRules(tx: PgQueryable, versionId: string): Promise<PublishViolation[]> {
  const { rows } = await tx.query<ViolationRow>(
    `SELECT question_id, section_id, group_id, rule, detail
       FROM publication_violation
      WHERE test_version_id = $1 AND rule = ANY($2)`,
    [versionId, VIEW_RULES],
  )

  return rows.map((row) => ({
    code: row.rule,
    ...(row.question_id ? { questionId: row.question_id } : {}),
    ...(row.section_id ? { sectionId: row.section_id } : {}),
    ...(row.group_id ? { groupId: row.group_id } : {}),
    detail: row.detail,
  }))
}

/** Formulas and figures: checks that need KaTeX and the figure rules, not SQL. */
async function checkContent(tx: PgQueryable, versionId: string): Promise<PublishViolation[]> {
  const questions = await tx.query<{
    id: string; ordinal: number; prompt: string; prompt_blocks: ContentBlock[] | null
    figure: unknown; section_id: string
  }>(
    `SELECT q.id, q.ordinal, q.prompt, q.prompt_blocks, q.figure, g.test_section_id AS section_id
       FROM question q JOIN question_group g ON g.id = q.question_group_id
      WHERE q.test_version_id = $1 ORDER BY q.ordinal`,
    [versionId],
  )
  const choices = await tx.query<{
    question_id: string; label: string; label_blocks: ContentBlock[] | null; is_correct: boolean
  }>(
    `SELECT c.question_id, c.label, c.label_blocks, c.is_correct
       FROM choice c JOIN question q ON q.id = c.question_id
      WHERE q.test_version_id = $1 ORDER BY c.question_id, c.ordinal`,
    [versionId],
  )
  const out: PublishViolation[] = []

  for (const q of questions.rows) {
    const mine = choices.rows.filter((c) => c.question_id === q.id)
    const blocks = [...(q.prompt_blocks ?? []), ...mine.flatMap((c) => c.label_blocks ?? [])]
    const bad = blocks.filter((b) => b.kind === "math" && renderFormula(b.tex, b.display) === null)

    if (bad.length > 0) {
      out.push({
        code: "invalid_formula",
        questionId: q.id,
        sectionId: q.section_id,
        detail: `Question ${q.ordinal} has a formula that cannot be shown`,
      })
    }

    const problem = figureProblem({
      prompt: q.prompt,
      choices: mine.map((c) => ({ label: c.label, isCorrect: c.is_correct })),
      figure: q.figure,
    })

    if (problem) {
      out.push({
        code: problem.rule,
        questionId: q.id,
        sectionId: q.section_id,
        detail: `Question ${q.ordinal}: ${problem.detail}`,
      })
    }
  }

  return out
}

/** Every reason this version cannot be published. Run inside the caller's transaction. */
export async function collectViolations(tx: PgQueryable, versionId: string): Promise<PublishViolation[]> {
  const view = await checkViewRules(tx, versionId)
  const media = await checkMissingMedia(tx, versionId)
  const content = await checkContent(tx, versionId)

  return [...view, ...media, ...content]
}

export async function validateDraft(
  db: PgQueryable,
  versionId: string,
): Promise<{ versionId: string; revision: number; violations: DraftViolation[] } | null> {
  const head = await db.query<{ revision: number }>(`SELECT revision FROM test_version WHERE id = $1`, [versionId])

  if (head.rows.length === 0) {
    return null
  }

  const found = await collectViolations(db, versionId)

  return {
    versionId,
    revision: head.rows[0].revision,
    violations: found.map(({ code, ...rest }) => ({ rule: code, ...rest })),
  }
}
```

`publish.repository.ts`: delete the `PublishViolation`, `ViolationRow`, `MissingMediaRow` declarations, the `VIEW_RULES` constant (with its doc comment), `checkMissingMedia` and `checkViewRules`; add

```ts
import { collectViolations, type PublishViolation } from "./draft-validation.repository.js"
import { DraftChangedError } from "./draft-errors.js"

export type { PublishViolation }
```

add `revision: number` to `DraftRow`; change the draft SELECT to `SELECT id, version, test_id, revision FROM test_version ...`; replace both `input: { testId: string; now: Date; actor?: AuditActor }` annotations (use replace-all) with `input: { testId: string; now: Date; actor?: AuditActor; revision?: number }`; directly after `const [draft] = draftRows` add

```ts
  if (input.revision !== undefined && draft.revision !== input.revision) {
    throw new DraftChangedError(draft.revision)
  }
```

replace the three violation lines (`const viewViolations ...`, `const mediaViolations ...`, `const violations = [...]`) with `const violations = await collectViolations(tx, draft.id)`; change the audit metadata in the `insertAdminAudit` call to `metadata: { testId: draft.test_id, version: draft.version, revision: draft.revision }`. `admin.ts`: import and export `validateDraft`, and `collectViolations`.

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/db && npx vitest run test/draft-validation.test.ts test/publish-repository.test.ts test/import-export.test.ts test/admin-audit-writes.test.ts`
Expected: PASS. The old "holds the draft lock before each content validation query" test still sees exactly two `FROM publication_violation` / `FROM stimulus st` statements: the new content queries use `FROM question q` and `FROM choice c`, so they are not counted but also run under the lock.

- [ ] **Step 5: Commit**

```bash
git add packages/db
git commit -m "feat(db): one validation module for dry run and publish; publish by revision"
```

---

### Task 13: Admin reads: quiz list and detail fields, version rows, media library

**Files:**
- Modify: `packages/db/src/repositories/admin-read.repository.ts`, `packages/db/src/repositories/media.repository.ts`, `packages/db/src/admin.ts`
- Test: `packages/db/test/admin-library.test.ts`

**Interfaces:**
- Consumes: `AdminTestSummary`/`AdminTestDetail` extensions, `AdminMediaItem`, `AdminMediaPage` (Task 3).
- Produces:
  - `listAdminTests` and `loadAdminTestDetail` now return `slug`, `level`, `archived`, `publishedVersion`, `draftVersionId`, `draftVersion`, `draftRevision`, `questionCount`, `durationSeconds`; detail adds `revision` and `versions: AdminVersionRow[]` (newest first, with `attemptCount`). `status` is `"archived"` whenever `test.archived_at` is set (and the `status=archived` filter matches exactly those).
  - `listAdminMedia(db, { limit, cursor, kind?, search? }): Promise<AdminMediaPage>` (newest first, `search` matches the stored name and the original name, `usedBy` counts stimuli citing the asset) and `loadAdminMedia(db, id): Promise<AdminMediaItem | null>`.
  - `MediaAssetRow` gains `originalName: string | null`; `recordMediaAsset(db, { kind, filename, mimeType, byteSize, checksum, originalName? }, actor?)`; new `recordMediaAssetOrExisting(db, input, actor?): Promise<{ row: MediaAssetRow; created: boolean }>` (`ON CONFLICT (filename) DO NOTHING`, then reads the existing row; audits `media_uploaded` only when it created the row).

- [ ] **Step 1: Write the failing test** `packages/db/test/admin-library.test.ts`

```ts
import { describe, expect, it } from "vitest"
import {
  listAdminMedia,
  listAdminTests,
  loadAdminMedia,
  loadAdminTestDetail,
  recordMediaAsset,
  recordMediaAssetOrExisting,
  reviseQuiz,
  setQuizArchived,
} from "../src/admin.js"
import { InvalidCursorError } from "../src/repositories/catalog.repository.js"
import { withDatabase } from "./helpers/database.js"
import { ACTOR, audits, importDraft, publish, simpleDoc } from "./helpers/authoring.js"

describe("quiz list and detail", () => {
  it("carries slug, level, versions, question count and the draft's revision", async () => {
    await withDatabase(async (pool) => {
      const { testId, slug } = await importDraft(pool, simpleDoc("lib-quiz", 3))

      await publish(pool, testId)
      const revised = await reviseQuiz(pool, { testId, actor: ACTOR })
      const page = await listAdminTests(pool, { limit: 20, cursor: null })

      expect(page.items).toEqual([
        expect.objectContaining({
          id: testId, slug, status: "draft", archived: false, level: "primary-step-1",
          publishedVersion: 1, draftVersionId: revised.versionId, draftVersion: 2, draftRevision: 1,
          questionCount: 3, durationSeconds: 60,
        }),
      ])

      const detail = await loadAdminTestDetail(pool, testId)

      expect(detail?.revision).toBe(1)
      expect(detail?.versions).toEqual([
        { versionId: revised.versionId, version: 2, publishedAt: null, revision: 1, attemptCount: 0 },
        expect.objectContaining({ version: 1, revision: 1, attemptCount: 0, publishedAt: expect.any(String) }),
      ])
    })
  }, 120_000)

  it("an archived quiz reads as archived and is found by that filter only", async () => {
    await withDatabase(async (pool) => {
      const { testId } = await importDraft(pool)

      await publish(pool, testId)
      await setQuizArchived(pool, { testId, archived: true, actor: ACTOR })

      const all = await listAdminTests(pool, { limit: 20, cursor: null })
      const archived = await listAdminTests(pool, { limit: 20, cursor: null, status: "archived" })
      const published = await listAdminTests(pool, { limit: 20, cursor: null, status: "published" })

      expect(all.items[0]).toMatchObject({ status: "archived", archived: true })
      expect(archived.items).toHaveLength(1)
      expect(published.items).toHaveLength(0)
    })
  }, 120_000)
})

describe("media library", () => {
  const asset = (n: number, kind: "audio" | "image" = "audio", originalName: string | null = null) => ({
    kind, filename: `file-${n}.${kind === "audio" ? "mp3" : "png"}`,
    mimeType: kind === "audio" ? "audio/mpeg" : "image/png", byteSize: n, checksum: `sum-${n}`, originalName,
  })

  it("lists newest first with a cursor, filters by kind, searches both names and counts use", async () => {
    await withDatabase(async (pool) => {
      await recordMediaAsset(pool, asset(1, "audio", "Library Book.mp3"))
      await recordMediaAsset(pool, asset(2, "image", "garden.png"))
      const third = await recordMediaAsset(pool, asset(3, "audio"))

      const first = await listAdminMedia(pool, { limit: 2, cursor: null })
      expect(first.items.map((i) => i.filename)).toEqual(["file-3.mp3", "file-2.png"])
      expect(first.nextCursor).not.toBeNull()

      const rest = await listAdminMedia(pool, { limit: 2, cursor: first.nextCursor })
      expect(rest.items.map((i) => i.filename)).toEqual(["file-1.mp3"])
      expect(rest.nextCursor).toBeNull()

      expect((await listAdminMedia(pool, { limit: 20, cursor: null, kind: "image" })).items.map((i) => i.filename)).toEqual(["file-2.png"])
      expect((await listAdminMedia(pool, { limit: 20, cursor: null, search: "library" })).items.map((i) => i.originalName)).toEqual(["Library Book.mp3"])
      expect((await listAdminMedia(pool, { limit: 20, cursor: null, search: "file-3" })).items).toHaveLength(1)

      const { versionId } = await importDraft(pool)
      await pool.query(
        `INSERT INTO stimulus (test_version_id, type, media_asset_id) VALUES ($1, 'audio', $2), ($1, 'audio', $2)`,
        [versionId, third.id],
      )
      expect((await loadAdminMedia(pool, third.id))?.usedBy).toBe(2)
      expect(await loadAdminMedia(pool, "00000000-0000-4000-8000-000000000000")).toBeNull()
    })
  }, 120_000)

  it("recordMediaAssetOrExisting creates once, then returns the existing row", async () => {
    await withDatabase(async (pool) => {
      const first = await recordMediaAssetOrExisting(pool, asset(7), ACTOR)
      const again = await recordMediaAssetOrExisting(pool, { ...asset(7), originalName: "other.mp3" }, ACTOR)

      expect(first.created).toBe(true)
      expect(again).toMatchObject({ created: false, row: { id: first.row.id } })
      expect((await pool.query(`SELECT 1 FROM media_asset`)).rowCount).toBe(1)
      expect((await audits(pool)).map((a) => a.action)).toEqual(["media_uploaded"])
    })
  }, 120_000)

  it("a bad cursor is the existing InvalidCursorError", async () => {
    await withDatabase(async (pool) => {
      await expect(listAdminMedia(pool, { limit: 5, cursor: "not-a-cursor" })).rejects.toBeInstanceOf(InvalidCursorError)
    })
  }, 120_000)
})
```

If `test/admin-read.test.ts` pins an exact summary object, change that assertion to `toMatchObject`: run it after Step 3 and fix only what fails because of the added fields.

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/admin-library.test.ts`
Expected: FAIL (`listAdminMedia` is not exported).

- [ ] **Step 3: Implement.**

`media.repository.ts`: add `originalName: string | null` to `MediaAssetRow` and `original_name: string | null` to `MediaAssetDbRow`; map `originalName: row.original_name` in `toMediaAsset`; change `COLUMNS` to `` `id, kind, filename, mime_type, byte_size, checksum, original_name` ``; and rewrite `recordMediaAsset` and add the new function (the audit block is Phase 1's; keep its exact `insertAdminAudit` call):

```ts
type MediaInput = {
  kind: MediaKind
  filename: string
  mimeType: string
  byteSize: number
  checksum: string
  originalName?: string | null
}

async function auditUpload(db: PgQueryable, row: MediaAssetRow, actor: AuditActor | undefined): Promise<void> {
  if (actor) {
    await insertAdminAudit(db, actor, {
      action: "media_uploaded",
      resourceType: "media_asset",
      resourceId: row.id,
      metadata: { filename: row.filename, kind: row.kind, byteSize: row.byteSize },
    })
  }
}

export async function recordMediaAsset(db: PgQueryable, input: MediaInput, actor?: AuditActor): Promise<MediaAssetRow> {
  const { rows } = await db.query<MediaAssetDbRow>(
    `INSERT INTO media_asset (kind, filename, mime_type, byte_size, checksum, original_name)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${COLUMNS}`,
    [input.kind, input.filename, input.mimeType, input.byteSize, input.checksum, input.originalName ?? null],
  )
  const row = toMediaAsset(rows[0])

  await auditUpload(db, row, actor)

  return row
}

/** Same bytes, same content-addressed filename: return what is already stored. */
export async function recordMediaAssetOrExisting(
  db: PgQueryable,
  input: MediaInput,
  actor?: AuditActor,
): Promise<{ row: MediaAssetRow; created: boolean }> {
  const inserted = await db.query<MediaAssetDbRow>(
    `INSERT INTO media_asset (kind, filename, mime_type, byte_size, checksum, original_name)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (filename) DO NOTHING
     RETURNING ${COLUMNS}`,
    [input.kind, input.filename, input.mimeType, input.byteSize, input.checksum, input.originalName ?? null],
  )

  if (inserted.rows.length > 0) {
    const row = toMediaAsset(inserted.rows[0])

    await auditUpload(db, row, actor)

    return { row, created: true }
  }

  const existing = await db.query<MediaAssetDbRow>(`SELECT ${COLUMNS} FROM media_asset WHERE filename = $1`, [input.filename])

  return { row: toMediaAsset(existing.rows[0]), created: false }
}
```

(Reconcile with Phase 1's audited `recordMediaAsset`: it already imports `insertAdminAudit` and `AuditActor`; keep that import and delete its inline audit block in favour of `auditUpload`.)

`admin-read.repository.ts`:
- `Cursor["kind"]` gains `"media"`; in `decodeCursor` change `(kind === "results" && !isResultTimestamp(candidate.key))` to `((kind === "results" || kind === "media") && !isResultTimestamp(candidate.key))`.
- replace `TestDbRow`, `TEST_PROJECTION` and `toTestSummary` with:

```ts
interface TestDbRow {
  id: string
  slug: string
  title: string
  level: "primary-step-1" | "primary-step-2" | null
  status: "draft" | "published" | "archived"
  archived: boolean
  current_version_id: string | null
  updated_at: Date
  version_id: string
  duration_seconds: number
  revision: number
  published_version: number | null
  draft_version_id: string | null
  draft_version: number | null
  draft_revision: number | null
  question_count: string
}

// The latest version is the editable one when a draft exists (a draft always
// has the highest version number). Publication state and archive state are
// independent; an archived quiz reads as archived whatever its versions.
const TEST_PROJECTION = `
  SELECT t.id, t.slug, tv.title, tv.level::text AS level,
         CASE WHEN t.archived_at IS NOT NULL THEN 'archived'
              WHEN tv.published_at IS NULL THEN 'draft' ELSE 'published' END AS status,
         (t.archived_at IS NOT NULL) AS archived,
         t.current_version_id, GREATEST(t.updated_at, tv.created_at) AS updated_at,
         tv.id AS version_id, tv.duration_seconds, tv.revision,
         pub.version AS published_version,
         CASE WHEN tv.published_at IS NULL THEN tv.id END AS draft_version_id,
         CASE WHEN tv.published_at IS NULL THEN tv.version END AS draft_version,
         CASE WHEN tv.published_at IS NULL THEN tv.revision END AS draft_revision,
         (SELECT count(*) FROM question q WHERE q.test_version_id = tv.id) AS question_count
    FROM test t
    JOIN LATERAL (
      SELECT id, title, level, published_at, created_at, duration_seconds, revision, version
        FROM test_version WHERE test_id = t.id ORDER BY version DESC LIMIT 1
    ) tv ON true
    LEFT JOIN test_version pub ON pub.id = t.current_version_id
`

function toTestSummary(row: TestDbRow): AdminTestSummary {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    currentVersionId: row.current_version_id,
    updatedAt: row.updated_at.toISOString(),
    slug: row.slug,
    level: row.level,
    archived: row.archived,
    publishedVersion: row.published_version,
    draftVersionId: row.draft_version_id,
    draftVersion: row.draft_version,
    draftRevision: row.draft_revision,
    questionCount: Number(row.question_count),
    durationSeconds: row.duration_seconds,
  }
}
```

- in `loadAdminTestDetail` change the generic to `TestDbRow & { sections: AdminTestDetail["sections"]; versions: AdminVersionRow[] }` (import `AdminVersionRow`), add to the SELECT list after the `sections` subquery (before `FROM selected`):

```sql
, COALESCE((
      SELECT jsonb_agg(jsonb_build_object('versionId', v.id, 'version', v.version,
        'publishedAt', v.published_at, 'revision', v.revision,
        'attemptCount', (SELECT count(*) FROM attempt a WHERE a.test_version_id = v.id))
        ORDER BY v.version DESC)
        FROM test_version v WHERE v.test_id = selected.id
    ), '[]'::jsonb) AS versions
```

and the return becomes `{ ...toTestSummary(row), versionId: row.version_id, description: null, durationSeconds: row.duration_seconds, revision: row.revision, versions: row.versions, sections: row.sections }`.

- append the media reads:

```ts
const MEDIA_SELECT = `
  SELECT ma.id, ma.kind::text AS kind, ma.filename, ma.original_name, ma.mime_type,
         ma.byte_size, ma.checksum, ma.created_at, ma.created_at::text AS created_key,
         (SELECT count(*) FROM stimulus st WHERE st.media_asset_id = ma.id) AS used_by
    FROM media_asset ma`

interface MediaListRow {
  id: string; kind: "audio" | "image"; filename: string; original_name: string | null
  mime_type: string; byte_size: string; checksum: string; created_at: Date
  created_key: string; used_by: string
}

function toMediaItem(row: MediaListRow): AdminMediaItem {
  return {
    id: row.id, kind: row.kind, filename: row.filename, originalName: row.original_name,
    mimeType: row.mime_type, byteSize: Number(row.byte_size), checksum: row.checksum,
    createdAt: row.created_at.toISOString(), usedBy: Number(row.used_by),
  }
}

export async function listAdminMedia(
  db: PgQueryable,
  query: AdminPagination & { kind?: "audio" | "image"; search?: string },
): Promise<AdminMediaPage> {
  const cursor = decodeCursor(query, "media")
  const { rows } = await db.query<MediaListRow>(
    `${MEDIA_SELECT}
      WHERE ($1::text IS NULL OR ma.kind::text = $1)
        AND ($2::text IS NULL OR ma.filename ILIKE '%' || $2 || '%' OR ma.original_name ILIKE '%' || $2 || '%')
        AND ($3::timestamptz IS NULL OR (ma.created_at, ma.id) < ($3::timestamptz, $4::uuid))
      ORDER BY ma.created_at DESC, ma.id DESC LIMIT $5`,
    [query.kind ?? null, query.search ?? null, cursor?.key ?? null, cursor?.id ?? null, query.limit + 1],
  )
  const items = rows.slice(0, query.limit)
  const last = items.at(-1)

  return {
    items: items.map(toMediaItem),
    nextCursor: rows.length > query.limit && last ? encodeCursor("media", last.created_key, last.id) : null,
  }
}

export async function loadAdminMedia(db: PgQueryable, id: string): Promise<AdminMediaItem | null> {
  const { rows } = await db.query<MediaListRow>(`${MEDIA_SELECT} WHERE ma.id = $1`, [id])

  return rows.length === 0 ? null : toMediaItem(rows[0])
}
```

(import `AdminMediaItem`, `AdminMediaPage`, `AdminVersionRow` as types from `@pp/common`). `admin.ts`: export `listAdminMedia`, `loadAdminMedia`, `recordMediaAssetOrExisting`.

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/common build && cd packages/db && npx vitest run test/admin-library.test.ts test/admin-read.test.ts`
Expected: PASS. `a bad cursor` expects the thrown `InvalidCursorError` (an `Error`); if `decodeCursor` throws a `ZodError` for a cursor of 14 characters, keep `toThrow()` without the matcher.

- [ ] **Step 5: Commit**

```bash
git add packages/db
git commit -m "feat(db): quiz list and detail carry draft and version info; media library read; ticket-ready media repository"
```

---

### Task 14: Media upload tickets: create, find by token, redeem once

**Files:**
- Create: `packages/db/src/repositories/media-upload-ticket.repository.ts`
- Modify: `packages/db/src/admin.ts`
- Test: `packages/db/test/media-tickets.test.ts`

**Interfaces:**
- Consumes: `recordMediaAssetOrExisting` (Task 13), `insertAdminAudit`, `MediaAssetRow`, migration 1018's `media_upload_ticket`.
- Produces:
  - `UPLOAD_TICKET_TTL_MS = 600_000`, `hashUploadToken(token: string): string` (SHA-256 hex of the token text).
  - `interface UploadTicketRow { id: string; kind: MediaKind; mimeType: string; createdBy: string; createdClientId: string | null; expiresAt: Date; usedAt: Date | null; mediaAssetId: string | null }`; `type TicketState = "pending" | "used" | "expired"`; `ticketState(ticket, now): TicketState` (used wins over expired).
  - `createUploadTicket(pool, { kind, mimeType, now, actor }): Promise<{ id: string; token: string; expiresAt: Date }>`: token is 32 random bytes in base64url (43 characters), shown once, only its hash is stored; audit `media_upload_ticket_created`.
  - `findTicketByToken(db, token): Promise<UploadTicketRow | null>`; `loadUploadTicket(db, id): Promise<{ ticket: UploadTicketRow; media: MediaAssetRow | null } | null>`.
  - `class UploadTicketError extends Error { readonly code: "not_found" | "used" | "expired" | "not_yours" | "mime_mismatch" }`
  - `completeUploadTicket(pool, { ticketId, now, actor, requireSubject?, file: { mimeType, byteSize, checksum, filename, originalName }, write: () => Promise<void> }): Promise<{ asset: MediaAssetRow; duplicate: boolean }>`: one transaction that locks the ticket row (`FOR UPDATE`), re-checks state, subject (when `requireSubject` is given, the browser path) and MIME type, inserts the asset or finds the existing one by filename, calls `write()` only for a new asset (its failure rolls everything back, so the ticket stays usable), marks the ticket used with the asset, audits `media_upload_ticket_completed`.

- [ ] **Step 1: Write the failing test** `packages/db/test/media-tickets.test.ts`

```ts
import { createHash } from "node:crypto"
import type pg from "pg"
import { describe, expect, it, vi } from "vitest"
import {
  UploadTicketError,
  completeUploadTicket,
  createUploadTicket,
  findTicketByToken,
  hashUploadToken,
  loadUploadTicket,
  ticketState,
} from "../src/repositories/media-upload-ticket.repository.js"
import { withDatabase } from "./helpers/database.js"
import { ACTOR, audits } from "./helpers/authoring.js"

const NOW = new Date("2026-12-02T10:00:00.000Z")
const file = (n: number, over: Partial<{ mimeType: string; originalName: string | null }> = {}) => ({
  mimeType: "audio/mpeg", byteSize: n, checksum: `sum-${n}`, filename: `sum-${n}.mp3`, originalName: "talk.mp3", ...over,
})
const ticket = (pool: pg.Pool, mimeType = "audio/mpeg") =>
  createUploadTicket(pool, { kind: mimeType.startsWith("audio") ? "audio" : "image", mimeType, now: NOW, actor: ACTOR })

async function expectCode(promise: Promise<unknown>, code: UploadTicketError["code"]) {
  await expect(promise).rejects.toBeInstanceOf(UploadTicketError)
  await expect(promise).rejects.toMatchObject({ code })
}

describe("create and find", () => {
  it("stores only the hash, expires in ten minutes and is found by its token", async () => {
    await withDatabase(async (pool) => {
      const made = await ticket(pool)

      expect(made.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(made.expiresAt).toEqual(new Date("2026-12-02T10:10:00.000Z"))

      const stored = await pool.query<{ token_hash: string }>(`SELECT token_hash FROM media_upload_ticket`)
      expect(stored.rows).toEqual([{ token_hash: createHash("sha256").update(made.token).digest("hex") }])
      expect(JSON.stringify(stored.rows)).not.toContain(made.token)
      expect(hashUploadToken(made.token)).toBe(stored.rows[0].token_hash)

      expect(await findTicketByToken(pool, made.token)).toMatchObject({ id: made.id, kind: "audio", mimeType: "audio/mpeg", createdBy: ACTOR.subject, usedAt: null })
      expect(await findTicketByToken(pool, `${made.token.slice(0, 42)}x`)).toBeNull()
      expect((await audits(pool)).map((a) => a.action)).toEqual(["media_upload_ticket_created"])
    })
  }, 120_000)

  it("reports state: pending, expired, used (used wins)", async () => {
    await withDatabase(async (pool) => {
      const made = await ticket(pool)
      const row = (await findTicketByToken(pool, made.token))!

      expect(ticketState(row, new Date("2026-12-02T10:09:59Z"))).toBe("pending")
      expect(ticketState(row, new Date("2026-12-02T10:10:00Z"))).toBe("expired")
      expect(ticketState({ ...row, usedAt: NOW, mediaAssetId: "x" }, new Date("2026-12-02T11:00:00Z"))).toBe("used")
    })
  }, 120_000)
})

describe("completeUploadTicket", () => {
  it("records the asset, writes the file once, marks the ticket used and audits both", async () => {
    await withDatabase(async (pool) => {
      const made = await ticket(pool)
      const write = vi.fn().mockResolvedValue(undefined)
      const out = await completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: ACTOR, file: file(11), write })

      expect(out).toMatchObject({ duplicate: false, asset: { filename: "sum-11.mp3", originalName: "talk.mp3", byteSize: 11 } })
      expect(write).toHaveBeenCalledOnce()

      const loaded = await loadUploadTicket(pool, made.id)
      expect(loaded?.ticket.usedAt).not.toBeNull()
      expect(loaded?.media?.id).toBe(out.asset.id)
      // The last two share one transaction, hence one timestamp: compare as a set.
      expect((await audits(pool)).map((a) => a.action).sort()).toEqual(["media_upload_ticket_completed", "media_upload_ticket_created", "media_uploaded"])
    })
  }, 120_000)

  it("works once; an expired ticket and a wrong MIME type are refused and leave it usable", async () => {
    await withDatabase(async (pool) => {
      const write = vi.fn().mockResolvedValue(undefined)
      const made = await ticket(pool)

      await expectCode(completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: ACTOR, file: file(1, { mimeType: "audio/wav" }), write }), "mime_mismatch")
      await expectCode(completeUploadTicket(pool, { ticketId: made.id, now: new Date("2026-12-02T10:10:00Z"), actor: ACTOR, file: file(1), write }), "expired")
      expect(write).not.toHaveBeenCalled()

      await completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: ACTOR, file: file(1), write })
      await expectCode(completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: ACTOR, file: file(2), write }), "used")
      await expectCode(
        completeUploadTicket(pool, { ticketId: "00000000-0000-4000-8000-000000000000", now: NOW, actor: ACTOR, file: file(3), write }),
        "not_found",
      )
      expect((await pool.query(`SELECT 1 FROM media_asset`)).rowCount).toBe(1)
    })
  }, 120_000)

  it("a failed file write rolls the row back and the ticket can be retried", async () => {
    await withDatabase(async (pool) => {
      const made = await ticket(pool)
      const broken = vi.fn().mockRejectedValue(new Error("disk full"))

      await expect(completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: ACTOR, file: file(5), write: broken })).rejects.toThrow("disk full")
      expect((await pool.query(`SELECT 1 FROM media_asset`)).rowCount).toBe(0)
      expect(ticketState((await loadUploadTicket(pool, made.id))!.ticket, NOW)).toBe("pending")

      const out = await completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: ACTOR, file: file(5), write: vi.fn().mockResolvedValue(undefined) })
      expect(out.duplicate).toBe(false)
    })
  }, 120_000)

  it("identical bytes resolve a second ticket to the existing asset without a second row or write", async () => {
    await withDatabase(async (pool) => {
      const write = vi.fn().mockResolvedValue(undefined)
      const a = await ticket(pool)
      const b = await ticket(pool)
      const first = await completeUploadTicket(pool, { ticketId: a.id, now: NOW, actor: ACTOR, file: file(9), write })
      const second = await completeUploadTicket(pool, { ticketId: b.id, now: NOW, actor: ACTOR, file: file(9), write })

      expect(second).toMatchObject({ duplicate: true, asset: { id: first.asset.id } })
      expect(write).toHaveBeenCalledOnce()
      expect((await pool.query(`SELECT 1 FROM media_asset`)).rowCount).toBe(1)
      expect((await loadUploadTicket(pool, b.id))?.media?.id).toBe(first.asset.id)
    })
  }, 120_000)

  it("the browser path must be the ticket's own admin", async () => {
    await withDatabase(async (pool) => {
      const made = await ticket(pool)

      await expectCode(
        completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: { subject: "oidc|other", clientId: "quiz-admin-web" }, requireSubject: "oidc|other", file: file(4), write: vi.fn() }),
        "not_yours",
      )
      await completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: { subject: ACTOR.subject, clientId: "quiz-admin-web" }, requireSubject: ACTOR.subject, file: file(4), write: vi.fn().mockResolvedValue(undefined) })
    })
  }, 120_000)

  it("two uploads racing on one ticket: one wins, one is refused as used, one media row", async () => {
    await withDatabase(async (pool) => {
      const made = await ticket(pool)
      const slowWrite = () => new Promise<void>((resolve) => setTimeout(resolve, 200))
      const race = (n: number) => completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: ACTOR, file: file(n), write: slowWrite })
      const results = await Promise.allSettled([race(21), race(22)])
      const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected")

      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
      expect(lost).toHaveLength(1)
      expect(lost[0].reason).toMatchObject({ code: "used" })
      expect((await pool.query(`SELECT 1 FROM media_asset`)).rowCount).toBe(1)
    })
  }, 120_000)
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/media-tickets.test.ts`
Expected: FAIL (`Failed to resolve import ".../media-upload-ticket.repository.js"`).

- [ ] **Step 3: Implement** `packages/db/src/repositories/media-upload-ticket.repository.ts`

```ts
import { createHash, randomBytes } from "node:crypto"
import { withTransaction, type PgQueryable } from "@liam-workspace/node-postgres"
import type pg from "pg"
import { insertAdminAudit, type AuditActor } from "./admin-audit.repository.js"
import { recordMediaAssetOrExisting, type MediaAssetRow, type MediaKind } from "./media.repository.js"

export const UPLOAD_TICKET_TTL_MS = 10 * 60 * 1000

export interface UploadTicketRow {
  id: string
  kind: MediaKind
  mimeType: string
  createdBy: string
  createdClientId: string | null
  expiresAt: Date
  usedAt: Date | null
  mediaAssetId: string | null
}

export type TicketState = "pending" | "used" | "expired"

export class UploadTicketError extends Error {
  constructor(readonly code: "not_found" | "used" | "expired" | "not_yours" | "mime_mismatch") {
    super(`upload ticket: ${code}`)
  }
}

interface TicketDbRow {
  id: string
  kind: MediaKind
  mime_type: string
  created_by: string
  created_client_id: string | null
  expires_at: Date
  used_at: Date | null
  media_asset_id: string | null
}

const COLUMNS = `id, kind, mime_type, created_by, created_client_id, expires_at, used_at, media_asset_id`

function toTicket(row: TicketDbRow): UploadTicketRow {
  return {
    id: row.id, kind: row.kind, mimeType: row.mime_type, createdBy: row.created_by,
    createdClientId: row.created_client_id, expiresAt: row.expires_at,
    usedAt: row.used_at, mediaAssetId: row.media_asset_id,
  }
}

export function hashUploadToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

export function ticketState(ticket: UploadTicketRow, now: Date): TicketState {
  if (ticket.usedAt !== null) {
    return "used"
  }

  return ticket.expiresAt.getTime() <= now.getTime() ? "expired" : "pending"
}

export function createUploadTicket(
  pool: pg.Pool,
  input: { kind: MediaKind; mimeType: string; now: Date; actor: AuditActor },
): Promise<{ id: string; token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url")
  const expiresAt = new Date(input.now.getTime() + UPLOAD_TICKET_TTL_MS)

  return withTransaction(pool, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO media_upload_ticket (token_hash, kind, mime_type, created_by, created_client_id, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [hashUploadToken(token), input.kind, input.mimeType, input.actor.subject, input.actor.clientId, input.now, expiresAt],
    )

    await insertAdminAudit(tx, input.actor, {
      action: "media_upload_ticket_created",
      resourceType: "media_upload_ticket",
      resourceId: rows[0].id,
      metadata: { kind: input.kind, mimeType: input.mimeType, expiresAt: expiresAt.toISOString() },
    })

    return { id: rows[0].id, token, expiresAt }
  })
}

export async function findTicketByToken(db: PgQueryable, token: string): Promise<UploadTicketRow | null> {
  const { rows } = await db.query<TicketDbRow>(
    `SELECT ${COLUMNS} FROM media_upload_ticket WHERE token_hash = $1`,
    [hashUploadToken(token)],
  )

  return rows.length === 0 ? null : toTicket(rows[0])
}

export async function loadUploadTicket(
  db: PgQueryable,
  id: string,
): Promise<{ ticket: UploadTicketRow; media: MediaAssetRow | null } | null> {
  const { rows } = await db.query<TicketDbRow>(`SELECT ${COLUMNS} FROM media_upload_ticket WHERE id = $1`, [id])

  if (rows.length === 0) {
    return null
  }

  const ticket = toTicket(rows[0])
  const media =
    ticket.mediaAssetId === null
      ? null
      : (
          await db.query<{
            id: string; kind: MediaKind; filename: string; mime_type: string
            byte_size: string; checksum: string; original_name: string | null
          }>(
            `SELECT id, kind, filename, mime_type, byte_size, checksum, original_name FROM media_asset WHERE id = $1`,
            [ticket.mediaAssetId],
          )
        ).rows.map((r) => ({
          id: r.id, kind: r.kind, filename: r.filename, mimeType: r.mime_type,
          byteSize: Number(r.byte_size), checksum: r.checksum, originalName: r.original_name,
        }))[0] ?? null

  return { ticket, media }
}

export function completeUploadTicket(
  pool: pg.Pool,
  input: {
    ticketId: string
    now: Date
    actor: AuditActor
    /** The browser path: the caller must be the admin who asked for the ticket. */
    requireSubject?: string
    file: { mimeType: string; byteSize: number; checksum: string; filename: string; originalName: string | null }
    /** Writes the bytes. Called only for a NEW asset, inside the transaction. */
    write: () => Promise<void>
  },
): Promise<{ asset: MediaAssetRow; duplicate: boolean }> {
  return withTransaction(pool, async (tx) => {
    // The row lock is what makes two racing uploads take turns: the second one
    // reads the ticket after the first committed and finds it used.
    const found = await tx.query<TicketDbRow>(
      `SELECT ${COLUMNS} FROM media_upload_ticket WHERE id = $1 FOR UPDATE`,
      [input.ticketId],
    )

    if (found.rows.length === 0) {
      throw new UploadTicketError("not_found")
    }

    const ticket = toTicket(found.rows[0])
    const state = ticketState(ticket, input.now)

    if (state === "used") {
      throw new UploadTicketError("used")
    }

    if (state === "expired") {
      throw new UploadTicketError("expired")
    }

    if (input.requireSubject !== undefined && ticket.createdBy !== input.requireSubject) {
      throw new UploadTicketError("not_yours")
    }

    if (ticket.mimeType !== input.file.mimeType) {
      throw new UploadTicketError("mime_mismatch")
    }

    const { row, created } = await recordMediaAssetOrExisting(
      tx,
      {
        kind: ticket.kind,
        filename: input.file.filename,
        mimeType: input.file.mimeType,
        byteSize: input.file.byteSize,
        checksum: input.file.checksum,
        originalName: input.file.originalName,
      },
      input.actor,
    )

    if (created) {
      await input.write()
    }

    await tx.query(
      `UPDATE media_upload_ticket SET used_at = $2, media_asset_id = $3 WHERE id = $1 AND used_at IS NULL`,
      [ticket.id, input.now, row.id],
    )
    await insertAdminAudit(tx, input.actor, {
      action: "media_upload_ticket_completed",
      resourceType: "media_upload_ticket",
      resourceId: ticket.id,
      metadata: { assetId: row.id, duplicate: !created },
    })

    return { asset: row, duplicate: !created }
  })
}
```

`admin.ts`: re-export `UploadTicketError`, `completeUploadTicket`, `createUploadTicket`, `findTicketByToken`, `loadUploadTicket`, `ticketState`, `hashUploadToken`, `UPLOAD_TICKET_TTL_MS` and the types `UploadTicketRow`, `TicketState`.

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/db && npx vitest run test/media-tickets.test.ts`
Expected: PASS. If the race test shows two fulfilled results, the `FOR UPDATE` is missing or the two calls share one connection: each `completeUploadTicket` must call `withTransaction(pool, ...)` (a connection per call).

- [ ] **Step 5: Commit**

```bash
git add packages/db
git commit -m "feat(db): hashed single-use media upload tickets with duplicate resolution and race safety"
```

---

### Task 15: Archived quizzes: hidden from the library, no new attempts, in-progress attempts finish

**Files:**
- Modify: `packages/db/src/repositories/catalog.repository.ts`, `packages/db/src/repositories/attempt.repository.ts`
- Test: `packages/db/test/archived-quiz.test.ts`

**Interfaces:**
- Consumes: `test.archived_at` (migration 1018), `setQuizArchived`.
- Produces (behaviour): `listPublishedTests` omits archived quizzes; `loadTestBrief` (and therefore `loadOfflineBundle`) returns `null` for an archived quiz unless the student has an in-progress attempt on its current version; `startOrResumeAttempt` throws `TestNotFoundError` for an archived quiz when it would create a new attempt (including after finalizing an expired one) but still resumes a live one. Results, history and review read by attempt and are untouched.

- [ ] **Step 1: Write the failing test** `packages/db/test/archived-quiz.test.ts`

```ts
import { describe, expect, it } from "vitest"
import { setQuizArchived } from "../src/admin.js"
import { loadOfflineBundle } from "../src/repositories/offline-bundle.repository.js"
import { listPublishedTests, loadTestBrief } from "../src/repositories/catalog.repository.js"
import { startOrResumeAttempt, TestNotFoundError } from "../src/repositories/attempt.repository.js"
import { withDatabase } from "./helpers/database.js"
import { seedPublishedTest } from "./helpers/fixtures.js"
import { ACTOR } from "./helpers/authoring.js"

const NOW = new Date("2026-12-02T10:00:00.000Z")

describe("an archived quiz", () => {
  it("leaves the library and refuses new attempts and the brief", async () => {
    await withDatabase(async (pool) => {
      const f = await seedPublishedTest(pool)
      const library = () => listPublishedTests(pool, { studentId: f.studentId, limit: 20, cursor: null })

      expect((await library()).tests).toHaveLength(1)
      await setQuizArchived(pool, { testId: f.testId, archived: true, actor: ACTOR })

      expect((await library()).tests).toHaveLength(0)
      expect(await loadTestBrief(pool, { slug: f.slug, studentId: f.studentId })).toBeNull()
      expect(await loadOfflineBundle(pool, { slug: f.slug, studentId: f.studentId })).toBeNull()
      await expect(startOrResumeAttempt(pool, { studentId: f.studentId, slug: f.slug, now: NOW })).rejects.toBeInstanceOf(TestNotFoundError)

      await setQuizArchived(pool, { testId: f.testId, archived: false, actor: ACTOR })
      expect((await library()).tests).toHaveLength(1)
      expect((await startOrResumeAttempt(pool, { studentId: f.studentId, slug: f.slug, now: NOW })).resumed).toBe(false)
    })
  }, 120_000)

  it("lets an attempt already in progress be seen, resumed and finished", async () => {
    await withDatabase(async (pool) => {
      const f = await seedPublishedTest(pool)
      const started = await startOrResumeAttempt(pool, { studentId: f.studentId, slug: f.slug, now: NOW })

      await setQuizArchived(pool, { testId: f.testId, archived: true, actor: ACTOR })

      expect(await loadTestBrief(pool, { slug: f.slug, studentId: f.studentId })).toMatchObject({ slug: f.slug, inProgressAttemptId: started.attempt.id })
      const again = await startOrResumeAttempt(pool, { studentId: f.studentId, slug: f.slug, now: NOW })
      expect(again).toMatchObject({ resumed: true })
      expect(again.attempt.id).toBe(started.attempt.id)
    })
  }, 120_000)

  it("an expired in-progress attempt cannot be replaced by a new one, and past results stay readable", async () => {
    await withDatabase(async (pool) => {
      const f = await seedPublishedTest(pool)
      const started = await startOrResumeAttempt(pool, { studentId: f.studentId, slug: f.slug, now: NOW })

      await pool.query(`UPDATE attempt SET started_at = $2, expires_at = $3 WHERE id = $1`, [started.attempt.id, new Date("2026-12-02T08:00:00Z"), new Date("2026-12-02T09:00:00Z")])
      await setQuizArchived(pool, { testId: f.testId, archived: true, actor: ACTOR })

      await expect(startOrResumeAttempt(pool, { studentId: f.studentId, slug: f.slug, now: NOW })).rejects.toBeInstanceOf(TestNotFoundError)
      expect((await pool.query(`SELECT status FROM attempt WHERE id = $1`, [started.attempt.id])).rows[0].status).toBe("in_progress")
    })
  }, 120_000)
})
```

(Past results and history read by attempt id, not through the quiz row; their existing suites already cover them, and `archived_at` is not read by those queries.)

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/archived-quiz.test.ts`
Expected: FAIL (the archived quiz is still listed).

- [ ] **Step 3: Implement.**

`catalog.repository.ts`:
- in `PAGE_QUERY` replace `     WHERE $2::text IS NULL OR (tv.title, t.id) > ($2::text, $3::uuid)` with `     WHERE t.archived_at IS NULL AND ($2::text IS NULL OR (tv.title, t.id) > ($2::text, $3::uuid))`;
- at the end of `TEST_BRIEF_QUERY` replace the last two lines (`   WHERE t.slug = $1` followed by the closing backtick) with `   WHERE t.slug = $1 AND (t.archived_at IS NULL OR ip.attempt_id IS NOT NULL)` followed by the backtick (`ip` is the in-progress lateral join already in that query).

`attempt.repository.ts`: replace the first query in `startOrResumeAttempt` and the call below it with:

```ts
  const { rows: versionRows } = await db.query<{ version_id: string; archived: boolean }>(
    `SELECT tv.id AS version_id, (t.archived_at IS NOT NULL) AS archived
       FROM test t
       JOIN test_version tv ON tv.id = t.current_version_id AND tv.published_at IS NOT NULL
      WHERE t.slug = $1`,
    [input.slug],
  )

  if (versionRows.length === 0) {
    throw new TestNotFoundError(input.slug)
  }

  const [{ version_id: versionId, archived }] = versionRows

  return withTransaction(db as pg.Pool, (tx) =>
    startOrResumeInTransaction(tx, {
      studentId: input.studentId,
      versionId,
      now: input.now,
      archivedSlug: archived ? input.slug : null,
    }),
  )
```

and in `startOrResumeInTransaction` add `archivedSlug?: string | null` to its `input` type; call `refuseIfArchived(input)` immediately before each of the two `return createAttempt(...)` statements, where

```ts
function refuseIfArchived(input: { archivedSlug?: string | null }): void {
  if (input.archivedSlug) {
    throw new TestNotFoundError(input.archivedSlug)
  }
}
```

(the throw rolls the transaction back, so a refused start does not leave the expired attempt finalized; it is finalized lazily the next time that attempt is read). Run `grep -n "startOrResumeInTransaction" packages/db/src -r`: if another caller exists, it simply omits `archivedSlug`.

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/db && npx vitest run test/archived-quiz.test.ts test/catalog-repository.test.ts test/attempt-repository.test.ts test/offline-bundle-repository.test.ts`
Expected: PASS (the three existing suites are the regression check for the changed SQL).

- [ ] **Step 5: Commit**

```bash
git add packages/db
git commit -m "feat(db): archived quizzes leave the library and take no new attempts; in-progress attempts finish"
```

---


## Interfaces for later plans (this file's output, used by the API, MCP and admin files)

`@pp/db/admin` additions, all `(pool, input)` with `actor: AuditActor` required unless stated:

- Settings and structure: `patchDraftSettings`, `addSection`, `updateSection`, `removeSection`, `addGroup`, `updateGroup`, `removeGroup`, `reorderDraft`.
- Questions: `addQuestion` (returns `{ id, questionKey, revision }`), `removeQuestion`, `patchDraftQuestion` (returns the question plus `revision`; `actor` optional only so legacy tests and scripts keep working: the server always passes it).
- Validation and publication: `validateDraft(db, versionId)`, `collectViolations`, `publishDraftVersion(db, { testId, now, actor?, revision? })`, `renderFormula`.
- Reads: `loadVersionDetail`, `listAdminMedia`, `loadAdminMedia`, quiz list/detail with the added fields.
- Media: `recordMediaAsset`, `recordMediaAssetOrExisting`, ticket functions and `UploadTicketError` (codes `not_found | used | expired | not_yours | mime_mismatch`).
- Errors thrown (the HTTP layer in a5 maps each): `DraftChangedError(revision)` 409 `draft_changed`; `PublishedVersionMutationError` 409 `published_version_immutable`; `DraftVersionNotFoundError` / `DraftQuestionNotFoundError` / `DraftNodeNotFoundError(kind)` 404; `MathQuestionLockedError` 409 `math_question_locked`; `DraftRuleError(violations)` 422 `validation_failed`; `InvalidOrderError` 400; `QuestionKeyTakenError`, `SlugTakenError`, `DraftExistsError`, `NoPublishedVersionError`, `OnlyVersionError`, `QuizPublishedError` 409; `QuizNotFoundError` 404; `MediaNotFoundError` 400 or 422.
- Audit actions written (in the same transaction as the change): `test_created`, `test_deleted`, `test_archived`, `test_unarchived`, `draft_revised`, `draft_deleted`, `draft_updated`, `draft_reordered`, `section_added|updated|removed`, `group_added|updated|removed`, `question_added`, `draft_question_updated` (the existing action name, kept), `question_removed`, `test_published`, `test_imported`, `media_uploaded`, `media_upload_ticket_created`, `media_upload_ticket_completed`.
- Still to convert to the actor form by the API tasks (Task 19): the math import audit and `attempt_detail_viewed`.

## Self-review

- Spec coverage here: draft editing of title/level, sections (instructions, playback, tightening rule), groups (stimulus), questions (blocks, type, points, tags, choices, figure), reorder with offset renumbering, locked math questions (409 error class; move and remove allowed), `question_key` generation and stability, duration maintained by the server, revision conflicts (`DraftChangedError`) on every write including the existing patch, the new publication checks (`no_sections`, `empty_section`, `empty_group`, `invalid_formula`, plus `invalid_figure` and `figure_mismatch`), publish by revision, same-transaction audit rows (including the question patch, with a rollback test), media library list, hashed single-use tickets with duplicate resolution and a race test, archived quiz rules for the learner (library, brief, offline bundle, new attempts; in-progress finish).
- Not in this file: HTTP routes, problem mapping, OpenAPI (a6); learner app rendering (a6); MCP tools (b); admin screens (c).
- Placeholders: none. Names match across tasks: `commitChange`, `renumber`, `insertStimulus`, `collectViolations`, `validateDraft`, `completeUploadTicket`, `recordMediaAssetOrExisting`.

