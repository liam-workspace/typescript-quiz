# Phase 2 (a3): Quizzes, Questions and Media, Draft Editing in the Database

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Edit a draft in the database: title and level, sections, groups with their stimulus, questions with whole choice lists and figures, locked math questions, and reorder, each with revision check, renumbering and a same-transaction audit row.

**Architecture:** One module per concern (`draft-content`, `draft-questions`, `draft-order`) sharing `renumber` (dense ordinals through a temporary offset) and `commitChange` (bump the revision, append the audit row). The existing `patchDraftQuestion` is rewritten on the same primitives so the old and new question edits cannot disagree.

**Tech Stack:** PostgreSQL 16 (Testcontainers), `@liam-workspace/node-postgres`, Vitest 4.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 2: Lifecycle, Draft editing, Concurrency, Publication checks, API, Media upload, Surfaces, Geometry figures, Data; Errors and audit; Testing). Earlier plans, executed before this one: `2026-12-02-phase-1-security-and-admin-mcp.md` (token policy, guards, `AuditActor`/`insertAdminAudit`, `GET /api/admin/me`, MCP read tools and `defineTool`), `2026-12-02-phase-1b-admin-app-split.md` (`packages/admin` shell and API client) and `2026-12-02-phase-1b-part-2-admin-ui-kit-and-screens.md` (UI kit, quizzes/results/learners screens; read its "Interfaces" section first).

**This plan is split by layer into ordered files** (task numbers are continuous, execute in this order):
  - `2026-12-02-phase-2-quizzes-questions-media-a.md`: Tasks 1-3, the shared figure renderer, interchange schema and draft contract in `@pp/common`
  - `2026-12-02-phase-2-quizzes-questions-media-a2.md`: Tasks 4-8, migration 1018 and the database core: lock and revision, version read, create, archive, delete, revise
  - `2026-12-02-phase-2-quizzes-questions-media-a3.md`: Tasks 9-11, draft editing in the database: settings, sections, groups, questions, reorder (this file)
  - `2026-12-02-phase-2-quizzes-questions-media-a4.md`: Tasks 12-15, validation and publish by revision, admin reads, media upload tickets, archived-quiz rules
  - `2026-12-02-phase-2-quizzes-questions-media-a5.md`: Tasks 16-18, the HTTP API: lifecycle, draft content, media library and upload tickets
  - `2026-12-02-phase-2-quizzes-questions-media-a6.md`: Tasks 19-21, audit completeness, OpenAPI and the learner app (geometry and figures)
  - `2026-12-02-phase-2-quizzes-questions-media-b.md`: Tasks 22-26, the MCP write tools
  - `2026-12-02-phase-2-quizzes-questions-media-c.md`: Tasks 27-30, the admin app foundations: API clients, form model, previews, figure editor
  - `2026-12-02-phase-2-quizzes-questions-media-c2.md`: Tasks 31-33, the admin app: editor shell, create/import/export, quiz page and publish
  - `2026-12-02-phase-2-quizzes-questions-media-c3.md`: Tasks 34-36, the admin app: section, group and question forms, questions list
  - `2026-12-02-phase-2-quizzes-questions-media-c4.md`: Tasks 37-39, the admin app: media, the browser upload page, nav and the final gate

**Earlier file:** `2026-12-02-phase-2-quizzes-questions-media-a2.md` (must be executed first; its "Interfaces for later plans" lists what this file consumes). **This file is continued by `2026-12-02-phase-2-quizzes-questions-media-a4.md`.**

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

1. Removing a section, group or question must leave ordinals dense (1..n, no gaps): `exportTestDocument` indexes arrays by `ordinal - 1`, so a gap silently produces `undefined` entries. Task 9 (`removes a section ... export still works`), Tasks 10 and 11.
2. A question edit that is individually valid but breaks the figure (changing the prompt to "perimeter" while the marked answer is the area, or toggling the correct choice) is refused with `figure_mismatch` and writes nothing. Task 10.
3. A reorder that names an id twice, leaves a question out, or moves a group to another section must be refused as `InvalidOrderError` without a partial renumber. Task 11.
4. A choice list that grows (more new choices than old positions) must not trip the unique `(question_id, ordinal)` constraint half way through. Task 10 (`replaces the whole choice list`).
5. A failing audit insert rolls the whole edit back: a change that cannot be audited does not happen. Task 10 (`a failing audit rolls the edit back`).

## File structure

- `packages/db/src/repositories`: create `draft-content.repository.ts`, `draft-questions.repository.ts`, `draft-order.repository.ts`; modify `admin-draft.repository.ts` (rewrite `patchDraftQuestion`); `packages/db/src/admin.ts`.
- `packages/db/test`: create `draft-content.test.ts`; modify `admin-draft.test.ts` (adapt to revision and whole-list choices).

---

### Task 9: Edit settings, sections and groups of a draft

**Files:**
- Create: `packages/db/src/repositories/draft-content.repository.ts`
- Modify: `packages/db/src/admin.ts`
- Test: `packages/db/test/draft-content.test.ts`

**Interfaces:**
- Consumes: `lockDraft`, `bumpDraft`, errors (Task 5 in file a2), `insertAdminAudit`, `playbackProblems`, `AddSectionInput`, `UpdateSectionInput`, `StimulusInput`, `DraftMutation`, `QuizLevel` from `@pp/common`.
- Produces (each `(pool: pg.Pool, input) => Promise<...>`, `actor: AuditActor` required, every one revision-checked, audited in its own transaction):
  - `patchDraftSettings({ versionId, revision, title?, level?, actor }): Promise<DraftMutation>` audit `draft_updated`
  - `addSection({ versionId, revision, section: AddSectionInput, actor }): Promise<{ id: string; revision: number }>` audit `section_added`
  - `updateSection({ versionId, sectionId, revision, changes: UpdateSectionInput, actor }): Promise<DraftMutation>` audit `section_updated`; `DraftRuleError` with rule `playback_loosened` when new playback would loosen an existing stimulus
  - `removeSection({ versionId, sectionId, revision, actor })`, `removeGroup({ versionId, groupId, revision, actor })`: `Promise<DraftMutation>`; remove everything beneath, renumber
  - `addGroup({ versionId, revision, sectionId, stimulus?, actor }): Promise<{ id; revision }>`; `updateGroup({ versionId, groupId, revision, stimulus: StimulusInput | null, actor }): Promise<DraftMutation>` (`null` removes the stimulus; its row is deleted when no other group uses it); `MediaNotFoundError` when `mediaFilename` names no asset
  - helpers exported for the next tasks: `renumber(tx, versionId)`, `commitChange(tx, versionId, actor | undefined, entry)`, `insertStimulus(tx, versionId, stimulus)`.
  - Not found (wrong version, wrong kind): `DraftNodeNotFoundError(kind, id)`.

- [ ] **Step 1: Write the failing test** `packages/db/test/draft-content.test.ts`

```ts
import type pg from "pg"
import { describe, expect, it } from "vitest"
import { testDocumentSchema } from "@pp/common"
import {
  DraftChangedError,
  DraftNodeNotFoundError,
  DraftRuleError,
  MediaNotFoundError,
  PublishedVersionMutationError,
  addGroup,
  addSection,
  exportTestDocument,
  importTestDocument,
  patchDraftSettings,
  removeGroup,
  removeSection,
  updateGroup,
  updateSection,
} from "../src/admin.js"
import { loadVersionDetail } from "../src/repositories/version-detail.repository.js"
import { withDatabase } from "./helpers/database.js"
import { ACTOR, audits, idsOf, importDraft, publish, revisionOf, simpleDoc } from "./helpers/authoring.js"

const geo = { title: "Geometry", type: "geometry" as const, durationSeconds: 120, navigation: "free" as const, allowAnswerChange: true }

function twoSections() {
  const section = (title: string, keys: string[]) => ({
    title, type: "reading", durationSeconds: 60, navigation: "free", allowAnswerChange: true, playback: null,
    groups: [{ questions: keys.map((k) => ({ questionKey: k, prompt: `${k}?`, type: "single_choice", points: 1, choices: [{ label: "y", isCorrect: true }, { label: "n", isCorrect: false }] })) }],
  })

  return testDocumentSchema.parse({
    title: "Two", slug: "two-sections", durationSeconds: 120,
    sections: [section("One", ["a", "b"]), section("Two", ["c", "d"])],
  })
}

describe("settings and sections", () => {
  it("edits title and level, bumps the revision and audits with the actor", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const out = await patchDraftSettings(pool, { versionId, revision: 1, title: "Renamed", level: null, actor: ACTOR })

      expect(out).toEqual({ revision: 2 })
      expect(await loadVersionDetail(pool, versionId)).toMatchObject({ title: "Renamed", level: null, revision: 2 })
      expect(await audits(pool)).toEqual([
        expect.objectContaining({
          action: "draft_updated", resource_type: "test_version", resource_id: versionId, admin_subject: ACTOR.subject,
          metadata: { versionId, revision: 2, fields: ["title", "level"], clientId: ACTOR.clientId },
        }),
      ])
    })
  }, 120_000)

  it("adds a section at the end and re-sums the draft duration", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const added = await addSection(pool, { versionId, revision: 1, section: { ...geo, instructions: ["Use a ruler."] }, actor: ACTOR })
      const detail = await loadVersionDetail(pool, versionId)

      expect(added.revision).toBe(2)
      expect(detail?.durationSeconds).toBe(180)
      expect(detail?.sections.map((s) => [s.ordinal, s.title, s.type])).toEqual([[1, "Reading", "reading"], [2, "Geometry", "geometry"]])
      expect(detail?.sections[1]).toMatchObject({ id: added.id, instructions: ["Use a ruler."], playback: null, groups: [] })
      expect((await audits(pool)).at(-1)).toMatchObject({ action: "section_added", resource_type: "test_section", resource_id: added.id })
    })
  }, 120_000)

  it("updates a section, replaces its instructions and re-sums the duration", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { sectionIds } = await idsOf(pool, versionId)

      await updateSection(pool, {
        versionId, sectionId: sectionIds[0], revision: 1, actor: ACTOR,
        changes: { title: "Reading 2", durationSeconds: 90, instructions: ["One.", "Two."], playback: { maxPlays: 1, allowPause: false, allowSeek: false } },
      })

      const detail = await loadVersionDetail(pool, versionId)
      expect(detail?.durationSeconds).toBe(90)
      expect(detail?.sections[0]).toMatchObject({ title: "Reading 2", instructions: ["One.", "Two."], playback: { maxPlays: 1, allowPause: false, allowSeek: false } })
    })
  }, 120_000)

  it("refuses playback that would loosen an existing stimulus and writes nothing", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { sectionIds } = await idsOf(pool, versionId)

      await addGroup(pool, { versionId, revision: 1, sectionId: sectionIds[0], stimulus: { type: "passage", bodyText: "Text", maxPlays: 3 }, actor: ACTOR })

      const attempt = updateSection(pool, {
        versionId, sectionId: sectionIds[0], revision: 2, actor: ACTOR,
        changes: { playback: { maxPlays: 2, allowPause: true, allowSeek: true } },
      })

      await expect(attempt).rejects.toBeInstanceOf(DraftRuleError)
      await expect(attempt).rejects.toMatchObject({ violations: [{ rule: "playback_loosened", sectionId: sectionIds[0] }] })
      expect(await revisionOf(pool, versionId)).toBe(2)
    })
  }, 120_000)

  it("removes a section with everything in it and keeps ordinals dense so export still works", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importTestDocument(pool, twoSections())
      const { sectionIds } = await idsOf(pool, versionId)

      await removeSection(pool, { versionId, sectionId: sectionIds[0], revision: 1, actor: ACTOR })

      const rows = await pool.query(`SELECT ordinal, question_key FROM question WHERE test_version_id = $1 ORDER BY ordinal`, [versionId])
      expect(rows.rows).toEqual([{ ordinal: 1, question_key: "c" }, { ordinal: 2, question_key: "d" }])
      expect((await pool.query(`SELECT ordinal FROM test_section WHERE test_version_id = $1`, [versionId])).rows).toEqual([{ ordinal: 1 }])

      const exported = await exportTestDocument(pool, versionId)
      expect(exported.sections.map((s) => s.title)).toEqual(["Two"])
      expect(exported.durationSeconds).toBe(60)
    })
  }, 120_000)
})

describe("groups and stimuli", () => {
  it("adds a group with a stimulus that cites media by filename, and refuses an unknown file", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { sectionIds } = await idsOf(pool, versionId)

      await expect(
        addGroup(pool, { versionId, revision: 1, sectionId: sectionIds[0], stimulus: { type: "audio", mediaFilename: "missing.mp3" }, actor: ACTOR }),
      ).rejects.toBeInstanceOf(MediaNotFoundError)
      expect(await revisionOf(pool, versionId)).toBe(1)

      await pool.query(`INSERT INTO media_asset (kind, filename, mime_type, byte_size, checksum) VALUES ('audio', 'abc.mp3', 'audio/mpeg', 5, 'abc')`)
      const added = await addGroup(pool, { versionId, revision: 1, sectionId: sectionIds[0], stimulus: { type: "audio", mediaFilename: "abc.mp3", maxPlays: 1 }, actor: ACTOR })
      const detail = await loadVersionDetail(pool, versionId)

      expect(detail?.sections[0].groups.map((g) => g.id)).toContain(added.id)
      expect(detail?.sections[0].groups[1]).toMatchObject({ ordinal: 2, stimulus: { type: "audio", mediaFilename: "abc.mp3", mediaKind: "audio", maxPlays: 1 }, questions: [] })
    })
  }, 120_000)

  it("replaces and removes a stimulus; an unshared stimulus row goes with it", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { groupIds } = await idsOf(pool, versionId)
      const count = async () => (await pool.query(`SELECT 1 FROM stimulus WHERE test_version_id = $1`, [versionId])).rowCount

      expect(await count()).toBe(1)
      await updateGroup(pool, { versionId, groupId: groupIds[0], revision: 1, stimulus: { type: "passage", title: "New", bodyText: "New text" }, actor: ACTOR })
      expect(await count()).toBe(1)
      expect((await loadVersionDetail(pool, versionId))?.sections[0].groups[0].stimulus).toMatchObject({ title: "New", bodyText: "New text" })

      await updateGroup(pool, { versionId, groupId: groupIds[0], revision: 2, stimulus: null, actor: ACTOR })
      expect(await count()).toBe(0)
      expect((await loadVersionDetail(pool, versionId))?.sections[0].groups[0].stimulus).toBeNull()
    })
  }, 120_000)

  it("removes a group with its questions and renumbers the rest", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool, simpleDoc(undefined, 2))
      const { sectionIds, groupIds } = await idsOf(pool, versionId)
      const second = await addGroup(pool, { versionId, revision: 1, sectionId: sectionIds[0], actor: ACTOR })

      await removeGroup(pool, { versionId, groupId: groupIds[0], revision: 2, actor: ACTOR })

      const detail = await loadVersionDetail(pool, versionId)
      expect(detail?.sections[0].groups.map((g) => [g.id, g.ordinal])).toEqual([[second.id, 1]])
      expect((await pool.query(`SELECT 1 FROM question WHERE test_version_id = $1`, [versionId])).rowCount).toBe(0)
    })
  }, 120_000)
})

describe("what every edit refuses", () => {
  it("a stale revision, a published version and another version's node", async () => {
    await withDatabase(async (pool) => {
      const mine = await importDraft(pool)
      const other = await importDraft(pool)
      const theirs = await idsOf(pool, other.versionId)

      const stale = addSection(pool, { versionId: mine.versionId, revision: 7, section: geo, actor: ACTOR })

      await expect(stale).rejects.toBeInstanceOf(DraftChangedError)
      await expect(stale).rejects.toMatchObject({ revision: 1 })
      await expect(
        updateSection(pool, { versionId: mine.versionId, sectionId: theirs.sectionIds[0], revision: 1, changes: { title: "x" }, actor: ACTOR }),
      ).rejects.toBeInstanceOf(DraftNodeNotFoundError)
      await expect(
        removeGroup(pool, { versionId: mine.versionId, groupId: theirs.groupIds[0], revision: 1, actor: ACTOR }),
      ).rejects.toBeInstanceOf(DraftNodeNotFoundError)

      await publish(pool, mine.testId)
      await expect(
        addSection(pool, { versionId: mine.versionId, revision: 1, section: geo, actor: ACTOR }),
      ).rejects.toBeInstanceOf(PublishedVersionMutationError)
      // `publish` passes no actor, so any audit row here would be a refused edit leaking one.
      expect(await audits(pool)).toEqual([])
    })
  }, 120_000)
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/draft-content.test.ts`
Expected: FAIL (`patchDraftSettings` is not exported from `../src/admin.js`).

- [ ] **Step 3: Implement** `packages/db/src/repositories/draft-content.repository.ts`

```ts
import { withTransaction, type PgQueryable } from "@liam-workspace/node-postgres"
import {
  playbackProblems,
  type AddSectionInput,
  type DraftMutation,
  type QuizLevel,
  type StimulusInput,
  type UpdateSectionInput,
} from "@pp/common"
import type pg from "pg"
import { insertAdminAudit, type AuditActor } from "./admin-audit.repository.js"
import { bumpDraft, lockDraft } from "./draft-lock.repository.js"
import { DraftNodeNotFoundError, DraftRuleError, MediaNotFoundError } from "./draft-errors.js"

type SectionPlayback = { maxPlays: number | null; allowPause: boolean; allowSeek: boolean } | null

/**
 * Dense ordinals again, after a removal or an append. Each pass first moves the
 * whole level up by 1 000 000 (ordinals are unique and the constraint is
 * immediate) and then writes 1..n in the final order. Sections, then groups
 * within a section, then questions across the whole version (the question
 * ordinal is "position within the whole test").
 */
export async function renumber(tx: PgQueryable, versionId: string): Promise<void> {
  const steps = [
    `UPDATE test_section SET ordinal = ordinal + 1000000 WHERE test_version_id = $1`,
    `UPDATE test_section s SET ordinal = r.n
       FROM (SELECT id, row_number() OVER (ORDER BY ordinal) AS n
               FROM test_section WHERE test_version_id = $1) r WHERE s.id = r.id`,
    `UPDATE question_group SET ordinal = ordinal + 1000000 WHERE test_version_id = $1`,
    `UPDATE question_group g SET ordinal = r.n
       FROM (SELECT id, row_number() OVER (PARTITION BY test_section_id ORDER BY ordinal) AS n
               FROM question_group WHERE test_version_id = $1) r WHERE g.id = r.id`,
    `UPDATE question SET ordinal = ordinal + 1000000 WHERE test_version_id = $1`,
    `UPDATE question q SET ordinal = r.n
       FROM (SELECT q2.id, row_number() OVER (ORDER BY ts.ordinal, g.ordinal, q2.ordinal) AS n
               FROM question q2
               JOIN question_group g ON g.id = q2.question_group_id
               JOIN test_section ts ON ts.id = g.test_section_id
              WHERE q2.test_version_id = $1) r WHERE q.id = r.id`,
  ]

  for (const sql of steps) {
    // Each pass depends on the one before it.
    // eslint-disable-next-line no-await-in-loop
    await tx.query(sql, [versionId])
  }
}

/** Bump the revision and append the audit row, in the caller's transaction. */
export async function commitChange(
  tx: PgQueryable,
  versionId: string,
  actor: AuditActor | undefined,
  entry: { action: string; resourceType: string; resourceId: string; metadata?: Record<string, unknown> },
): Promise<number> {
  const revision = await bumpDraft(tx, versionId)

  if (actor) {
    await insertAdminAudit(tx, actor, {
      ...entry,
      metadata: { versionId, revision, ...entry.metadata },
    })
  }

  return revision
}

export async function insertStimulus(
  tx: PgQueryable,
  versionId: string,
  st: StimulusInput,
): Promise<string> {
  let mediaAssetId: string | null = null

  if (st.mediaFilename) {
    const asset = await tx.query<{ id: string }>(
      `SELECT id FROM media_asset WHERE filename = $1`,
      [st.mediaFilename],
    )

    if (asset.rows.length === 0) {
      throw new MediaNotFoundError(st.mediaFilename)
    }

    mediaAssetId = asset.rows[0].id
  }

  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO stimulus (test_version_id, type, title, body_text, media_asset_id,
                           image_svg, max_plays, allow_pause, allow_seek)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [versionId, st.type, st.title ?? null, st.bodyText ?? null, mediaAssetId,
     st.imageSvg ?? null, st.maxPlays ?? null, st.allowPause ?? null, st.allowSeek ?? null],
  )

  return rows[0].id
}

async function dropStimulusIfUnused(tx: PgQueryable, stimulusId: string | null): Promise<void> {
  if (stimulusId !== null) {
    await tx.query(
      `DELETE FROM stimulus WHERE id = $1
          AND NOT EXISTS (SELECT 1 FROM question_group g WHERE g.stimulus_id = $1)`,
      [stimulusId],
    )
  }
}

function loosenedBy(
  playback: SectionPlayback,
  stimulus: StimulusInput | { maxPlays: number | null; allowPause: boolean | null; allowSeek: boolean | null },
  sectionId: string,
): DraftRuleError | null {
  const problems = playbackProblems(playback, {
    maxPlays: stimulus.maxPlays ?? undefined,
    allowPause: stimulus.allowPause ?? undefined,
    allowSeek: stimulus.allowSeek ?? undefined,
  })

  return problems.length > 0
    ? new DraftRuleError(problems.map((detail) => ({ rule: "playback_loosened", detail, sectionId })))
    : null
}

interface SectionRow {
  id: string
  default_max_plays: number | null
  default_allow_pause: boolean | null
  default_allow_seek: boolean | null
}

async function loadSection(tx: PgQueryable, versionId: string, sectionId: string): Promise<{ row: SectionRow; playback: SectionPlayback }> {
  const { rows } = await tx.query<SectionRow>(
    `SELECT id, default_max_plays, default_allow_pause, default_allow_seek
       FROM test_section WHERE id = $1 AND test_version_id = $2 FOR UPDATE`,
    [sectionId, versionId],
  )

  if (rows.length === 0) {
    throw new DraftNodeNotFoundError("section", sectionId)
  }

  const [row] = rows

  return {
    row,
    playback:
      row.default_allow_pause === null || row.default_allow_seek === null
        ? null
        : { maxPlays: row.default_max_plays, allowPause: row.default_allow_pause, allowSeek: row.default_allow_seek },
  }
}

export function patchDraftSettings(
  pool: pg.Pool,
  input: { versionId: string; revision: number; title?: string; level?: QuizLevel | null; actor: AuditActor },
): Promise<DraftMutation> {
  return withTransaction(pool, async (tx) => {
    await lockDraft(tx, input.versionId, input.revision)

    const fields: string[] = []

    if (input.title !== undefined) {
      await tx.query(`UPDATE test_version SET title = $2 WHERE id = $1`, [input.versionId, input.title])
      fields.push("title")
    }

    if (input.level !== undefined) {
      await tx.query(`UPDATE test_version SET level = $2 WHERE id = $1`, [input.versionId, input.level])
      fields.push("level")
    }

    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "draft_updated", resourceType: "test_version", resourceId: input.versionId, metadata: { fields },
    })

    return { revision }
  })
}

export function addSection(
  pool: pg.Pool,
  input: { versionId: string; revision: number; section: AddSectionInput; actor: AuditActor },
): Promise<{ id: string; revision: number }> {
  return withTransaction(pool, async (tx) => {
    await lockDraft(tx, input.versionId, input.revision)

    const s = input.section
    const next = await tx.query<{ n: number }>(
      `SELECT COALESCE(max(ordinal), 0) + 1 AS n FROM test_section WHERE test_version_id = $1`,
      [input.versionId],
    )
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO test_section (test_version_id, ordinal, title, type, duration_seconds, navigation,
                                 allow_answer_change, default_max_plays, default_allow_pause, default_allow_seek)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [input.versionId, next.rows[0].n, s.title, s.type, s.durationSeconds, s.navigation, s.allowAnswerChange,
       s.playback?.maxPlays ?? null, s.playback ? s.playback.allowPause : null, s.playback ? s.playback.allowSeek : null],
    )
    const id = rows[0].id

    for (const [index, text] of (s.instructions ?? []).entries()) {
      // eslint-disable-next-line no-await-in-loop
      await tx.query(`INSERT INTO section_instruction (test_section_id, ordinal, text) VALUES ($1,$2,$3)`, [id, index + 1, text])
    }

    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "section_added", resourceType: "test_section", resourceId: id, metadata: { title: s.title, type: s.type },
    })

    return { id, revision }
  })
}

export function updateSection(
  pool: pg.Pool,
  input: { versionId: string; sectionId: string; revision: number; changes: UpdateSectionInput; actor: AuditActor },
): Promise<DraftMutation> {
  return withTransaction(pool, async (tx) => {
    await lockDraft(tx, input.versionId, input.revision)
    await loadSection(tx, input.versionId, input.sectionId)

    const c = input.changes
    const sets: string[] = []
    const values: unknown[] = [input.sectionId]
    const set = (column: string, value: unknown): void => {
      values.push(value)
      sets.push(`${column} = $${values.length}`)
    }

    if (c.title !== undefined) { set("title", c.title) }
    if (c.type !== undefined) { set("type", c.type) }
    if (c.durationSeconds !== undefined) { set("duration_seconds", c.durationSeconds) }
    if (c.navigation !== undefined) { set("navigation", c.navigation) }
    if (c.allowAnswerChange !== undefined) { set("allow_answer_change", c.allowAnswerChange) }

    if (c.playback !== undefined) {
      set("default_max_plays", c.playback?.maxPlays ?? null)
      set("default_allow_pause", c.playback ? c.playback.allowPause : null)
      set("default_allow_seek", c.playback ? c.playback.allowSeek : null)

      const stimuli = await tx.query<{ max_plays: number | null; allow_pause: boolean | null; allow_seek: boolean | null }>(
        `SELECT s.max_plays, s.allow_pause, s.allow_seek
           FROM question_group g JOIN stimulus s ON s.id = g.stimulus_id
          WHERE g.test_section_id = $1`,
        [input.sectionId],
      )

      for (const stimulus of stimuli.rows) {
        const refused = loosenedBy(c.playback, { maxPlays: stimulus.max_plays, allowPause: stimulus.allow_pause, allowSeek: stimulus.allow_seek }, input.sectionId)

        if (refused) {
          throw refused
        }
      }
    }

    if (sets.length > 0) {
      await tx.query(`UPDATE test_section SET ${sets.join(", ")} WHERE id = $1`, values)
    }

    if (c.instructions !== undefined) {
      await tx.query(`DELETE FROM section_instruction WHERE test_section_id = $1`, [input.sectionId])

      for (const [index, text] of c.instructions.entries()) {
        // eslint-disable-next-line no-await-in-loop
        await tx.query(`INSERT INTO section_instruction (test_section_id, ordinal, text) VALUES ($1,$2,$3)`, [input.sectionId, index + 1, text])
      }
    }

    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "section_updated", resourceType: "test_section", resourceId: input.sectionId,
      metadata: { fields: Object.keys(c) },
    })

    return { revision }
  })
}

async function deleteGroups(tx: PgQueryable, groupIds: string[]): Promise<void> {
  if (groupIds.length === 0) {
    return
  }

  const stimuli = await tx.query<{ stimulus_id: string | null }>(
    `SELECT DISTINCT stimulus_id FROM question_group WHERE id = ANY($1::uuid[])`,
    [groupIds],
  )

  await tx.query(`DELETE FROM question WHERE question_group_id = ANY($1::uuid[])`, [groupIds])
  await tx.query(`DELETE FROM question_group WHERE id = ANY($1::uuid[])`, [groupIds])

  for (const row of stimuli.rows) {
    // eslint-disable-next-line no-await-in-loop
    await dropStimulusIfUnused(tx, row.stimulus_id)
  }
}

export function removeSection(
  pool: pg.Pool,
  input: { versionId: string; sectionId: string; revision: number; actor: AuditActor },
): Promise<DraftMutation> {
  return withTransaction(pool, async (tx) => {
    await lockDraft(tx, input.versionId, input.revision)
    await loadSection(tx, input.versionId, input.sectionId)

    const groups = await tx.query<{ id: string }>(`SELECT id FROM question_group WHERE test_section_id = $1`, [input.sectionId])

    await deleteGroups(tx, groups.rows.map((g) => g.id))
    await tx.query(`DELETE FROM test_section WHERE id = $1`, [input.sectionId])
    await renumber(tx, input.versionId)

    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "section_removed", resourceType: "test_section", resourceId: input.sectionId,
    })

    return { revision }
  })
}

export function addGroup(
  pool: pg.Pool,
  input: { versionId: string; revision: number; sectionId: string; stimulus?: StimulusInput; actor: AuditActor },
): Promise<{ id: string; revision: number }> {
  return withTransaction(pool, async (tx) => {
    await lockDraft(tx, input.versionId, input.revision)

    const { playback } = await loadSection(tx, input.versionId, input.sectionId)
    const refused = input.stimulus ? loosenedBy(playback, input.stimulus, input.sectionId) : null

    if (refused) {
      throw refused
    }

    const stimulusId = input.stimulus ? await insertStimulus(tx, input.versionId, input.stimulus) : null
    const next = await tx.query<{ n: number }>(
      `SELECT COALESCE(max(ordinal), 0) + 1 AS n FROM question_group WHERE test_section_id = $1`,
      [input.sectionId],
    )
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO question_group (test_version_id, test_section_id, stimulus_id, ordinal)
       VALUES ($1,$2,$3,$4) RETURNING id`,
      [input.versionId, input.sectionId, stimulusId, next.rows[0].n],
    )
    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "group_added", resourceType: "question_group", resourceId: rows[0].id, metadata: { sectionId: input.sectionId },
    })

    return { id: rows[0].id, revision }
  })
}

interface GroupRow {
  test_section_id: string
  stimulus_id: string | null
}

async function loadGroup(tx: PgQueryable, versionId: string, groupId: string): Promise<GroupRow> {
  const { rows } = await tx.query<GroupRow>(
    `SELECT test_section_id, stimulus_id FROM question_group WHERE id = $1 AND test_version_id = $2 FOR UPDATE`,
    [groupId, versionId],
  )

  if (rows.length === 0) {
    throw new DraftNodeNotFoundError("group", groupId)
  }

  return rows[0]
}

export function updateGroup(
  pool: pg.Pool,
  input: { versionId: string; groupId: string; revision: number; stimulus: StimulusInput | null; actor: AuditActor },
): Promise<DraftMutation> {
  return withTransaction(pool, async (tx) => {
    await lockDraft(tx, input.versionId, input.revision)

    const group = await loadGroup(tx, input.versionId, input.groupId)
    const { playback } = await loadSection(tx, input.versionId, group.test_section_id)
    const refused = input.stimulus ? loosenedBy(playback, input.stimulus, group.test_section_id) : null

    if (refused) {
      throw refused
    }

    const stimulusId = input.stimulus ? await insertStimulus(tx, input.versionId, input.stimulus) : null

    await tx.query(`UPDATE question_group SET stimulus_id = $2 WHERE id = $1`, [input.groupId, stimulusId])
    await dropStimulusIfUnused(tx, group.stimulus_id)

    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "group_updated", resourceType: "question_group", resourceId: input.groupId,
      metadata: { stimulus: input.stimulus ? input.stimulus.type : null },
    })

    return { revision }
  })
}

export function removeGroup(
  pool: pg.Pool,
  input: { versionId: string; groupId: string; revision: number; actor: AuditActor },
): Promise<DraftMutation> {
  return withTransaction(pool, async (tx) => {
    await lockDraft(tx, input.versionId, input.revision)
    await loadGroup(tx, input.versionId, input.groupId)
    await deleteGroups(tx, [input.groupId])
    await renumber(tx, input.versionId)

    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "group_removed", resourceType: "question_group", resourceId: input.groupId,
    })

    return { revision }
  })
}
```

`packages/db/src/admin.ts`: import and export `patchDraftSettings`, `addSection`, `updateSection`, `removeSection`, `addGroup`, `updateGroup`, `removeGroup` from `./repositories/draft-content.repository.js`.

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/db && npx vitest run test/draft-content.test.ts`
Expected: PASS. A unique violation on `question_unique_ordinal` while removing means `renumber` ran its questions pass before the sections/groups passes finished: the order of the `steps` array matters.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src packages/db/test/draft-content.test.ts
git commit -m "feat(db): edit draft settings, sections and groups with revision, renumbering and audit"
```

---

### Task 10: Add, update and remove questions; locked math questions; figure rules

**Files:**
- Create: `packages/db/src/repositories/draft-questions.repository.ts`
- Modify: `packages/db/src/repositories/admin-draft.repository.ts` (rewrite `patchDraftQuestion`), `packages/db/src/admin.ts`, `packages/db/test/admin-draft.test.ts`
- Test: `packages/db/test/draft-content.test.ts` (append), `packages/db/test/admin-draft.test.ts` (adapt)

**Interfaces:**
- Consumes: Task 9 helpers (`renumber`, `commitChange`), `figureProblem`, `blocksText`, `AddQuestionInput`, `DraftQuestionPatch`, errors.
- Produces:
  - `addQuestion(pool, { versionId, revision, groupId, question: AddQuestionInput, actor }): Promise<{ id: string; questionKey: string; revision: number }>`; generates `questionKey` (`q-` + 12 hex) when omitted; `QuestionKeyTakenError` on a duplicate key; `DraftRuleError` with `invalid_figure` / `figure_mismatch` (nothing written); audit `question_added`.
  - `removeQuestion(pool, { versionId, questionId, revision, actor }): Promise<DraftMutation>` (a locked math question may be removed); audit `question_removed`.
  - `patchDraftQuestion(pool, { versionId, questionId, patch: DraftQuestionPatch, actor?: AuditActor }): Promise<AdminQuestion & { revision: number }>`: the existing function, now revision-checked (`patch.revision`), whole-choice-list replacing (`choices[].id` optional; an id must belong to this question, else `InvalidDraftChoicesError`; ids left out are deleted), able to change `promptBlocks`, `type`, `points`, `tags` and `figure` (`null` removes), refusing a locked math question with `MathQuestionLockedError`, refusing a figure that breaks (`DraftRuleError`), and writing its audit row (`draft_question_updated`, metadata `{ versionId, revision }` plus `clientId`) in the SAME transaction when `actor` is given.

- [ ] **Step 1: Write the failing tests.** Append to `packages/db/test/draft-content.test.ts` (extend imports with `MathQuestionLockedError`, `QuestionKeyTakenError`, `InvalidDraftChoicesError`, `addQuestion`, `patchDraftQuestion`, `removeQuestion`):

```ts
const rectQuestion = (label: string, extra: Record<string, unknown> = {}) => ({
  prompt: "What is the area of this rectangle?",
  type: "single_choice" as const,
  points: 1,
  choices: [{ label, isCorrect: true }, { label: "13 cm²", isCorrect: false }],
  figure: { kind: "rect", w: 8, h: 5 },
  ...extra,
})

describe("adding and removing questions", () => {
  it("appends to the group with a generated key, keeping ordinals global and dense", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importTestDocument(pool, twoSections())
      const { groupIds } = await idsOf(pool, versionId)
      const added = await addQuestion(pool, { versionId, revision: 1, groupId: groupIds[0], question: { prompt: "New?", type: "single_choice", points: 2, tags: ["t"], choices: [{ label: "y", isCorrect: true }, { label: "n", isCorrect: false }] }, actor: ACTOR })

      expect(added.questionKey).toMatch(/^q-[0-9a-f]{12}$/)
      expect(added.revision).toBe(2)

      const rows = await pool.query(`SELECT question_key, ordinal FROM question WHERE test_version_id = $1 ORDER BY ordinal`, [versionId])
      expect(rows.rows.map((r) => r.question_key)).toEqual(["a", "b", added.questionKey, "c", "d"])
      expect(rows.rows.map((r) => r.ordinal)).toEqual([1, 2, 3, 4, 5])
      expect((await audits(pool)).at(-1)).toMatchObject({ action: "question_added", resource_type: "question", resource_id: added.id })
    })
  }, 120_000)

  it("refuses a duplicate key and writes nothing", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { groupIds } = await idsOf(pool, versionId)

      await expect(
        addQuestion(pool, { versionId, revision: 1, groupId: groupIds[0], question: { questionKey: "q1", prompt: "Dup?", type: "single_choice", points: 1, choices: [{ label: "y", isCorrect: true }, { label: "n", isCorrect: false }] }, actor: ACTOR }),
      ).rejects.toBeInstanceOf(QuestionKeyTakenError)
      expect(await revisionOf(pool, versionId)).toBe(1)
    })
  }, 120_000)

  it("removes a question (a locked math question too) and renumbers", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool, simpleDoc(undefined, 3))
      const { questionIds } = await idsOf(pool, versionId)

      await pool.query(`INSERT INTO question_math (question_id, canonical_spec, answer_spec, solution_blocks, verification_version, content_hash) VALUES ($1,'{}','{}','[]','v1','h')`, [questionIds[0]])
      await removeQuestion(pool, { versionId, questionId: questionIds[0], revision: 1, actor: ACTOR })

      const rows = await pool.query(`SELECT question_key, ordinal FROM question WHERE test_version_id = $1 ORDER BY ordinal`, [versionId])
      expect(rows.rows).toEqual([{ question_key: "q2", ordinal: 1 }, { question_key: "q3", ordinal: 2 }])
      expect((await pool.query(`SELECT 1 FROM question_math`)).rowCount).toBe(0)
    })
  }, 120_000)
})

describe("figures on questions", () => {
  it("adds a figure question that agrees with its answer", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { groupIds } = await idsOf(pool, versionId)
      const added = await addQuestion(pool, { versionId, revision: 1, groupId: groupIds[0], question: rectQuestion("40 cm²"), actor: ACTOR })
      const q = (await loadVersionDetail(pool, versionId))?.sections[0].groups[0].questions.find((x) => x.id === added.id)

      expect(q?.figure).toEqual({ kind: "rect", w: 8, h: 5 })
    })
  }, 120_000)

  it.each([
    ["figure_mismatch", rectQuestion("13 cm²")],
    ["invalid_figure", rectQuestion("40 cm²", { figure: { kind: "rect", w: 0, h: 5 } })],
    ["invalid_figure", rectQuestion("40 cm²", { figure: "rect" })],
  ])("refuses %s on add, writing nothing", async (rule, question) => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { groupIds } = await idsOf(pool, versionId)
      const attempt = addQuestion(pool, { versionId, revision: 1, groupId: groupIds[0], question, actor: ACTOR })

      await expect(attempt).rejects.toBeInstanceOf(DraftRuleError)
      await expect(attempt).rejects.toMatchObject({ violations: [{ rule }] })
      expect((await pool.query(`SELECT 1 FROM question WHERE test_version_id = $1`, [versionId])).rowCount).toBe(2)
      expect(await revisionOf(pool, versionId)).toBe(1)
    })
  }, 120_000)

  it("an edit that breaks the figure is refused: prompt change or flipping the correct choice", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { groupIds } = await idsOf(pool, versionId)
      const { id } = await addQuestion(pool, { versionId, revision: 1, groupId: groupIds[0], question: rectQuestion("40 cm²"), actor: ACTOR })

      await expect(patchDraftQuestion(pool, { versionId, questionId: id, patch: { revision: 2, prompt: "What is the perimeter of this rectangle?" }, actor: ACTOR })).rejects.toBeInstanceOf(DraftRuleError)

      const choices = (await loadVersionDetail(pool, versionId))!.sections[0].groups[0].questions.find((x) => x.id === id)!.choices
      await expect(
        patchDraftQuestion(pool, { versionId, questionId: id, patch: { revision: 2, choices: choices.map((c) => ({ id: c.id, label: c.label, isCorrect: !c.isCorrect })) }, actor: ACTOR }),
      ).rejects.toMatchObject({ violations: [{ rule: "figure_mismatch" }] })
      expect(await revisionOf(pool, versionId)).toBe(2)

      await patchDraftQuestion(pool, { versionId, questionId: id, patch: { revision: 2, figure: null }, actor: ACTOR })
      expect((await loadVersionDetail(pool, versionId))!.sections[0].groups[0].questions.find((x) => x.id === id)?.figure).toBeNull()
    })
  }, 120_000)
})

describe("updating a question", () => {
  async function one(pool: pg.Pool) {
    const { versionId } = await importDraft(pool)
    const { questionIds } = await idsOf(pool, versionId)
    const detail = await loadVersionDetail(pool, versionId)

    return { versionId, questionId: questionIds[0], choices: detail!.sections[0].groups[0].questions[0].choices }
  }

  it("replaces the whole choice list: ids kept, new ones added, left-out ones deleted, order as sent", async () => {
    await withDatabase(async (pool) => {
      const f = await one(pool)
      const out = await patchDraftQuestion(pool, {
        versionId: f.versionId, questionId: f.questionId, actor: ACTOR,
        patch: { revision: 1, choices: [{ label: "Maybe", isCorrect: false }, { id: f.choices[1].id, label: "No!", isCorrect: false }, { label: "Sure", isCorrect: true }] },
      })

      expect(out.revision).toBe(2)
      expect(out.choices.map((c) => [c.label, c.isCorrect])).toEqual([["Maybe", false], ["No!", false], ["Sure", true]])
      expect(out.choices[1].id).toBe(f.choices[1].id)
      expect(out.choices.map((c) => c.id)).not.toContain(f.choices[0].id)
      expect((await audits(pool)).at(-1)).toMatchObject({ action: "draft_question_updated", metadata: { versionId: f.versionId, revision: 2, clientId: ACTOR.clientId } })
    })
  }, 120_000)

  it("refuses a choice id from another question without changing anything", async () => {
    await withDatabase(async (pool) => {
      const f = await one(pool)
      const foreign = await pool.query<{ id: string }>(`SELECT c.id FROM choice c JOIN question q ON q.id = c.question_id WHERE q.id <> $1 LIMIT 1`, [f.questionId])

      await expect(
        patchDraftQuestion(pool, { versionId: f.versionId, questionId: f.questionId, actor: ACTOR, patch: { revision: 1, prompt: "Nope?", choices: [{ id: foreign.rows[0].id, label: "x", isCorrect: true }, { label: "y", isCorrect: false }] } }),
      ).rejects.toBeInstanceOf(InvalidDraftChoicesError)
      expect(await revisionOf(pool, f.versionId)).toBe(1)
    })
  }, 120_000)

  it("changes type, points, tags and prompt blocks; empty blocks clear them", async () => {
    await withDatabase(async (pool) => {
      const f = await one(pool)

      await patchDraftQuestion(pool, {
        versionId: f.versionId, questionId: f.questionId, actor: ACTOR,
        patch: { revision: 1, type: "multi_choice", points: 3, tags: ["x", "y"], promptBlocks: [{ kind: "text", value: "Add " }, { kind: "math", tex: "1+1", display: false }] },
      })

      const q = (await loadVersionDetail(pool, f.versionId))!.sections[0].groups[0].questions[0]
      expect(q).toMatchObject({ type: "multi_choice", points: 3, tags: ["x", "y"], prompt: "Add 1+1" })
      expect(q.promptBlocks).toHaveLength(2)

      await patchDraftQuestion(pool, { versionId: f.versionId, questionId: f.questionId, actor: ACTOR, patch: { revision: 2, prompt: "Plain?", promptBlocks: [] } })
      expect((await loadVersionDetail(pool, f.versionId))!.sections[0].groups[0].questions[0]).toMatchObject({ prompt: "Plain?", promptBlocks: null })
    })
  }, 120_000)

  it("a question with a verified solution cannot be edited (it can still be moved and removed, see the tests above and in Task 11)", async () => {
    await withDatabase(async (pool) => {
      const f = await one(pool)

      await pool.query(`INSERT INTO question_math (question_id, canonical_spec, answer_spec, solution_blocks, verification_version, content_hash) VALUES ($1,'{}','{}','[]','v1','h')`, [f.questionId])
      await expect(
        patchDraftQuestion(pool, { versionId: f.versionId, questionId: f.questionId, actor: ACTOR, patch: { revision: 1, prompt: "Changed?" } }),
      ).rejects.toBeInstanceOf(MathQuestionLockedError)
      expect(await revisionOf(pool, f.versionId)).toBe(1)
    })
  }, 120_000)

  it("a stale revision loses with the current one; a failing audit rolls the edit back", async () => {
    await withDatabase(async (pool) => {
      const f = await one(pool)

      await expect(
        patchDraftQuestion(pool, { versionId: f.versionId, questionId: f.questionId, actor: ACTOR, patch: { revision: 9, prompt: "Late?" } }),
      ).rejects.toMatchObject({ revision: 1 })

      await pool.query(`ALTER TABLE admin_audit_log ADD CONSTRAINT refuse_edit CHECK (action <> 'draft_question_updated') NOT VALID`)
      await expect(
        patchDraftQuestion(pool, { versionId: f.versionId, questionId: f.questionId, actor: ACTOR, patch: { revision: 1, prompt: "Rolled back?" } }),
      ).rejects.toThrow(/refuse_edit/)
      expect((await pool.query(`SELECT prompt FROM question WHERE id = $1`, [f.questionId])).rows[0].prompt).toBe("Question 1?")
      expect(await revisionOf(pool, f.versionId)).toBe(1)
    })
  }, 120_000)
})
```

Adapt `packages/db/test/admin-draft.test.ts` to the new contract (it runs under the same command):
1. add near the top `import { reviseRevision }`-style helper:
   ```ts
   async function patch(pool: pg.Pool, input: Parameters<typeof patchDraftQuestion>[1]) {
     const { rows } = await pool.query<{ revision: number }>(`SELECT revision FROM test_version WHERE id = $1`, [input.versionId])

     return patchDraftQuestion(pool, { ...input, patch: { revision: rows[0].revision, ...input.patch } as never })
   }
   ```
   and replace every `patchDraftQuestion(` call inside the `it(...)` bodies with `patch(` (keep the import). The test "holds the publication lock throughout" passes a fake pool: give it the revision explicitly (`patch: { revision: 1, prompt: ..., choices: ... }`) and keep calling `patchDraftQuestion` there.
2. in "rejects foreign, duplicate, and omitted choice IDs atomically" remove `f.choices,` (the omitted case) from the `for` list: omission is now a deletion. Add one case: omitting `third` deletes it (`choices: f.choices` leaves 2 of 3; the extra choice row is gone afterwards).
3. every response now includes `revision`; where a test does `toEqual` on the returned object, use `toMatchObject`.

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/draft-content.test.ts test/admin-draft.test.ts`
Expected: FAIL (`addQuestion` not exported; the adapted legacy tests fail on `revision`).

- [ ] **Step 3: Implement.**

`packages/db/src/repositories/draft-questions.repository.ts`:

```ts
import { randomBytes } from "node:crypto"
import { withTransaction, type PgQueryable } from "@liam-workspace/node-postgres"
import { figureProblem, type AddQuestionInput, type DraftMutation } from "@pp/common"
import type pg from "pg"
import { type AuditActor } from "./admin-audit.repository.js"
import { commitChange, renumber } from "./draft-content.repository.js"
import {
  DraftNodeNotFoundError,
  DraftQuestionNotFoundError,
  DraftRuleError,
  QuestionKeyTakenError,
} from "./draft-errors.js"
import { lockDraft } from "./draft-lock.repository.js"

export function newQuestionKey(): string {
  return `q-${randomBytes(6).toString("hex")}`
}

export function assertFigureAgrees(
  question: { id?: string; prompt: string; choices: ReadonlyArray<{ label: string; isCorrect: boolean }>; figure: unknown },
  sectionId?: string,
): void {
  const problem = figureProblem(question)

  if (problem) {
    throw new DraftRuleError([
      { rule: problem.rule, detail: problem.detail, ...(question.id ? { questionId: question.id } : {}), ...(sectionId ? { sectionId } : {}) },
    ])
  }
}

const isUnique = (error: unknown, constraint: string): boolean =>
  typeof error === "object" && error !== null &&
  (error as { code?: unknown }).code === "23505" &&
  (error as { constraint?: unknown }).constraint === constraint

export async function addQuestion(
  pool: pg.Pool,
  input: { versionId: string; revision: number; groupId: string; question: AddQuestionInput; actor: AuditActor },
): Promise<{ id: string; questionKey: string; revision: number }> {
  try {
    return await withTransaction(pool, async (tx) => {
      await lockDraft(tx, input.versionId, input.revision)

      const group = await tx.query<{ test_section_id: string }>(
        `SELECT test_section_id FROM question_group WHERE id = $1 AND test_version_id = $2 FOR UPDATE`,
        [input.groupId, input.versionId],
      )

      if (group.rows.length === 0) {
        throw new DraftNodeNotFoundError("group", input.groupId)
      }

      const q = input.question

      assertFigureAgrees({ prompt: q.prompt, choices: q.choices, figure: q.figure }, group.rows[0].test_section_id)

      const questionKey = q.questionKey ?? newQuestionKey()
      const next = await tx.query<{ n: number }>(
        `SELECT COALESCE(max(ordinal), 0) + 1 AS n FROM question WHERE test_version_id = $1`,
        [input.versionId],
      )
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO question (test_version_id, question_group_id, question_key, ordinal, prompt,
                               type, points, prompt_blocks, figure)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb) RETURNING id`,
        [input.versionId, input.groupId, questionKey, next.rows[0].n, q.prompt, q.type, q.points,
         q.promptBlocks ? JSON.stringify(q.promptBlocks) : null,
         q.figure === undefined || q.figure === null ? null : JSON.stringify(q.figure)],
      )
      const id = rows[0].id

      for (const [index, c] of q.choices.entries()) {
        // eslint-disable-next-line no-await-in-loop
        await tx.query(
          `INSERT INTO choice (question_id, ordinal, label, is_correct, image_svg, label_blocks)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
          [id, index + 1, c.label, c.isCorrect, c.imageSvg ?? null, c.labelBlocks?.length ? JSON.stringify(c.labelBlocks) : null],
        )
      }

      for (const [index, tag] of (q.tags ?? []).entries()) {
        // eslint-disable-next-line no-await-in-loop
        await tx.query(`INSERT INTO question_tag (question_id, ordinal, tag) VALUES ($1,$2,$3)`, [id, index + 1, tag])
      }

      await renumber(tx, input.versionId)

      const revision = await commitChange(tx, input.versionId, input.actor, {
        action: "question_added", resourceType: "question", resourceId: id,
        metadata: { groupId: input.groupId, questionKey },
      })

      return { id, questionKey, revision }
    })
  } catch (error) {
    if (isUnique(error, "question_unique_key")) {
      throw new QuestionKeyTakenError(input.question.questionKey ?? "")
    }

    throw error
  }
}

export function removeQuestion(
  pool: pg.Pool,
  input: { versionId: string; questionId: string; revision: number; actor: AuditActor },
): Promise<DraftMutation> {
  return withTransaction(pool, async (tx: PgQueryable) => {
    await lockDraft(tx, input.versionId, input.revision)

    const found = await tx.query<{ question_key: string }>(
      `SELECT question_key FROM question WHERE id = $1 AND test_version_id = $2 FOR UPDATE`,
      [input.questionId, input.versionId],
    )

    if (found.rows.length === 0) {
      throw new DraftQuestionNotFoundError(input.questionId)
    }

    await tx.query(`DELETE FROM question WHERE id = $1`, [input.questionId])
    await renumber(tx, input.versionId)

    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "question_removed", resourceType: "question", resourceId: input.questionId,
      metadata: { questionKey: found.rows[0].question_key },
    })

    return { revision }
  })
}
```

`removeQuestion` throws `DraftQuestionNotFoundError` (the existing 404 class); `addQuestion` throws `DraftNodeNotFoundError("group")`.

Rewrite `patchDraftQuestion` in `packages/db/src/repositories/admin-draft.repository.ts`. Keep `synchronizeTextBlocks`, `StoredBlock`, `InvalidDraftChoicesError`, `AmbiguousDraftTextError` and the two re-exports as they are; replace the `ChoiceRow` interface, the `patchDraftQuestion` function and the imports with:

```ts
import { withTransaction } from "@liam-workspace/node-postgres"
import {
  blocksText,
  draftQuestionPatchSchema,
  type AdminQuestion,
  type DraftQuestionPatch,
} from "@pp/common"
import type pg from "pg"
import { type AuditActor } from "./admin-audit.repository.js"
import { commitChange } from "./draft-content.repository.js"
import { assertFigureAgrees } from "./draft-questions.repository.js"
import {
  DraftQuestionNotFoundError,
  DraftVersionNotFoundError,
  MathQuestionLockedError,
  PublishedVersionMutationError,
} from "./draft-errors.js"
import { lockDraft } from "./draft-lock.repository.js"

export { DraftQuestionNotFoundError, PublishedVersionMutationError }

interface ChoiceRow {
  id: string
  label: string
  label_blocks: StoredBlock[] | null
  ordinal: number
  is_correct: boolean
  image_svg: string | null
}

export function patchDraftQuestion(
  pool: pg.Pool,
  input: { versionId: string; questionId: string; patch: DraftQuestionPatch; actor?: AuditActor },
): Promise<AdminQuestion & { revision: number }> {
  const patch = draftQuestionPatchSchema.parse(input.patch)

  return withTransaction(pool, async (tx) => {
    // Publication takes this same lock before validating. Whichever operation
    // acquires it first completes before the other checks the version's state.
    try {
      await lockDraft(tx, input.versionId, patch.revision)
    } catch (error) {
      throw error instanceof DraftVersionNotFoundError
        ? new DraftQuestionNotFoundError(input.versionId)
        : error
    }

    const { rows: questions } = await tx.query<{
      prompt: string
      prompt_blocks: StoredBlock[] | null
      figure: unknown
      section_id: string
    }>(
      `SELECT q.prompt, q.prompt_blocks, q.figure, g.test_section_id AS section_id
         FROM question q JOIN question_group g ON g.id = q.question_group_id
        WHERE q.id = $1 AND q.test_version_id = $2 FOR UPDATE OF q`,
      [input.questionId, input.versionId],
    )

    if (questions.length === 0) {
      throw new DraftQuestionNotFoundError(input.questionId)
    }

    const locked = await tx.query(`SELECT 1 FROM question_math WHERE question_id = $1`, [input.questionId])

    if (locked.rows.length > 0) {
      throw new MathQuestionLockedError(input.questionId)
    }

    const [current] = questions
    const { rows: choices } = await tx.query<ChoiceRow>(
      `SELECT id, label, label_blocks, ordinal, is_correct, image_svg FROM choice
        WHERE question_id = $1 ORDER BY ordinal FOR UPDATE`,
      [input.questionId],
    )
    const byId = new Map(choices.map((choice) => [choice.id, choice]))
    const keep = new Set<string>()

    for (const choice of patch.choices ?? []) {
      const id = choice.id?.toLowerCase()

      if (id !== undefined && (!byId.has(id) || keep.has(id))) {
        throw new InvalidDraftChoicesError(input.questionId)
      }

      if (id !== undefined) {
        keep.add(id)
      }
    }

    // What the question will be, checked BEFORE any row is written.
    let prompt = current.prompt
    let setBlocks: string | null | undefined = undefined

    if (patch.promptBlocks !== undefined) {
      const blocks = patch.promptBlocks && patch.promptBlocks.length > 0 ? patch.promptBlocks : null

      prompt = patch.prompt ?? (blocks ? blocksText(blocks) : current.prompt)
      setBlocks = blocks === null ? null : JSON.stringify(blocks)
    } else if (patch.prompt !== undefined && patch.prompt !== current.prompt) {
      prompt = patch.prompt
      setBlocks = synchronizeTextBlocks(current.prompt_blocks, current.prompt, prompt) ?? undefined
    }

    const figure = patch.figure === undefined ? current.figure : patch.figure
    const nextChoices = patch.choices ?? choices.map((choice) => ({ label: choice.label, isCorrect: choice.is_correct }))

    assertFigureAgrees({ id: input.questionId, prompt, choices: nextChoices, figure }, current.section_id)

    const sets: string[] = []
    const values: unknown[] = [input.questionId]
    const set = (column: string, value: unknown, cast = ""): void => {
      values.push(value)
      sets.push(`${column} = $${values.length}${cast}`)
    }

    if (prompt !== current.prompt) { set("prompt", prompt) }
    if (setBlocks !== undefined) { set("prompt_blocks", setBlocks, "::jsonb") }
    if (patch.type !== undefined) { set("type", patch.type) }
    if (patch.points !== undefined) { set("points", patch.points) }
    if (patch.figure !== undefined) { set("figure", patch.figure === null ? null : JSON.stringify(patch.figure), "::jsonb") }

    if (sets.length > 0) {
      await tx.query(`UPDATE question SET ${sets.join(", ")} WHERE id = $1`, values)
    }

    if (patch.tags !== undefined) {
      await tx.query(`DELETE FROM question_tag WHERE question_id = $1`, [input.questionId])

      for (const [index, tag] of patch.tags.entries()) {
        // eslint-disable-next-line no-await-in-loop
        await tx.query(`INSERT INTO question_tag (question_id, ordinal, tag) VALUES ($1,$2,$3)`, [input.questionId, index + 1, tag])
      }
    }

    if (patch.choices !== undefined) {
      await tx.query(`DELETE FROM choice WHERE question_id = $1 AND NOT (id = ANY($2::uuid[]))`, [input.questionId, [...keep]])
      // The ordinal constraint is immediate. Vacate every surviving row past the
      // new positions first, so a swap or an insert never collides.
      const offset = Math.max(0, ...choices.map((choice) => choice.ordinal)) + patch.choices.length
      await tx.query(`UPDATE choice SET ordinal = ordinal + $2 WHERE question_id = $1`, [input.questionId, offset])

      for (const [index, choice] of patch.choices.entries()) {
        const existing = choice.id === undefined ? undefined : byId.get(choice.id.toLowerCase())
        const blocks =
          choice.labelBlocks === undefined
            ? existing
              ? synchronizeTextBlocks(existing.label_blocks, existing.label, choice.label)
              : null
            : choice.labelBlocks.length > 0 ? JSON.stringify(choice.labelBlocks) : null

        if (existing) {
          // eslint-disable-next-line no-await-in-loop
          await tx.query(
            `UPDATE choice SET ordinal = $3, label = $4, is_correct = $5,
              label_blocks = CASE WHEN $7 THEN label_blocks ELSE $6::jsonb END,
              image_svg = CASE WHEN $8 THEN image_svg ELSE $9 END
              WHERE question_id = $1 AND id = $2`,
            [input.questionId, existing.id, index + 1, choice.label, choice.isCorrect, blocks,
             choice.labelBlocks === undefined && choice.label === existing.label,
             choice.imageSvg === undefined, choice.imageSvg ?? null],
          )
        } else {
          // eslint-disable-next-line no-await-in-loop
          await tx.query(
            `INSERT INTO choice (question_id, ordinal, label, is_correct, image_svg, label_blocks)
             VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
            [input.questionId, index + 1, choice.label, choice.isCorrect, choice.imageSvg ?? null, blocks],
          )
        }
      }
    }

    const { rows: finalChoices } = await tx.query<{ id: string; label: string; is_correct: boolean }>(
      `SELECT id, label, is_correct FROM choice WHERE question_id = $1 ORDER BY ordinal`,
      [input.questionId],
    )
    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "draft_question_updated", resourceType: "question", resourceId: input.questionId,
    })

    return {
      id: input.questionId,
      prompt,
      choices: finalChoices.map((c) => ({ id: c.id, label: c.label, isCorrect: c.is_correct })),
      revision,
    }
  })
}
```

`synchronizeTextBlocks` stays unchanged above. Note: the first `UPDATE choice` statement keeps its literal text at the start of the template string (the legacy lock test matches `/^UPDATE (question|choice)\b/` and expects 4 writes for a prompt change plus two reordered choices: one `UPDATE question`, one offset `UPDATE choice`, two choice updates).

`packages/db/src/admin.ts`: export `addQuestion`, `removeQuestion` from the new file (and keep the existing `patchDraftQuestion` export).

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/db && npx vitest run test/draft-content.test.ts test/admin-draft.test.ts`
Expected: PASS. If the legacy "holds the publication lock" test reports `checkedWrites` 5, a second `UPDATE question` statement slipped in: both the prompt and block writes must be in the one `UPDATE question SET ...`.

- [ ] **Step 5: Commit**

```bash
git add packages/db
git commit -m "feat(db): add, update and remove draft questions; whole choice lists, math lock, figure rules, same-transaction audit"
```

---

### Task 11: Reorder sections, groups and questions

**Files:**
- Create: `packages/db/src/repositories/draft-order.repository.ts`
- Modify: `packages/db/src/admin.ts`
- Test: `packages/db/test/draft-content.test.ts` (append)

**Interfaces:**
- Consumes: `renumber`, `commitChange`, `DraftOrder` (`{ sections?: string[]; groups?: Record<sectionId, groupId[]>; questions?: Record<groupId, questionId[]> }`), `InvalidOrderError`.
- Produces: `reorderDraft(pool, { versionId, revision, order: DraftOrder, actor }): Promise<DraftMutation>`, audit `draft_reordered`. Rules: `sections` must be a permutation of all section ids; each `groups[sectionId]` a permutation of that section's groups (a group cannot change section); each `questions[groupId]` is that group's complete new content, may take questions from other groups, no id twice across all lists, and any question that was in a listed group must appear in some list. Anything else: `InvalidOrderError` and nothing written. A locked math question can be moved.

- [ ] **Step 1: Write the failing test.** Append (extend imports with `InvalidOrderError`, `reorderDraft`):

```ts
describe("reorder", () => {
  async function two(pool: pg.Pool) {
    const { versionId } = await importTestDocument(pool, twoSections())
    const ids = await idsOf(pool, versionId)
    const keys = async () => (await pool.query(`SELECT question_key FROM question WHERE test_version_id = $1 ORDER BY ordinal`, [versionId])).rows.map((r) => r.question_key)

    return { versionId, ...ids, keys }
  }

  it("reorders sections, and question ordinals follow", async () => {
    await withDatabase(async (pool) => {
      const f = await two(pool)

      await reorderDraft(pool, { versionId: f.versionId, revision: 1, order: { sections: [f.sectionIds[1], f.sectionIds[0]] }, actor: ACTOR })

      expect(await f.keys()).toEqual(["c", "d", "a", "b"])
      expect((await loadVersionDetail(pool, f.versionId))?.sections.map((s) => s.title)).toEqual(["Two", "One"])
      expect((await audits(pool)).at(-1)).toMatchObject({ action: "draft_reordered", metadata: expect.objectContaining({ revision: 2 }) })
    })
  }, 120_000)

  it("reorders questions inside a group and moves one to another group, locked math included", async () => {
    await withDatabase(async (pool) => {
      const f = await two(pool)

      await pool.query(`INSERT INTO question_math (question_id, canonical_spec, answer_spec, solution_blocks, verification_version, content_hash) VALUES ($1,'{}','{}','[]','v1','h')`, [f.questionIds[0]])
      await reorderDraft(pool, {
        versionId: f.versionId, revision: 1, actor: ACTOR,
        order: { questions: { [f.groupIds[0]]: [f.questionIds[1]], [f.groupIds[1]]: [f.questionIds[0], f.questionIds[3], f.questionIds[2]] } },
      })

      expect(await f.keys()).toEqual(["b", "a", "d", "c"])
      const detail = await loadVersionDetail(pool, f.versionId)
      expect(detail?.sections[1].groups[0].questions.map((q) => [q.questionKey, q.locked])).toEqual([["a", true], ["d", false], ["c", false]])
      expect((await pool.query(`SELECT ordinal FROM question WHERE test_version_id = $1 ORDER BY ordinal`, [f.versionId])).rows.map((r) => r.ordinal)).toEqual([1, 2, 3, 4])
    })
  }, 120_000)

  it.each([
    ["a section left out", (f: any) => ({ sections: [f.sectionIds[0]] })],
    ["a section twice", (f: any) => ({ sections: [f.sectionIds[0], f.sectionIds[0]] })],
    ["an unknown id", (f: any) => ({ sections: [f.sectionIds[0], "00000000-0000-4000-8000-000000000000"] })],
    ["a group moved to another section", (f: any) => ({ groups: { [f.sectionIds[0]]: [f.groupIds[1]] } })],
    ["a question named twice", (f: any) => ({ questions: { [f.groupIds[0]]: [f.questionIds[0], f.questionIds[0]] } })],
    ["a question left behind", (f: any) => ({ questions: { [f.groupIds[0]]: [f.questionIds[0]] } })],
  ])("refuses %s and writes nothing", async (_name, order) => {
    await withDatabase(async (pool) => {
      const f = await two(pool)

      await expect(reorderDraft(pool, { versionId: f.versionId, revision: 1, order: order(f), actor: ACTOR })).rejects.toBeInstanceOf(InvalidOrderError)
      expect(await f.keys()).toEqual(["a", "b", "c", "d"])
      expect(await revisionOf(pool, f.versionId)).toBe(1)
    })
  }, 120_000)
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/draft-content.test.ts`
Expected: FAIL (`reorderDraft` is not exported).

- [ ] **Step 3: Implement** `packages/db/src/repositories/draft-order.repository.ts`

```ts
import { withTransaction, type PgQueryable } from "@liam-workspace/node-postgres"
import type { DraftMutation, DraftOrder } from "@pp/common"
import type pg from "pg"
import { type AuditActor } from "./admin-audit.repository.js"
import { commitChange, renumber } from "./draft-content.repository.js"
import { InvalidOrderError } from "./draft-errors.js"
import { lockDraft } from "./draft-lock.repository.js"

const BIG = 1_000_000

/** `a` and `b` hold the same ids, each exactly once. */
const same = (a: readonly string[], b: readonly string[]): boolean => {
  const inB = new Set(b)

  return a.length === b.length && new Set(a).size === a.length && a.every((id) => inB.has(id))
}

async function ids(tx: PgQueryable, sql: string, params: unknown[]): Promise<string[]> {
  return (await tx.query<{ id: string }>(sql, params)).rows.map((r) => r.id)
}

/**
 * Validates the whole request first, then writes. Ordinals are unique per level
 * and the constraint is immediate, so every level is first moved far out of the
 * way and the final `renumber` closes the gaps.
 */
export function reorderDraft(
  pool: pg.Pool,
  input: { versionId: string; revision: number; order: DraftOrder; actor: AuditActor },
): Promise<DraftMutation> {
  return withTransaction(pool, async (tx) => {
    await lockDraft(tx, input.versionId, input.revision)

    const { sections, groups, questions } = input.order

    if (sections) {
      const all = await ids(tx, `SELECT id FROM test_section WHERE test_version_id = $1`, [input.versionId])

      if (!same(sections.map((s) => s.toLowerCase()), all)) {
        throw new InvalidOrderError("sections must list every section of the draft exactly once")
      }

      await tx.query(`UPDATE test_section SET ordinal = ordinal + ${BIG} WHERE test_version_id = $1`, [input.versionId])
      await tx.query(
        `UPDATE test_section s SET ordinal = v.n FROM unnest($1::uuid[]) WITH ORDINALITY AS v(id, n) WHERE s.id = v.id`,
        [sections],
      )
    }

    for (const [sectionId, list] of Object.entries(groups ?? {})) {
      // Sections are validated and rewritten one at a time.
      // eslint-disable-next-line no-await-in-loop
      const all = await ids(tx, `SELECT id FROM question_group WHERE test_section_id = $1 AND test_version_id = $2`, [sectionId, input.versionId])

      if (all.length === 0 || !same(list.map((g) => g.toLowerCase()), all)) {
        throw new InvalidOrderError(`groups of section ${sectionId} must list that section's groups exactly once`)
      }

      // eslint-disable-next-line no-await-in-loop
      await tx.query(`UPDATE question_group SET ordinal = ordinal + ${BIG} WHERE test_section_id = $1`, [sectionId])
      // eslint-disable-next-line no-await-in-loop
      await tx.query(`UPDATE question_group g SET ordinal = v.n FROM unnest($1::uuid[]) WITH ORDINALITY AS v(id, n) WHERE g.id = v.id`, [list])
    }

    if (questions) {
      const named = Object.values(questions).flat().map((q) => q.toLowerCase())
      const inVersion = await ids(tx, `SELECT id FROM question WHERE test_version_id = $1`, [input.versionId])

      if (new Set(named).size !== named.length || named.some((q) => !inVersion.includes(q))) {
        throw new InvalidOrderError("questions must be unique and belong to this draft")
      }

      for (const groupId of Object.keys(questions)) {
        // eslint-disable-next-line no-await-in-loop
        const members = await ids(tx, `SELECT id FROM question WHERE question_group_id = $1`, [groupId])
        const known = await ids(tx, `SELECT id FROM question_group WHERE id = $1 AND test_version_id = $2`, [groupId, input.versionId])

        if (known.length === 0) {
          throw new InvalidOrderError(`group ${groupId} is not in this draft`)
        }

        if (members.some((m) => !named.includes(m))) {
          throw new InvalidOrderError(`a question of group ${groupId} is missing from the new order`)
        }
      }

      await tx.query(`UPDATE question SET ordinal = ordinal + ${BIG} WHERE test_version_id = $1`, [input.versionId])

      let start = 2 * BIG

      for (const [groupId, list] of Object.entries(questions)) {
        // eslint-disable-next-line no-await-in-loop
        await tx.query(
          `UPDATE question q SET question_group_id = $1, ordinal = $2::int + v.n
             FROM unnest($3::uuid[]) WITH ORDINALITY AS v(id, n) WHERE q.id = v.id`,
          [groupId, start, list],
        )
        start += list.length
      }
    }

    await renumber(tx, input.versionId)

    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "draft_reordered", resourceType: "test_version", resourceId: input.versionId,
      metadata: { levels: Object.keys(input.order) },
    })

    return { revision }
  })
}
```

Add `reorderDraft` to the `admin.ts` exports. (A malformed id such as `nope` never reaches SQL: `reorderSchema` in the API layer only admits well-formed ids; an unknown but well-formed id fails the membership checks above.)

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/db && npx vitest run test/draft-content.test.ts`
Expected: PASS. `reorders questions ... moves one to another group`: the group `groupIds[0]` holds only `b` afterwards, `groupIds[1]` holds `a, d, c` in that order, and the global order is `b a d c`.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src packages/db/test/draft-content.test.ts
git commit -m "feat(db): reorder sections, groups and questions through a temporary ordinal offset"
```

---


## Interfaces for later plans (this file's output)

`@pp/db/admin` additions, all `(pool, input)` with `actor: AuditActor` required unless stated, each revision-checked and audited in its own transaction:

- `patchDraftSettings({ versionId, revision, title?, level?, actor })`, `addSection` / `updateSection` / `removeSection`, `addGroup` / `updateGroup` / `removeGroup`, `reorderDraft({ versionId, revision, order, actor })`.
- `addQuestion` (returns `{ id, questionKey, revision }`), `removeQuestion`, and `patchDraftQuestion` (returns the question plus `revision`; `actor` optional only so legacy tests and scripts keep working: the server always passes it).
- Helpers: `renumber(tx, versionId)`, `commitChange(tx, versionId, actor | undefined, entry)`, `insertStimulus`, `assertFigureAgrees`.
- Errors the HTTP layer maps (a5): `DraftChangedError` 409 `draft_changed`; `PublishedVersionMutationError` 409 `published_version_immutable`; `DraftVersionNotFoundError`, `DraftQuestionNotFoundError`, `DraftNodeNotFoundError(kind)` 404; `MathQuestionLockedError` 409 `math_question_locked`; `DraftRuleError(violations)` 422 `validation_failed`; `InvalidOrderError` 400; `QuestionKeyTakenError` 409; `MediaNotFoundError` 400; `InvalidDraftChoicesError` 400; `AmbiguousDraftTextError` 409.
- Audit actions written: `draft_updated`, `section_added|updated|removed`, `group_added|updated|removed`, `question_added`, `draft_question_updated` (existing name kept), `question_removed`, `draft_reordered`.

## Self-review

- Spec coverage here: every editable resource (title and level, sections with instructions and playback, groups with stimulus, questions with prompt/blocks/type/points/tags/choices/figure) can be added, changed, removed and reordered; a question update replaces its whole choice list; `question_key` generated and never changed; draft duration re-summed on every change; ordinals renumbered through an offset; stimulus only tightens playback; locked math questions refuse edits but can be moved and removed; revision check and same-transaction audit on all of it, including the question patch.
- Placeholders: none. Names: `commitChange`, `renumber`, `insertStimulus`, `assertFigureAgrees`, `reorderDraft` are spelled identically wherever used.
