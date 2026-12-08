# Phase 2 (a2): Quizzes, Questions and Media, Migration 1018 and the Database Core

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the schema for quiz authoring (migration 1018) and the database operations that need no content editing: lock and revision, the full version read, create, archive, delete a draft, delete a never-published quiz, and revise by cloning.

**Architecture:** Migration 1018 adds `question.figure`, section type `geometry`, `test_version.revision`, `test.archived_at`, `media_asset.original_name`, duration 0 on drafts only, three new `publication_violation` rules and `media_upload_ticket`. Every database function opens one transaction, locks the draft row (`FOR UPDATE`), compares the revision, changes rows, bumps the revision and writes its audit row through `insertAdminAudit` with the same transaction client.

**Tech Stack:** PostgreSQL 16 (Testcontainers, Docker must run), node-pg-migrate (CommonJS migrations), `@liam-workspace/node-postgres` (`withTransaction`, `PgQueryable`), Vitest 4.

**Spec:** `docs/superpowers/specs/2026-12-01-admin-management-design.md` (Phase 2: Lifecycle, Draft editing, Concurrency, Publication checks, API, Media upload, Surfaces, Geometry figures, Data; Errors and audit; Testing). Earlier plans, executed before this one: `2026-12-02-phase-1-security-and-admin-mcp.md` (token policy, guards, `AuditActor`/`insertAdminAudit`, `GET /api/admin/me`, MCP read tools and `defineTool`), `2026-12-02-phase-1b-admin-app-split.md` (`packages/admin` shell and API client) and `2026-12-02-phase-1b-part-2-admin-ui-kit-and-screens.md` (UI kit, quizzes/results/learners screens; read its "Interfaces" section first).

**This plan is split by layer into ordered files** (task numbers are continuous, execute in this order):
  - `2026-12-02-phase-2-quizzes-questions-media-a.md`: Tasks 1-3, the shared figure renderer, interchange schema and draft contract in `@pp/common`
  - `2026-12-02-phase-2-quizzes-questions-media-a2.md`: Tasks 4-8, migration 1018 and the database core: lock and revision, version read, create, archive, delete, revise (this file)
  - `2026-12-02-phase-2-quizzes-questions-media-a3.md`: Tasks 9-11, draft editing in the database: settings, sections, groups, questions, reorder
  - `2026-12-02-phase-2-quizzes-questions-media-a4.md`: Tasks 12-15, validation and publish by revision, admin reads, media upload tickets, archived-quiz rules
  - `2026-12-02-phase-2-quizzes-questions-media-a5.md`: Tasks 16-18, the HTTP API: lifecycle, draft content, media library and upload tickets
  - `2026-12-02-phase-2-quizzes-questions-media-a6.md`: Tasks 19-21, audit completeness, OpenAPI and the learner app (geometry and figures)
  - `2026-12-02-phase-2-quizzes-questions-media-b.md`: Tasks 22-26, the MCP write tools
  - `2026-12-02-phase-2-quizzes-questions-media-c.md`: Tasks 27-30, the admin app foundations: API clients, form model, previews, figure editor
  - `2026-12-02-phase-2-quizzes-questions-media-c2.md`: Tasks 31-33, the admin app: editor shell, create/import/export, quiz page and publish
  - `2026-12-02-phase-2-quizzes-questions-media-c3.md`: Tasks 34-36, the admin app: section, group and question forms, questions list
  - `2026-12-02-phase-2-quizzes-questions-media-c4.md`: Tasks 37-39, the admin app: media, the browser upload page, nav and the final gate

**Earlier file:** `2026-12-02-phase-2-quizzes-questions-media-a.md` (must be executed first; its "Interfaces for later plans" lists what this file consumes). **This file is continued by `2026-12-02-phase-2-quizzes-questions-media-a3.md`.**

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

1. A published version can never have duration 0, even though a draft may: publishing an empty quiz must come back as a `no_sections` violation (Task 12) and, if it ever reached the UPDATE, as a check violation, never as a published empty quiz. Task 4 (`allows duration 0 on a draft only`).
2. A second revise, an import into a quiz with a draft, a revise of a never-published quiz, deleting the only version: each is a 409 with its own error (`draft_exists`, `no_published_version`, `only_version`), never a unique-index crash. Tasks 5, 7 and 8.
3. Two writers holding the same revision: exactly one wins, the other gets `DraftChangedError` carrying the new revision, and no partial change survives. Task 6 (`lockDraft` race).
4. A cloned worked solution still passes its own hash check (`math_question_solution_hash`), so the after-test solution keeps showing on the review screen. Task 8.
5. Deleting a draft removes rows children-first: `question_group -> stimulus` is RESTRICT, so a plain cascade can fail depending on order; math candidates pointing at the draft are released, not left dangling. Task 7.

## File structure

- `packages/db`: create `migrations/1018_quiz_authoring.cjs`; `src/repositories/{draft-errors,draft-lock,version-detail,quiz-lifecycle}.repository.ts`; modify `src/repositories/{test-import,test-version,attempt-result,admin-draft}.repository.ts`, `src/admin.ts`.
- `packages/db/test`: create `authoring-schema.test.ts`, `quiz-lifecycle.test.ts`, `helpers/authoring.ts`.
- `packages/server/src/attempts/results.controller.ts` (review view carries `figure`), `docs/api/openapi.yaml` (enum only), `docs/db/schema.sql` (appended mirror).

---

### Task 4: Migration 1018 (figure, geometry, revision, archive, tickets, violations)

**Files:**
- Create: `packages/db/migrations/1018_quiz_authoring.cjs`
- Modify: `docs/api/openapi.yaml` (`SectionType` enum only), `docs/db/schema.sql` (appended mirror)
- Test: `packages/db/test/authoring-schema.test.ts`

**Interfaces:**
- Produces (database): `question.figure jsonb NULL`; enum value `section_type 'geometry'`; `test_version.revision integer NOT NULL DEFAULT 1`; `test.archived_at timestamptz NULL`; `media_asset.original_name text NULL`; `test_version_duration_positive` now allows 0 on drafts only; `publication_violation` gains rules `no_sections`, `empty_section`, `empty_group` and a trailing `group_id uuid` column; table `media_upload_ticket (id, token_hash UNIQUE, kind, mime_type, created_by, created_client_id, created_at, expires_at, used_at, media_asset_id)` with `CHECK ((used_at IS NULL) = (media_asset_id IS NULL))`.

- [ ] **Step 1: Write the failing test** `packages/db/test/authoring-schema.test.ts`

```ts
import { randomUUID } from "node:crypto"
import type pg from "pg"
import { describe, expect, it } from "vitest"
import { withDatabase } from "./helpers/database.js"

async function draft(pool: pg.Pool, duration = 0) {
  const testId = randomUUID()
  const versionId = randomUUID()

  await pool.query(`INSERT INTO test (id, slug) VALUES ($1, $2)`, [testId, `s-${testId}`])
  await pool.query(
    `INSERT INTO test_version (id, test_id, version, title, duration_seconds)
     VALUES ($1, $2, 1, 'Draft', $3)`,
    [versionId, testId, duration],
  )

  return { testId, versionId }
}

async function rules(pool: pg.Pool, versionId: string) {
  const { rows } = await pool.query<{ rule: string; group_id: string | null; section_id: string | null }>(
    `SELECT rule, group_id, section_id FROM publication_violation WHERE test_version_id = $1 ORDER BY rule`,
    [versionId],
  )

  return rows
}

describe("migration 1018", () => {
  it("adds the new columns with their defaults", async () => {
    await withDatabase(async (pool) => {
      const { versionId, testId } = await draft(pool)
      const v = await pool.query(`SELECT revision FROM test_version WHERE id = $1`, [versionId])
      const t = await pool.query(`SELECT archived_at FROM test WHERE id = $1`, [testId])
      const cols = await pool.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
          WHERE (table_name, column_name) IN (('question','figure'),('media_asset','original_name'))`,
      )

      expect(v.rows[0].revision).toBe(1)
      expect(t.rows[0].archived_at).toBeNull()
      expect(cols.rows.map((r) => r.column_name).sort()).toEqual(["figure", "original_name"])
    })
  }, 120_000)

  it("accepts a geometry section and a figure, and refuses a malformed figure", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await draft(pool, 60)
      const s = await pool.query<{ id: string }>(
        `INSERT INTO test_section (test_version_id, ordinal, title, type, duration_seconds, navigation, allow_answer_change)
         VALUES ($1, 1, 'Geo', 'geometry', 60, 'free', true) RETURNING id`,
        [versionId],
      )
      const g = await pool.query<{ id: string }>(
        `INSERT INTO question_group (test_version_id, test_section_id, ordinal) VALUES ($1, $2, 1) RETURNING id`,
        [versionId, s.rows[0].id],
      )
      const insert = (figure: string, ordinal: number) =>
        pool.query(
          `INSERT INTO question (test_version_id, question_group_id, question_key, ordinal, prompt, type, points, figure)
           VALUES ($1, $2, $3, $4, 'Area?', 'single_choice', 1, $5::jsonb)`,
          [versionId, g.rows[0].id, `k${ordinal}`, ordinal, figure],
        )

      await insert('{"kind":"rect","w":8,"h":5}', 1)
      await expect(insert('{"kind":"hexagon"}', 2)).rejects.toThrow(/question_figure_shape/)
      await expect(insert('[1]', 3)).rejects.toThrow(/question_figure_shape/)
    })
  }, 120_000)

  it("allows duration 0 on a draft only", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await draft(pool, 0)

      await expect(
        pool.query(`UPDATE test_version SET published_at = now() WHERE id = $1`, [versionId]),
      ).rejects.toThrow(/test_version_duration_positive/)
      await expect(draft(pool, -1)).rejects.toThrow(/test_version_duration_positive/)
    })
  }, 120_000)

  it("reports no_sections, empty_section and empty_group, naming the group", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await draft(pool, 60)

      expect((await rules(pool, versionId)).map((r) => r.rule)).toEqual(["duration_mismatch", "no_sections"].sort())

      const s = await pool.query<{ id: string }>(
        `INSERT INTO test_section (test_version_id, ordinal, title, type, duration_seconds, navigation, allow_answer_change)
         VALUES ($1, 1, 'Reading', 'reading', 60, 'free', true) RETURNING id`,
        [versionId],
      )

      expect((await rules(pool, versionId)).map((r) => r.rule)).toEqual(["empty_section"])

      const g = await pool.query<{ id: string }>(
        `INSERT INTO question_group (test_version_id, test_section_id, ordinal) VALUES ($1, $2, 1) RETURNING id`,
        [versionId, s.rows[0].id],
      )
      const found = await rules(pool, versionId)

      expect(found).toEqual([{ rule: "empty_group", group_id: g.rows[0].id, section_id: s.rows[0].id }])
    })
  }, 120_000)

  it("keeps the ticket row honest: used means an asset, and only known MIME types", async () => {
    await withDatabase(async (pool) => {
      const insert = (mime: string, used: string | null, asset: string | null) =>
        pool.query(
          `INSERT INTO media_upload_ticket (token_hash, kind, mime_type, created_by, expires_at, used_at, media_asset_id)
           VALUES ($1, 'audio', $2, 'oidc|a', now() + interval '10 minutes', $3, $4)`,
          [randomUUID(), mime, used, asset],
        )

      await insert("audio/mpeg", null, null)
      await expect(insert("audio/mpeg", new Date().toISOString(), null)).rejects.toThrow(/ticket_used_has_asset/)
      await expect(insert("text/html", null, null)).rejects.toThrow(/ticket_mime_known/)
      await expect(
        pool.query(
          `INSERT INTO media_upload_ticket (token_hash, kind, mime_type, created_by, expires_at)
           VALUES ('same', 'audio', 'audio/mpeg', 'a', now()), ('same', 'audio', 'audio/mpeg', 'a', now())`,
        ),
      ).rejects.toThrow(/duplicate key/)
    })
  }, 120_000)
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/authoring-schema.test.ts`
Expected: FAIL (`column "revision" does not exist` or similar).

- [ ] **Step 3: Implement** `packages/db/migrations/1018_quiz_authoring.cjs`

```js
/* eslint-disable camelcase, typescript/no-unsafe-call, typescript/no-unsafe-member-access */
exports.shorthands = undefined

// Phase 2: quiz authoring. `geometry` is added to the enum here and not used in
// this migration (a new enum value cannot be used in the transaction that adds it).
exports.up = (pgm) => {
  pgm.sql(`
ALTER TYPE section_type ADD VALUE IF NOT EXISTS 'geometry';

ALTER TABLE question ADD COLUMN figure jsonb;
ALTER TABLE question ADD CONSTRAINT question_figure_shape CHECK (
    figure IS NULL OR (
        jsonb_typeof(figure) = 'object'
        AND figure->>'kind' IN ('rect', 'triangle', 'circle', 'angle')
        AND length(figure::text) <= 500
    )
);

ALTER TABLE test_version
    ADD COLUMN revision integer NOT NULL DEFAULT 1,
    ADD CONSTRAINT test_version_revision_positive CHECK (revision > 0);

-- A new draft has no sections yet, so its duration (the sum of its sections) is 0.
-- A published version still needs a real duration.
ALTER TABLE test_version DROP CONSTRAINT test_version_duration_positive;
ALTER TABLE test_version ADD CONSTRAINT test_version_duration_positive CHECK (
    duration_seconds > 0 OR (duration_seconds = 0 AND published_at IS NULL)
);

ALTER TABLE test ADD COLUMN archived_at timestamptz;

-- What the uploader called the file. Never used as a path (the stored name is
-- the content hash); shown in the media library.
ALTER TABLE media_asset
    ADD COLUMN original_name text,
    ADD CONSTRAINT media_original_name_length CHECK (
        original_name IS NULL OR length(original_name) BETWEEN 1 AND 200
    );

CREATE TABLE media_upload_ticket (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    token_hash        text        NOT NULL UNIQUE,
    kind              media_kind  NOT NULL,
    mime_type         text        NOT NULL,
    created_by        text        NOT NULL,
    created_client_id text,
    created_at        timestamptz NOT NULL DEFAULT now(),
    expires_at        timestamptz NOT NULL,
    used_at           timestamptz,
    media_asset_id    uuid REFERENCES media_asset (id) ON DELETE RESTRICT,

    CONSTRAINT ticket_used_has_asset CHECK ((used_at IS NULL) = (media_asset_id IS NULL)),
    CONSTRAINT ticket_mime_known CHECK (
        mime_type IN ('audio/mpeg', 'audio/wav', 'image/png', 'image/jpeg', 'image/webp')
    ),
    CONSTRAINT ticket_creator_not_blank CHECK (length(btrim(created_by)) > 0)
);

CREATE OR REPLACE VIEW publication_violation AS
    SELECT q.test_version_id, q.id AS question_id, NULL::uuid AS section_id,
           'too_few_choices' AS rule,
           'Question ' || q.ordinal || ' has ' || count(c.id) || ' choice(s); at least 2 are required' AS detail,
           NULL::uuid AS group_id
      FROM question q LEFT JOIN choice c ON c.question_id = q.id
     GROUP BY q.test_version_id, q.id, q.ordinal
    HAVING count(c.id) < 2

    UNION ALL
    SELECT q.test_version_id, q.id, NULL::uuid,
           'wrong_correct_count',
           'Question ' || q.ordinal || ' is ' || q.type || ' but has '
           || count(c.id) FILTER (WHERE c.is_correct) || ' correct choice(s)',
           NULL::uuid
      FROM question q LEFT JOIN choice c ON c.question_id = q.id
     GROUP BY q.test_version_id, q.id, q.ordinal, q.type
    HAVING (q.type = 'single_choice' AND count(c.id) FILTER (WHERE c.is_correct) <> 1)
        OR (q.type = 'multi_choice'  AND count(c.id) FILTER (WHERE c.is_correct) < 1)

    UNION ALL
    SELECT s.test_version_id, NULL::uuid, ts.id,
           'playback_loosened',
           'A stimulus in section ' || ts.title || ' allows more than the section default',
           NULL::uuid
      FROM stimulus s
      JOIN question_group g ON g.stimulus_id = s.id
      JOIN test_section ts  ON ts.id = g.test_section_id
     WHERE (s.max_plays   IS NOT NULL AND ts.default_max_plays IS NOT NULL AND s.max_plays > ts.default_max_plays)
        OR (s.allow_pause IS TRUE AND ts.default_allow_pause IS FALSE)
        OR (s.allow_seek  IS TRUE AND ts.default_allow_seek  IS FALSE)

    UNION ALL
    SELECT tv.id, NULL::uuid, NULL::uuid,
           'duration_mismatch',
           'Sections total ' || COALESCE(sum(ts.duration_seconds), 0)
           || 's but the test declares ' || tv.duration_seconds || 's',
           NULL::uuid
      FROM test_version tv LEFT JOIN test_section ts ON ts.test_version_id = tv.id
     GROUP BY tv.id, tv.duration_seconds
    HAVING COALESCE(sum(ts.duration_seconds), 0) <> tv.duration_seconds

    UNION ALL
    SELECT s.test_version_id, NULL::uuid, ts.id,
           'capped_image_unviewable',
           'A capped image stimulus in section ' || ts.title || ' cannot be presented by the runner',
           NULL::uuid
      FROM stimulus s
      JOIN question_group g   ON g.stimulus_id = s.id
      JOIN test_section ts    ON ts.id = g.test_section_id
      LEFT JOIN media_asset ma ON ma.id = s.media_asset_id
     WHERE COALESCE(s.max_plays, ts.default_max_plays) IS NOT NULL
       AND (s.type = 'image' OR (s.type = 'mixed' AND ma.kind = 'image'))

    UNION ALL
    SELECT tv.id, NULL::uuid, NULL::uuid, 'no_sections', 'The quiz has no sections', NULL::uuid
      FROM test_version tv
     WHERE NOT EXISTS (SELECT 1 FROM test_section ts WHERE ts.test_version_id = tv.id)

    UNION ALL
    SELECT ts.test_version_id, NULL::uuid, ts.id,
           'empty_section', 'Section ' || ts.title || ' has no question groups', NULL::uuid
      FROM test_section ts
     WHERE NOT EXISTS (SELECT 1 FROM question_group g WHERE g.test_section_id = ts.id)

    UNION ALL
    SELECT g.test_version_id, NULL::uuid, g.test_section_id,
           'empty_group', 'A question group in section ' || ts.title || ' has no questions', g.id
      FROM question_group g JOIN test_section ts ON ts.id = g.test_section_id
     WHERE NOT EXISTS (SELECT 1 FROM question q WHERE q.question_group_id = g.id);
  `)
}

// An enum value cannot be removed in place, and 1018's rows may use it.
exports.down = false
```

In `docs/api/openapi.yaml` replace the single line `      enum: [listening, reading, vocabulary, grammar, math]` (under `SectionType:`) with `      enum: [listening, reading, vocabulary, grammar, math, geometry]`.

Mirror into the design document so `docs/db/schema.sql` stays executable:

```bash
node -e "
const m = require('./packages/db/migrations/1018_quiz_authoring.cjs')
let out = ''
m.up({ sql: (s) => { out += s } })
process.stdout.write('\n-- Migration 1018 (quiz authoring), mirrored from packages/db/migrations\n' + out)
" >> docs/db/schema.sql
```

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/db && npx vitest run test/authoring-schema.test.ts test/enum-parity.test.ts`
Expected: PASS (`enum-parity` now sees `geometry` on both sides). If `duration_mismatch` is missing from the first `rules` assertion, check the draft has `duration_seconds = 60` and no sections (the `LEFT JOIN` yields `COALESCE(sum, 0) = 0 <> 60`).

- [ ] **Step 5: Commit**

```bash
git add packages/db/migrations/1018_quiz_authoring.cjs packages/db/test/authoring-schema.test.ts docs/api/openapi.yaml docs/db/schema.sql
git commit -m "feat(db): migration 1018 for figures, geometry, revisions, archive, upload tickets and draft checks"
```

---

### Task 5: Import, export and projections carry `figure`; import refuses a second draft

**Files:**
- Create: `packages/db/src/repositories/draft-errors.ts`
- Modify: `packages/db/src/repositories/{test-import,test-version,attempt-result,admin-draft}.repository.ts`, `packages/db/src/admin.ts`, `packages/server/src/attempts/results.controller.ts`
- Test: `packages/db/test/authoring-schema.test.ts` (append)

**Interfaces:**
- Consumes: `Figure`, `figureSchema`, `DraftViolation` (Tasks 1 and 3); migration 1018.
- Produces: the error classes below (all exported from `@pp/db/admin`; `DraftChangedError` carries `revision`, `DraftRuleError` carries `violations`, `DraftNodeNotFoundError` carries `kind` and `id`, `InvalidOrderError` a message); `importTestDocument` throws `DraftExistsError` when the quiz already has a draft; `exportTestDocument` and `loadForRunner` and `loadReview` carry `figure`; `ReviewItem.figure?: Figure`.

```ts
// packages/db/src/repositories/draft-errors.ts
/* eslint-disable max-classes-per-file -- One error vocabulary for draft authoring. */
import type { DraftViolation } from "@pp/common"

/** The draft moved on: another writer got there first. `revision` is the current one. */
export class DraftChangedError extends Error {
  constructor(readonly revision: number) {
    super(`draft_changed (revision ${revision})`)
  }
}
export class DraftVersionNotFoundError extends Error {}
/** The version or question does not exist, or the question belongs elsewhere. */
export class DraftQuestionNotFoundError extends Error {}
export class PublishedVersionMutationError extends Error {}
export class DraftNodeNotFoundError extends Error {
  constructor(readonly kind: "section" | "group" | "question", readonly id: string) {
    super(`${kind} ${id} not found in this draft`)
  }
}
export class DraftExistsError extends Error {}
export class QuizNotFoundError extends Error {}
export class QuizPublishedError extends Error {}
export class OnlyVersionError extends Error {}
export class NoPublishedVersionError extends Error {}
export class SlugTakenError extends Error {}
export class MathQuestionLockedError extends Error {}
export class QuestionKeyTakenError extends Error {}
export class MediaNotFoundError extends Error {}
export class InvalidOrderError extends Error {}
/** The change would leave a figure or playback rule broken: nothing is written. */
export class DraftRuleError extends Error {
  constructor(readonly violations: DraftViolation[]) {
    super(violations.map((v) => v.rule).join(", "))
  }
}
```

- [ ] **Step 1: Write the failing tests.** Append to `packages/db/test/authoring-schema.test.ts` (add the imports at the top of the file):

```ts
import {
  DraftExistsError,
  exportTestDocument,
  importTestDocument,
} from "../src/admin.js"
import { loadForRunner } from "../src/index.js"
import { loadReview } from "../src/scoring.js"
import { finalizeAttempt } from "../src/repositories/attempt.repository.js"
import { seedPublishedTest } from "./helpers/fixtures.js"
import { testDocumentSchema } from "@pp/common"

function geometryDoc(slug: string) {
  return testDocumentSchema.parse({
    title: "Shapes",
    slug,
    durationSeconds: 60,
    sections: [
      {
        title: "Geometry",
        type: "geometry",
        durationSeconds: 60,
        navigation: "free",
        allowAnswerChange: true,
        playback: null,
        groups: [
          {
            questions: [
              {
                questionKey: "area",
                prompt: "What is the area of this rectangle?",
                type: "single_choice",
                points: 1,
                figure: { kind: "rect", w: 8, h: 5 },
                choices: [
                  { label: "40 cm²", isCorrect: true },
                  { label: "13 cm²", isCorrect: false },
                ],
              },
              {
                questionKey: "plain",
                prompt: "Which is a triangle?",
                type: "single_choice",
                points: 1,
                choices: [
                  { label: "a", isCorrect: true },
                  { label: "b", isCorrect: false },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
}

describe("figures through import, export, runner and review", () => {
  it("round-trips a geometry section and its figure", async () => {
    await withDatabase(async (pool) => {
      const doc = geometryDoc(`geo-${randomUUID()}`)
      const { versionId } = await importTestDocument(pool, doc)

      expect(await exportTestDocument(pool, versionId)).toEqual(doc)
    })
  }, 120_000)

  it("the runner projection carries the figure and omits it when absent", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importTestDocument(pool, geometryDoc(`geo-${randomUUID()}`))
      const [section] = await loadForRunner(pool, versionId, null)
      const [area, plain] = section.groups[0].questions

      expect(section.type).toBe("geometry")
      expect(area.figure).toEqual({ kind: "rect", w: 8, h: 5 })
      expect("figure" in plain).toBe(false)
    })
  }, 120_000)

  it("the review projection carries the figure", async () => {
    await withDatabase(async (pool) => {
      const fixture = await seedPublishedTest(pool)
      const now = new Date("2026-08-27T10:00:00.000Z")
      const attemptId = randomUUID()

      await pool.query(`ALTER TABLE question DISABLE TRIGGER question_immutable`)
      await pool.query(`UPDATE question SET figure = '{"kind":"circle","r":6}' WHERE id = $1`, [
        fixture.questionIds[0],
      ])
      await pool.query(
        `INSERT INTO attempt (id, student_id, test_version_id, status, started_at, expires_at)
         VALUES ($1, $2, $3, 'in_progress', $4, $5)`,
        [attemptId, fixture.studentId, fixture.versionId, new Date("2026-08-27T09:30:00Z"), new Date("2026-08-27T10:30:00Z")],
      )
      await finalizeAttempt(pool, { attemptId, status: "submitted", submittedAt: now })

      const review = await loadReview(pool, { attemptId, now, mediaUrlFor: (f: string) => `/m/${f}` })

      expect(review.kind).toBe("ready")
      const items = review.kind === "ready" ? review.items : []
      expect(items.find((i) => i.questionId === fixture.questionIds[0])?.figure).toEqual({ kind: "circle", r: 6 })
      expect(items.find((i) => i.questionId === fixture.questionIds[1])?.figure).toBeUndefined()
    })
  }, 120_000)

  it("import into a quiz that already has a draft is draft_exists, not a unique-index crash", async () => {
    await withDatabase(async (pool) => {
      const doc = geometryDoc(`geo-${randomUUID()}`)

      await importTestDocument(pool, doc)
      await expect(importTestDocument(pool, doc)).rejects.toBeInstanceOf(DraftExistsError)

      const { rows } = await pool.query(`SELECT 1 FROM test_version`)
      expect(rows).toHaveLength(1)
    })
  }, 120_000)
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/authoring-schema.test.ts`
Expected: FAIL (`DraftExistsError` is not exported from `../src/admin.js`; figures are dropped).

- [ ] **Step 3: Implement**

Create `packages/db/src/repositories/draft-errors.ts` with the code above.

`admin-draft.repository.ts`: delete the two lines defining `DraftQuestionNotFoundError` and `PublishedVersionMutationError` (and their doc comment) and put in their place:

```ts
import {
  DraftQuestionNotFoundError,
  PublishedVersionMutationError,
} from "./draft-errors.js"

export { DraftQuestionNotFoundError, PublishedVersionMutationError }
```

`test-import.repository.ts`:
- add `import { DraftExistsError } from "./draft-errors.js"` and `Figure` to the `@pp/common` type imports;
- in `insertTestDocument`, directly after `const testId = test.rows[0].id` add:

```ts
  const open = await tx.query(
    `SELECT 1 FROM test_version WHERE test_id = $1 AND published_at IS NULL`,
    [testId],
  )

  if (open.rows.length > 0) {
    throw new DraftExistsError(testId)
  }
```

- replace the question insert statement with:

```ts
        const qi = await tx.query<{ id: string }>(
          `INSERT INTO question (test_version_id, question_group_id, question_key,
                                 ordinal, prompt, type, points, prompt_blocks, figure)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb) RETURNING id`,
          [
            versionId,
            groupId,
            q.questionKey,
            questionOrdinal,
            q.prompt,
            q.type,
            q.points,
            JSON.stringify(q.promptBlocks),
            q.figure === undefined ? null : JSON.stringify(q.figure),
          ],
        )
```

- in `ExportRow` add `q_figure: Figure | null`; in the export SELECT change `q.type::text q_type, q.points q_points,` to `q.type::text q_type, q.points q_points, q.figure q_figure,`; in `toQuestion` add after `points: row.q_points,`: `...(row.q_figure ? { figure: row.q_figure } : {}),`.

`test-version.repository.ts`: add `figureSchema` to the `@pp/common` import; add `q_figure: unknown` to `RunnerRow`; in the `loadForRunner` SELECT change `q.prompt_blocks q_prompt_blocks, c.label_blocks c_label_blocks,` to `q.prompt_blocks q_prompt_blocks, q.figure q_figure, c.label_blocks c_label_blocks,`; in `findOrCreateQuestion` add after the `promptBlocks` spread: `...(r.q_figure ? { figure: figureSchema.parse(r.q_figure) } : {}),`.

`attempt-result.repository.ts`: import `figureSchema` and `type Figure` from `@pp/common`; add `figure?: Figure` to `ReviewItem` (after `promptBlocks?`); add `q_figure: unknown` to `ReviewDbRow`; in the review SELECT change `q.prompt_blocks q_prompt_blocks, c.label_blocks c_label_blocks, qm.solution_blocks,` to `q.prompt_blocks q_prompt_blocks, q.figure q_figure, c.label_blocks c_label_blocks, qm.solution_blocks,`; in `findOrCreateReview` after the `promptBlocks` spread add `...(row.q_figure ? { figure: figureSchema.parse(row.q_figure) } : {}),`.

`packages/server/src/attempts/results.controller.ts`: add `figure?: Figure` to `ReviewItemView` (import `type Figure` from `@pp/common`) and `...(item.figure ? { figure: item.figure } : {}),` after the `promptBlocks` line of `toReviewItemView`.

`packages/db/src/admin.ts`: add `import * as draftErrors from "./repositories/draft-errors.js"` is not needed; instead add to the `export { ... }` list by adding a second statement at the end of the file:

```ts
export {
  DraftChangedError,
  DraftExistsError,
  DraftNodeNotFoundError,
  DraftRuleError,
  DraftVersionNotFoundError,
  InvalidOrderError,
  MathQuestionLockedError,
  MediaNotFoundError,
  NoPublishedVersionError,
  OnlyVersionError,
  QuestionKeyTakenError,
  QuizNotFoundError,
  QuizPublishedError,
  SlugTakenError,
} from "./repositories/draft-errors.js"
```

(`DraftQuestionNotFoundError` and `PublishedVersionMutationError` stay exported from their old import line.)

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @pp/common build && cd packages/db && npx vitest run test/authoring-schema.test.ts test/import-export.test.ts test/admin-draft.test.ts`
Expected: PASS. Then `pnpm --filter @pp/db build && pnpm --filter @pp/server exec tsc --noEmit` (the controller change type-checks).

- [ ] **Step 5: Commit**

```bash
git add packages/db packages/server/src/attempts/results.controller.ts
git commit -m "feat(db): figures through import, export, runner and review; draft_exists on import"
```

---

### Task 6: Draft lock and revision, and the full version read

**Files:**
- Create: `packages/db/src/repositories/draft-lock.repository.ts`, `packages/db/src/repositories/version-detail.repository.ts`, `packages/db/test/helpers/authoring.ts`
- Modify: `packages/db/src/admin.ts`
- Test: `packages/db/test/quiz-lifecycle.test.ts` (created here, extended by Tasks 7 and 8)

**Interfaces:**
- Consumes: Task 5 errors; `VersionDetail` (Task 3).
- Produces:
  - `lockDraft(tx: PgQueryable, versionId: string, revision: number | undefined): Promise<{ versionId; testId; version: number; revision: number; title: string }>`: `SELECT ... FOR UPDATE`; throws `DraftVersionNotFoundError`, `PublishedVersionMutationError`, or `DraftChangedError(currentRevision)` (only when `revision` is given).
  - `bumpDraft(tx: PgQueryable, versionId: string): Promise<number>`: sets `duration_seconds` to the sum of the sections, `revision = revision + 1`, touches `test.updated_at`; returns the new revision.
  - `loadVersionDetail(db: PgQueryable, versionId: string): Promise<VersionDetail | null>` (any version, published or draft).
  - test helpers `ACTOR`, `simpleDoc(slug?, questions?)`, `importDraft(pool, doc?)`, `idsOf(pool, versionId)`, `audits(pool)`, `revisionOf(pool, versionId)`, `publish(pool, testId)`.

- [ ] **Step 1: Write the helpers and the failing test**

`packages/db/test/helpers/authoring.ts`:

```ts
import { randomUUID } from "node:crypto"
import { testDocumentSchema, type TestDocument } from "@pp/common"
import type pg from "pg"
import { importTestDocument, publishDraftVersion, type AuditActor } from "../../src/admin.js"

export const ACTOR: AuditActor = {
  subject: "oidc|admin-1",
  clientId: "quiz-admin-mcp",
}

/** One reading section (60 s), one group, `questions` single-choice questions. */
export function simpleDoc(
  slug = `quiz-${randomUUID()}`,
  questions = 2,
): TestDocument {
  return testDocumentSchema.parse({
    title: "Authoring quiz",
    slug,
    level: "primary-step-1",
    durationSeconds: 60,
    sections: [
      {
        title: "Reading",
        type: "reading",
        durationSeconds: 60,
        navigation: "free",
        allowAnswerChange: true,
        playback: null,
        instructions: ["Read carefully."],
        groups: [
          {
            stimulus: { type: "passage", title: "Passage", bodyText: "Once upon a time." },
            questions: Array.from({ length: questions }, (_, i) => ({
              questionKey: `q${i + 1}`,
              prompt: `Question ${i + 1}?`,
              type: "single_choice",
              points: 1,
              tags: ["tag-a"],
              choices: [
                { label: "Yes", isCorrect: true },
                { label: "No", isCorrect: false },
              ],
            })),
          },
        ],
      },
    ],
  })
}

export async function importDraft(pool: pg.Pool, doc: TestDocument = simpleDoc()) {
  const imported = await importTestDocument(pool, doc)

  return { ...imported, slug: doc.slug }
}

export async function idsOf(pool: pg.Pool, versionId: string) {
  const ids = async (sql: string) =>
    (await pool.query<{ id: string }>(sql, [versionId])).rows.map((r) => r.id)

  return {
    sectionIds: await ids(`SELECT id FROM test_section WHERE test_version_id = $1 ORDER BY ordinal`),
    groupIds: await ids(
      `SELECT g.id FROM question_group g JOIN test_section s ON s.id = g.test_section_id
        WHERE g.test_version_id = $1 ORDER BY s.ordinal, g.ordinal`,
    ),
    questionIds: await ids(`SELECT id FROM question WHERE test_version_id = $1 ORDER BY ordinal`),
  }
}

export async function revisionOf(pool: pg.Pool, versionId: string): Promise<number> {
  const { rows } = await pool.query<{ revision: number }>(
    `SELECT revision FROM test_version WHERE id = $1`,
    [versionId],
  )

  return rows[0].revision
}

export async function audits(pool: pg.Pool) {
  const { rows } = await pool.query<{
    admin_subject: string
    action: string
    resource_type: string
    resource_id: string
    metadata: Record<string, unknown>
  }>(
    `SELECT admin_subject, action, resource_type, resource_id, metadata
       FROM admin_audit_log ORDER BY created_at, id`,
  )

  return rows
}

export function publish(pool: pg.Pool, testId: string) {
  return publishDraftVersion(pool, { testId, now: new Date() })
}
```

`packages/db/test/quiz-lifecycle.test.ts`:

```ts
import { withTransaction } from "@liam-workspace/node-postgres"
import { describe, expect, it } from "vitest"
import {
  DraftChangedError,
  DraftVersionNotFoundError,
  PublishedVersionMutationError,
} from "../src/admin.js"
import { bumpDraft, lockDraft } from "../src/repositories/draft-lock.repository.js"
import { loadVersionDetail } from "../src/repositories/version-detail.repository.js"
import { withDatabase } from "./helpers/database.js"
import { idsOf, importDraft, publish, revisionOf, simpleDoc } from "./helpers/authoring.js"

describe("draft lock and revision", () => {
  it("two writers holding revision 1: exactly one wins, the other learns revision 2", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const write = () =>
        withTransaction(pool, async (tx) => {
          await lockDraft(tx, versionId, 1)
          await new Promise((resolve) => setTimeout(resolve, 150))

          return bumpDraft(tx, versionId)
        })

      const results = await Promise.allSettled([write(), write()])
      const won = results.filter((r) => r.status === "fulfilled")
      const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected")

      expect(won).toHaveLength(1)
      expect(lost).toHaveLength(1)
      expect(lost[0].reason).toBeInstanceOf(DraftChangedError)
      expect((lost[0].reason as DraftChangedError).revision).toBe(2)
      expect(await revisionOf(pool, versionId)).toBe(2)
    })
  }, 120_000)

  it("refuses an unknown or published version and skips the check without a revision", async () => {
    await withDatabase(async (pool) => {
      const { versionId, testId } = await importDraft(pool)

      await expect(
        withTransaction(pool, (tx) => lockDraft(tx, "00000000-0000-4000-8000-000000000000", 1)),
      ).rejects.toBeInstanceOf(DraftVersionNotFoundError)
      await expect(
        withTransaction(pool, (tx) => lockDraft(tx, versionId, undefined)),
      ).resolves.toMatchObject({ revision: 1, version: 1 })

      await publish(pool, testId)
      await expect(
        withTransaction(pool, (tx) => lockDraft(tx, versionId, 1)),
      ).rejects.toBeInstanceOf(PublishedVersionMutationError)
    })
  }, 120_000)

  it("bumpDraft re-sums the sections into the draft duration", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)

      await pool.query(
        `INSERT INTO test_section (test_version_id, ordinal, title, type, duration_seconds, navigation, allow_answer_change)
         VALUES ($1, 2, 'Extra', 'math', 45, 'free', true)`,
        [versionId],
      )

      expect(await withTransaction(pool, (tx) => bumpDraft(tx, versionId))).toBe(2)

      const { rows } = await pool.query(`SELECT duration_seconds FROM test_version WHERE id = $1`, [versionId])
      expect(rows[0].duration_seconds).toBe(105)
    })
  }, 120_000)
})

describe("loadVersionDetail", () => {
  it("returns the whole tree with ids, tags, instructions, stimulus and the locked flag", async () => {
    await withDatabase(async (pool) => {
      const { versionId, testId, slug } = await importDraft(pool, simpleDoc(undefined, 2))
      const { questionIds } = await idsOf(pool, versionId)

      await pool.query(
        `INSERT INTO question_math (question_id, canonical_spec, answer_spec, solution_blocks, verification_version, content_hash)
         VALUES ($1, '{}', '{}', '[{"kind":"text","value":"Because"}]', 'v1', 'h')`,
        [questionIds[0]],
      )

      const detail = await loadVersionDetail(pool, versionId)

      expect(detail).toMatchObject({
        versionId,
        testId,
        slug,
        version: 1,
        revision: 1,
        published: false,
        title: "Authoring quiz",
        level: "primary-step-1",
        durationSeconds: 60,
      })
      const [section] = detail!.sections
      const [group] = section.groups

      expect(section).toMatchObject({ title: "Reading", type: "reading", instructions: ["Read carefully."], playback: null })
      expect(group.stimulus).toMatchObject({ type: "passage", title: "Passage", bodyText: "Once upon a time.", mediaFilename: null })
      expect(group.questions.map((q) => q.questionKey)).toEqual(["q1", "q2"])
      expect(group.questions[0]).toMatchObject({ id: questionIds[0], locked: true, tags: ["tag-a"], figure: null })
      expect(group.questions[0].solutionBlocks).toEqual([{ kind: "text", value: "Because" }])
      expect(group.questions[1].locked).toBe(false)
      expect(group.questions[0].choices.map((c) => [c.label, c.isCorrect])).toEqual([["Yes", true], ["No", false]])
    })
  }, 120_000)

  it("marks a published version and returns null for an unknown one", async () => {
    await withDatabase(async (pool) => {
      const { versionId, testId } = await importDraft(pool)

      await publish(pool, testId)

      expect((await loadVersionDetail(pool, versionId))?.published).toBe(true)
      expect(await loadVersionDetail(pool, "00000000-0000-4000-8000-000000000000")).toBeNull()
    })
  }, 120_000)
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/quiz-lifecycle.test.ts`
Expected: FAIL (`Failed to resolve import "../src/repositories/draft-lock.repository.js"`).

- [ ] **Step 3: Implement**

`packages/db/src/repositories/draft-lock.repository.ts`:

```ts
import type { PgQueryable } from "@liam-workspace/node-postgres"
import {
  DraftChangedError,
  DraftVersionNotFoundError,
  PublishedVersionMutationError,
} from "./draft-errors.js"

export interface LockedDraft {
  versionId: string
  testId: string
  version: number
  revision: number
  title: string
}

/**
 * Takes the draft's row lock (the same one publication takes), then compares
 * the revision the caller read. Whoever gets the lock first wins; the loser
 * re-reads under the lock and sees the winner's revision. `revision` undefined
 * skips the comparison (operator scripts only; the HTTP layer always sends one).
 */
export async function lockDraft(
  tx: PgQueryable,
  versionId: string,
  revision: number | undefined,
): Promise<LockedDraft> {
  const { rows } = await tx.query<{
    test_id: string
    version: number
    revision: number
    title: string
    published_at: Date | null
  }>(
    `SELECT test_id, version, revision, title, published_at
       FROM test_version WHERE id = $1 FOR UPDATE`,
    [versionId],
  )

  if (rows.length === 0) {
    throw new DraftVersionNotFoundError(versionId)
  }

  const [row] = rows

  if (row.published_at !== null) {
    throw new PublishedVersionMutationError(versionId)
  }

  if (revision !== undefined && row.revision !== revision) {
    throw new DraftChangedError(row.revision)
  }

  return {
    versionId,
    testId: row.test_id,
    version: row.version,
    revision: row.revision,
    title: row.title,
  }
}

/** One change = one revision. The draft duration is always the sum of its sections. */
export async function bumpDraft(
  tx: PgQueryable,
  versionId: string,
): Promise<number> {
  const { rows } = await tx.query<{ revision: number; test_id: string }>(
    `UPDATE test_version
        SET revision = revision + 1,
            duration_seconds = COALESCE(
              (SELECT sum(duration_seconds) FROM test_section WHERE test_version_id = $1), 0)
      WHERE id = $1
      RETURNING revision, test_id`,
    [versionId],
  )

  await tx.query(`UPDATE test SET updated_at = now() WHERE id = $1`, [rows[0].test_id])

  return rows[0].revision
}
```

`packages/db/src/repositories/version-detail.repository.ts`:

```ts
import type { PgQueryable } from "@liam-workspace/node-postgres"
import type {
  ContentBlock,
  Figure,
  QuizLevel,
  StimulusType,
  VersionChoice,
  VersionDetail,
  VersionGroup,
  VersionQuestion,
  VersionSection,
} from "@pp/common"

interface HeadRow {
  id: string
  test_id: string
  slug: string
  version: number
  revision: number
  published: boolean
  title: string
  level: QuizLevel | null
  duration_seconds: number
}

/** Every row of one version, with ids, in display order. Admin only: it carries the answer key. */
export async function loadVersionDetail(
  db: PgQueryable,
  versionId: string,
): Promise<VersionDetail | null> {
  const head = await db.query<HeadRow>(
    `SELECT tv.id, tv.test_id, t.slug, tv.version, tv.revision,
            (tv.published_at IS NOT NULL) AS published, tv.title,
            tv.level::text AS level, tv.duration_seconds
       FROM test_version tv JOIN test t ON t.id = tv.test_id WHERE tv.id = $1`,
    [versionId],
  )

  if (head.rows.length === 0) {
    return null
  }

  const [sections, instructions, groups, questions, choices, tags] =
    await Promise.all([
      db.query<{
        id: string; ordinal: number; title: string; type: VersionSection["type"]
        duration_seconds: number; navigation: VersionSection["navigation"]
        allow_answer_change: boolean; default_max_plays: number | null
        default_allow_pause: boolean | null; default_allow_seek: boolean | null
      }>(
        `SELECT id, ordinal, title, type::text AS type, duration_seconds,
                navigation::text AS navigation, allow_answer_change,
                default_max_plays, default_allow_pause, default_allow_seek
           FROM test_section WHERE test_version_id = $1 ORDER BY ordinal`,
        [versionId],
      ),
      db.query<{ test_section_id: string; text: string }>(
        `SELECT si.test_section_id, si.text
           FROM section_instruction si JOIN test_section ts ON ts.id = si.test_section_id
          WHERE ts.test_version_id = $1 ORDER BY si.test_section_id, si.ordinal`,
        [versionId],
      ),
      db.query<{
        id: string; test_section_id: string; ordinal: number; st_id: string | null
        st_type: StimulusType
        title: string | null; body_text: string | null; filename: string | null
        media_kind: "audio" | "image" | null; image_svg: string | null
        max_plays: number | null; allow_pause: boolean | null; allow_seek: boolean | null
      }>(
        `SELECT g.id, g.test_section_id, g.ordinal, st.id AS st_id, st.type::text AS st_type,
                st.title, st.body_text, ma.filename, ma.kind::text AS media_kind,
                st.image_svg, st.max_plays, st.allow_pause, st.allow_seek
           FROM question_group g
      LEFT JOIN stimulus st    ON st.id = g.stimulus_id
      LEFT JOIN media_asset ma ON ma.id = st.media_asset_id
          WHERE g.test_version_id = $1 ORDER BY g.ordinal`,
        [versionId],
      ),
      db.query<{
        id: string; question_group_id: string; question_key: string; ordinal: number
        prompt: string; prompt_blocks: ContentBlock[] | null; type: VersionQuestion["type"]
        points: number; figure: Figure | null; solution_blocks: ContentBlock[] | null
        locked: boolean
      }>(
        `SELECT q.id, q.question_group_id, q.question_key, q.ordinal, q.prompt,
                q.prompt_blocks, q.type::text AS type, q.points, q.figure,
                qm.solution_blocks, (qm.question_id IS NOT NULL) AS locked
           FROM question q LEFT JOIN question_math qm ON qm.question_id = q.id
          WHERE q.test_version_id = $1 ORDER BY q.ordinal`,
        [versionId],
      ),
      db.query<{
        id: string; question_id: string; label: string; label_blocks: ContentBlock[] | null
        is_correct: boolean; image_svg: string | null
      }>(
        `SELECT c.id, c.question_id, c.label, c.label_blocks, c.is_correct, c.image_svg
           FROM choice c JOIN question q ON q.id = c.question_id
          WHERE q.test_version_id = $1 ORDER BY c.question_id, c.ordinal`,
        [versionId],
      ),
      db.query<{ question_id: string; tag: string }>(
        `SELECT qt.question_id, qt.tag
           FROM question_tag qt JOIN question q ON q.id = qt.question_id
          WHERE q.test_version_id = $1 ORDER BY qt.question_id, qt.ordinal`,
        [versionId],
      ),
    ])

  const choicesBy = new Map<string, VersionChoice[]>()

  for (const c of choices.rows) {
    const list = choicesBy.get(c.question_id) ?? []

    list.push({
      id: c.id, label: c.label, labelBlocks: c.label_blocks,
      isCorrect: c.is_correct, imageSvg: c.image_svg,
    })
    choicesBy.set(c.question_id, list)
  }

  const tagsBy = new Map<string, string[]>()

  for (const t of tags.rows) {
    tagsBy.set(t.question_id, [...(tagsBy.get(t.question_id) ?? []), t.tag])
  }

  const questionsBy = new Map<string, VersionQuestion[]>()

  for (const q of questions.rows) {
    const list = questionsBy.get(q.question_group_id) ?? []

    list.push({
      id: q.id, questionKey: q.question_key, ordinal: q.ordinal, prompt: q.prompt,
      promptBlocks: q.prompt_blocks, type: q.type, points: q.points,
      tags: tagsBy.get(q.id) ?? [], figure: q.figure, locked: q.locked,
      solutionBlocks: q.solution_blocks, choices: choicesBy.get(q.id) ?? [],
    })
    questionsBy.set(q.question_group_id, list)
  }

  const groupsBy = new Map<string, VersionGroup[]>()

  for (const g of groups.rows) {
    const list = groupsBy.get(g.test_section_id) ?? []

    list.push({
      id: g.id,
      ordinal: g.ordinal,
      stimulus: g.st_id
        ? {
            id: g.st_id, type: g.st_type, title: g.title, bodyText: g.body_text,
            mediaFilename: g.filename, mediaKind: g.media_kind, imageSvg: g.image_svg,
            maxPlays: g.max_plays, allowPause: g.allow_pause, allowSeek: g.allow_seek,
          }
        : null,
      questions: questionsBy.get(g.id) ?? [],
    })
    groupsBy.set(g.test_section_id, list)
  }

  const [h] = head.rows

  return {
    versionId: h.id, testId: h.test_id, slug: h.slug, version: h.version,
    revision: h.revision, published: h.published, title: h.title, level: h.level,
    durationSeconds: h.duration_seconds,
    sections: sections.rows.map((s) => ({
      id: s.id, ordinal: s.ordinal, title: s.title, type: s.type,
      durationSeconds: s.duration_seconds, navigation: s.navigation,
      allowAnswerChange: s.allow_answer_change,
      playback:
        s.default_allow_pause === null || s.default_allow_seek === null
          ? null
          : { maxPlays: s.default_max_plays, allowPause: s.default_allow_pause, allowSeek: s.default_allow_seek },
      instructions: instructions.rows.filter((i) => i.test_section_id === s.id).map((i) => i.text),
      groups: groupsBy.get(s.id) ?? [],
    })),
  }
}
```

`packages/db/src/admin.ts`: add `import { loadVersionDetail } from "./repositories/version-detail.repository.js"` and `import { bumpDraft, lockDraft } from "./repositories/draft-lock.repository.js"` and export `loadVersionDetail`, `lockDraft`, `bumpDraft`.

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/db && npx vitest run test/quiz-lifecycle.test.ts`
Expected: PASS. If the race test shows two winners the lock is not held: confirm `FOR UPDATE` is in the `lockDraft` SELECT.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src packages/db/test/helpers/authoring.ts packages/db/test/quiz-lifecycle.test.ts
git commit -m "feat(db): draft lock with revision check and the full version read"
```

---

### Task 7: Create, archive, unarchive, delete a draft, delete a never-published quiz

**Files:**
- Create: `packages/db/src/repositories/quiz-lifecycle.repository.ts`
- Modify: `packages/db/src/admin.ts`
- Test: `packages/db/test/quiz-lifecycle.test.ts` (append)

**Interfaces:**
- Consumes: `insertAdminAudit`, `AuditActor` (Phase 1, `./admin-audit.repository.js`), `lockDraft` (Task 6), errors (Task 5), `QuizLevel`.
- Produces (all `(pool: pg.Pool, input)`, each in one transaction with its audit row):
  - `createQuiz({ title, slug, level, actor }): Promise<{ testId; versionId; version: 1; revision: 1; slug }>`; `SlugTakenError`. Audit `test_created` on resource `test`.
  - `setQuizArchived({ testId, archived, actor }): Promise<{ testId; archived: boolean; archivedAt: Date | null }>`; idempotent; `QuizNotFoundError`. Audit `test_archived` / `test_unarchived`.
  - `deleteDraft({ testId, revision, actor }): Promise<{ testId; deletedVersion: number; releasedCandidates: number }>`; `QuizNotFoundError`, `DraftVersionNotFoundError`, `DraftChangedError`, `OnlyVersionError` (no published version). Audit `draft_deleted`.
  - `deleteNeverPublishedQuiz({ testId, actor }): Promise<{ testId; releasedCandidates: number }>`; `QuizNotFoundError`, `QuizPublishedError`. Audit `test_deleted`.
  - `removeVersionRows(tx, versionId): Promise<number>` (rows of one draft version removed in dependency order; returns released candidates).

- [ ] **Step 1: Write the failing test.** Append to `packages/db/test/quiz-lifecycle.test.ts` (extend the imports with `createQuiz`, `deleteDraft`, `deleteNeverPublishedQuiz`, `setQuizArchived`, `DraftExistsError`, `OnlyVersionError`, `QuizNotFoundError`, `QuizPublishedError`, `SlugTakenError`, `DraftChangedError` from `../src/admin.js`, and `ACTOR`, `audits` from the helper; add `import type pg from "pg"`):

```ts
async function candidateFor(pool: pg.Pool, versionId: string): Promise<string> {
  const request = await pool.query<{ id: string }>(
    `INSERT INTO ai_generation_request (parameters, provider, model, prompt_template_version, seed)
     VALUES ('{}', 'p', 'm', 'v1', 's') RETURNING id`,
  )
  const result = await pool.query<{ id: string }>(
    `INSERT INTO ai_generation_candidate (request_id, canonical_spec, content_hash, test_version_id)
     VALUES ($1, '{}', $2, $3) RETURNING id`,
    [request.rows[0].id, `hash-${versionId}`, versionId],
  )

  return result.rows[0].id
}

describe("create, archive, delete", () => {
  it("creates an empty draft at revision 1 with duration 0, and audits it", async () => {
    await withDatabase(async (pool) => {
      const made = await createQuiz(pool, { title: "New quiz", slug: "new-quiz", level: "primary-step-2", actor: ACTOR })

      expect(made).toMatchObject({ slug: "new-quiz", version: 1, revision: 1 })

      const { rows } = await pool.query(
        `SELECT tv.title, tv.level::text AS level, tv.duration_seconds, tv.published_at FROM test_version tv WHERE tv.id = $1`,
        [made.versionId],
      )
      expect(rows[0]).toEqual({ title: "New quiz", level: "primary-step-2", duration_seconds: 0, published_at: null })
      expect(await audits(pool)).toEqual([
        expect.objectContaining({
          action: "test_created",
          resource_type: "test",
          resource_id: made.testId,
          admin_subject: ACTOR.subject,
          metadata: { versionId: made.versionId, slug: "new-quiz", title: "New quiz", clientId: ACTOR.clientId },
        }),
      ])

      await expect(
        createQuiz(pool, { title: "Again", slug: "new-quiz", level: null, actor: ACTOR }),
      ).rejects.toBeInstanceOf(SlugTakenError)
      expect((await audits(pool)).length).toBe(1)
    })
  }, 120_000)

  it("an empty draft cannot be imported into: draft_exists", async () => {
    await withDatabase(async (pool) => {
      await createQuiz(pool, { title: "Q", slug: "q-one", level: null, actor: ACTOR })

      await expect(importDraft(pool, simpleDoc("q-one"))).rejects.toBeInstanceOf(DraftExistsError)
    })
  }, 120_000)

  it("archives and unarchives idempotently, keeping the first archive time", async () => {
    await withDatabase(async (pool) => {
      const { testId } = await importDraft(pool)
      const first = await setQuizArchived(pool, { testId, archived: true, actor: ACTOR })
      const second = await setQuizArchived(pool, { testId, archived: true, actor: ACTOR })

      expect(first.archived).toBe(true)
      expect(second.archivedAt).toEqual(first.archivedAt)
      expect(await setQuizArchived(pool, { testId, archived: false, actor: ACTOR })).toEqual({ testId, archived: false, archivedAt: null })
      expect((await audits(pool)).map((a) => a.action)).toEqual(["test_archived", "test_archived", "test_unarchived"])
      await expect(
        setQuizArchived(pool, { testId: "00000000-0000-4000-8000-000000000000", archived: true, actor: ACTOR }),
      ).rejects.toBeInstanceOf(QuizNotFoundError)
    })
  }, 120_000)

  it("deletes a never-published quiz, its draft and every row beneath it, and frees its math candidates", async () => {
    await withDatabase(async (pool) => {
      const { testId, versionId } = await importDraft(pool)
      const candidateId = await candidateFor(pool, versionId)
      const { questionIds } = await idsOf(pool, versionId)

      await pool.query(
        `INSERT INTO question_math (question_id, canonical_spec, answer_spec, solution_blocks, verification_version, content_hash)
         VALUES ($1, '{}', '{}', '[]', 'v1', 'h')`,
        [questionIds[0]],
      )

      expect(await deleteNeverPublishedQuiz(pool, { testId, actor: ACTOR })).toEqual({ testId, releasedCandidates: 1 })

      for (const table of ["test", "test_version", "test_section", "question_group", "stimulus", "question", "choice", "question_tag", "question_math", "section_instruction"]) {
        expect((await pool.query(`SELECT 1 FROM ${table}`)).rowCount, table).toBe(0)
      }
      const cand = await pool.query(`SELECT test_version_id FROM ai_generation_candidate WHERE id = $1`, [candidateId])
      expect(cand.rows[0].test_version_id).toBeNull()
      expect(await audits(pool)).toEqual([
        expect.objectContaining({ action: "test_deleted", resource_id: testId, metadata: expect.objectContaining({ releasedCandidates: 1 }) }),
      ])
    })
  }, 120_000)

  it("refuses to delete a quiz that was ever published", async () => {
    await withDatabase(async (pool) => {
      const { testId } = await importDraft(pool)

      await publish(pool, testId)
      await expect(deleteNeverPublishedQuiz(pool, { testId, actor: ACTOR })).rejects.toBeInstanceOf(QuizPublishedError)
      expect((await pool.query(`SELECT 1 FROM test`)).rowCount).toBe(1)
    })
  }, 120_000)

  it("deletes a draft only beside a published version, at the right revision", async () => {
    await withDatabase(async (pool) => {
      const only = await importDraft(pool)

      await expect(deleteDraft(pool, { testId: only.testId, revision: 1, actor: ACTOR })).rejects.toBeInstanceOf(OnlyVersionError)
      expect((await pool.query(`SELECT 1 FROM test_version`)).rowCount).toBe(1)

      await publish(pool, only.testId)
      await expect(deleteDraft(pool, { testId: only.testId, revision: 1, actor: ACTOR })).rejects.toBeInstanceOf(DraftVersionNotFoundError)
    })
  }, 120_000)
})
```

(Add `DraftVersionNotFoundError` to the import list. The delete-a-revised-draft case is in Task 8.)

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/quiz-lifecycle.test.ts`
Expected: FAIL (`createQuiz` is not exported from `../src/admin.js`).

- [ ] **Step 3: Implement** `packages/db/src/repositories/quiz-lifecycle.repository.ts`

```ts
import { withTransaction, type PgQueryable } from "@liam-workspace/node-postgres"
import type { QuizLevel } from "@pp/common"
import type pg from "pg"
import { insertAdminAudit, type AuditActor } from "./admin-audit.repository.js"
import { lockDraft } from "./draft-lock.repository.js"
import {
  DraftVersionNotFoundError,
  OnlyVersionError,
  QuizNotFoundError,
  QuizPublishedError,
  SlugTakenError,
} from "./draft-errors.js"

export function createQuiz(
  pool: pg.Pool,
  input: { title: string; slug: string; level: QuizLevel | null; actor: AuditActor },
): Promise<{ testId: string; versionId: string; version: 1; revision: 1; slug: string }> {
  return withTransaction(pool, async (tx) => {
    const test = await tx.query<{ id: string }>(
      `INSERT INTO test (slug) VALUES ($1) ON CONFLICT (slug) DO NOTHING RETURNING id`,
      [input.slug],
    )

    if (test.rows.length === 0) {
      throw new SlugTakenError(input.slug)
    }

    const testId = test.rows[0].id
    const version = await tx.query<{ id: string }>(
      `INSERT INTO test_version (test_id, version, title, level, duration_seconds)
       VALUES ($1, 1, $2, $3, 0) RETURNING id`,
      [testId, input.title, input.level],
    )
    const versionId = version.rows[0].id

    await insertAdminAudit(tx, input.actor, {
      action: "test_created",
      resourceType: "test",
      resourceId: testId,
      metadata: { versionId, slug: input.slug, title: input.title },
    })

    return { testId, versionId, version: 1 as const, revision: 1 as const, slug: input.slug }
  })
}

export function setQuizArchived(
  pool: pg.Pool,
  input: { testId: string; archived: boolean; actor: AuditActor },
): Promise<{ testId: string; archived: boolean; archivedAt: Date | null }> {
  return withTransaction(pool, async (tx) => {
    const { rows } = await tx.query<{ archived_at: Date | null }>(
      `UPDATE test
          SET archived_at = CASE WHEN $2::boolean THEN COALESCE(archived_at, now()) ELSE NULL END,
              updated_at = now()
        WHERE id = $1 RETURNING archived_at`,
      [input.testId, input.archived],
    )

    if (rows.length === 0) {
      throw new QuizNotFoundError(input.testId)
    }

    await insertAdminAudit(tx, input.actor, {
      action: input.archived ? "test_archived" : "test_unarchived",
      resourceType: "test",
      resourceId: input.testId,
    })

    return { testId: input.testId, archived: input.archived, archivedAt: rows[0].archived_at }
  })
}

/**
 * Removes one DRAFT version and everything beneath it, children first. The
 * schema cascades most of this, but `question_group -> stimulus` is RESTRICT and
 * a cascade removes both in an unspecified order, so each table is cleared in an
 * explicit order. Math candidates that point at the version are released (their
 * `test_version_id` goes back to NULL) so they can be imported again.
 */
export async function removeVersionRows(
  tx: PgQueryable,
  versionId: string,
): Promise<number> {
  const released = await tx.query(
    `UPDATE ai_generation_candidate SET test_version_id = NULL, updated_at = now()
      WHERE test_version_id = $1`,
    [versionId],
  )

  await tx.query(`DELETE FROM question WHERE test_version_id = $1`, [versionId])
  await tx.query(`DELETE FROM question_group WHERE test_version_id = $1`, [versionId])
  await tx.query(`DELETE FROM stimulus WHERE test_version_id = $1`, [versionId])
  await tx.query(`DELETE FROM test_section WHERE test_version_id = $1`, [versionId])
  await tx.query(`DELETE FROM test_version WHERE id = $1`, [versionId])

  return released.rowCount ?? 0
}

export function deleteDraft(
  pool: pg.Pool,
  input: { testId: string; revision: number; actor: AuditActor },
): Promise<{ testId: string; deletedVersion: number; releasedCandidates: number }> {
  return withTransaction(pool, async (tx) => {
    const test = await tx.query(`SELECT 1 FROM test WHERE id = $1 FOR UPDATE`, [input.testId])

    if (test.rows.length === 0) {
      throw new QuizNotFoundError(input.testId)
    }

    const versions = await tx.query<{ id: string; published_at: Date | null }>(
      `SELECT id, published_at FROM test_version WHERE test_id = $1`,
      [input.testId],
    )
    const draft = versions.rows.find((v) => v.published_at === null)

    if (!draft) {
      throw new DraftVersionNotFoundError(input.testId)
    }

    if (!versions.rows.some((v) => v.published_at !== null)) {
      throw new OnlyVersionError(input.testId)
    }

    const locked = await lockDraft(tx, draft.id, input.revision)
    const releasedCandidates = await removeVersionRows(tx, draft.id)

    await tx.query(`UPDATE test SET updated_at = now() WHERE id = $1`, [input.testId])
    await insertAdminAudit(tx, input.actor, {
      action: "draft_deleted",
      resourceType: "test",
      resourceId: input.testId,
      metadata: { version: locked.version, title: locked.title, releasedCandidates },
    })

    return { testId: input.testId, deletedVersion: locked.version, releasedCandidates }
  })
}

export function deleteNeverPublishedQuiz(
  pool: pg.Pool,
  input: { testId: string; actor: AuditActor },
): Promise<{ testId: string; releasedCandidates: number }> {
  return withTransaction(pool, async (tx) => {
    const test = await tx.query<{ slug: string }>(
      `SELECT slug FROM test WHERE id = $1 FOR UPDATE`,
      [input.testId],
    )

    if (test.rows.length === 0) {
      throw new QuizNotFoundError(input.testId)
    }

    const versions = await tx.query<{ id: string; published_at: Date | null; title: string }>(
      `SELECT id, published_at, title FROM test_version WHERE test_id = $1`,
      [input.testId],
    )

    if (versions.rows.some((v) => v.published_at !== null)) {
      throw new QuizPublishedError(input.testId)
    }

    let releasedCandidates = 0

    for (const version of versions.rows) {
      // Each draft is cleared before the next; one per quiz in practice.
      // eslint-disable-next-line no-await-in-loop
      releasedCandidates += await removeVersionRows(tx, version.id)
    }

    await tx.query(`DELETE FROM test WHERE id = $1`, [input.testId])
    await insertAdminAudit(tx, input.actor, {
      action: "test_deleted",
      resourceType: "test",
      resourceId: input.testId,
      metadata: { slug: test.rows[0].slug, title: versions.rows[0]?.title ?? null, releasedCandidates },
    })

    return { testId: input.testId, releasedCandidates }
  })
}
```

`packages/db/src/admin.ts`: import and export `createQuiz`, `setQuizArchived`, `deleteDraft`, `deleteNeverPublishedQuiz` from `./repositories/quiz-lifecycle.repository.js`.

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/db && npx vitest run test/quiz-lifecycle.test.ts`
Expected: PASS. A `violates foreign key constraint` while deleting means a table in the deletion order was missed: the message names it.

- [ ] **Step 5: Commit**

```bash
git add packages/db/src packages/db/test/quiz-lifecycle.test.ts
git commit -m "feat(db): create, archive, delete-draft and delete-never-published quiz with audit"
```

---

### Task 8: Revise a quiz by cloning the published version in the database

**Files:**
- Modify: `packages/db/src/repositories/quiz-lifecycle.repository.ts`, `packages/db/src/admin.ts`
- Test: `packages/db/test/quiz-lifecycle.test.ts` (append)

**Interfaces:**
- Consumes: Task 7 module, `insertAdminAudit`.
- Produces: `reviseQuiz(pool: pg.Pool, input: { testId: string; actor: AuditActor }): Promise<{ testId: string; versionId: string; version: number; revision: 1 }>`; errors `QuizNotFoundError`, `NoPublishedVersionError` (never published), `DraftExistsError` (a draft is already open). Audit `draft_revised` with `{ fromVersionId, version }`.

- [ ] **Step 1: Write the failing test.** Append (extend imports with `reviseQuiz`, `NoPublishedVersionError`, `loadVersionDetail` already imported):

```ts
describe("revise by cloning", () => {
  async function publishedWithSolution(pool: pg.Pool) {
    const doc = simpleDoc(undefined, 2)
    const { testId, versionId } = await importDraft(pool, doc)
    const { questionIds } = await idsOf(pool, versionId)
    const solution = '[{"kind":"text","value":"Because"}]'

    await pool.query(`UPDATE question SET figure = '{"kind":"rect","w":8,"h":5}' WHERE id = $1`, [questionIds[1]])
    await pool.query(
      `INSERT INTO question_math (question_id, canonical_spec, answer_spec, solution_blocks, verification_version, content_hash, after_test_solution_hash)
       SELECT q.id, '{"a":1}', '{}', $2::jsonb, 'v1', 'h', math_question_solution_hash(q, $2::jsonb)
         FROM question q WHERE q.id = $1`,
      [questionIds[0], solution],
    )
    await publish(pool, testId)

    return { testId, versionId, questionIds }
  }

  it("copies every row, keeps question keys and worked solutions, and leaves the published version alone", async () => {
    await withDatabase(async (pool) => {
      const old = await publishedWithSolution(pool)
      const before = await loadVersionDetail(pool, old.versionId)
      const revised = await reviseQuiz(pool, { testId: old.testId, actor: ACTOR })

      expect(revised).toMatchObject({ testId: old.testId, version: 2, revision: 1 })

      const after = await loadVersionDetail(pool, revised.versionId)

      expect(after).toMatchObject({ published: false, revision: 1, title: before!.title, level: before!.level, durationSeconds: before!.durationSeconds })
      const strip = (d: typeof before) =>
        d!.sections.map((s) => ({
          ...s, id: undefined,
          groups: s.groups.map((g) => ({
            ...g, id: undefined, stimulus: g.stimulus && { ...g.stimulus, id: undefined },
            questions: g.questions.map((q) => ({ ...q, id: undefined, choices: q.choices.map((c) => ({ ...c, id: undefined })) })),
          })),
        }))

      expect(strip(after)).toEqual(strip(before))
      expect(after!.sections[0].groups[0].questions.map((q) => q.id)).not.toContain(old.questionIds[0])
      expect(after!.sections[0].groups[0].questions[0]).toMatchObject({ locked: true, questionKey: "q1" })
      expect(after!.sections[0].groups[0].questions[1].figure).toEqual({ kind: "rect", w: 8, h: 5 })

      const hash = await pool.query<{ ok: boolean }>(
        `SELECT math_question_solution_hash(q, qm.solution_blocks) = qm.after_test_solution_hash AS ok
           FROM question_math qm JOIN question q ON q.id = qm.question_id WHERE q.test_version_id = $1`,
        [revised.versionId],
      )
      expect(hash.rows).toEqual([{ ok: true }])

      await expect(
        pool.query(`UPDATE question SET prompt = 'changed' WHERE id = $1`, [old.questionIds[0]]),
      ).rejects.toThrow(/immutable/)
      expect((await pool.query(`SELECT current_version_id FROM test WHERE id = $1`, [old.testId])).rows[0].current_version_id).toBe(old.versionId)
      expect((await audits(pool)).at(-1)).toMatchObject({ action: "draft_revised", metadata: { fromVersionId: old.versionId, version: 2, clientId: ACTOR.clientId } })
    })
  }, 120_000)

  it("a second revise is draft_exists, a never-published quiz is no_published_version", async () => {
    await withDatabase(async (pool) => {
      const old = await publishedWithSolution(pool)

      await reviseQuiz(pool, { testId: old.testId, actor: ACTOR })
      await expect(reviseQuiz(pool, { testId: old.testId, actor: ACTOR })).rejects.toBeInstanceOf(DraftExistsError)

      const fresh = await importDraft(pool)

      await expect(reviseQuiz(pool, { testId: fresh.testId, actor: ACTOR })).rejects.toBeInstanceOf(NoPublishedVersionError)
      await expect(
        reviseQuiz(pool, { testId: "00000000-0000-4000-8000-000000000000", actor: ACTOR }),
      ).rejects.toBeInstanceOf(QuizNotFoundError)
    })
  }, 120_000)

  it("deleting the revised draft releases its candidates and keeps the published version", async () => {
    await withDatabase(async (pool) => {
      const old = await publishedWithSolution(pool)
      const revised = await reviseQuiz(pool, { testId: old.testId, actor: ACTOR })
      const candidateId = await candidateFor(pool, revised.versionId)

      await expect(deleteDraft(pool, { testId: old.testId, revision: 5, actor: ACTOR })).rejects.toBeInstanceOf(DraftChangedError)
      expect(await deleteDraft(pool, { testId: old.testId, revision: 1, actor: ACTOR })).toEqual({
        testId: old.testId, deletedVersion: 2, releasedCandidates: 1,
      })
      expect((await pool.query(`SELECT version FROM test_version WHERE test_id = $1`, [old.testId])).rows).toEqual([{ version: 1 }])
      expect((await pool.query(`SELECT test_version_id FROM ai_generation_candidate WHERE id = $1`, [candidateId])).rows[0].test_version_id).toBeNull()
      expect((await loadVersionDetail(pool, old.versionId))?.sections[0].groups[0].questions).toHaveLength(2)
    })
  }, 120_000)
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd packages/db && npx vitest run test/quiz-lifecycle.test.ts`
Expected: FAIL (`reviseQuiz` is not exported).

- [ ] **Step 3: Implement.** Add to `quiz-lifecycle.repository.ts` (add `DraftExistsError` and `NoPublishedVersionError` to the `./draft-errors.js` import):

```ts
/**
 * Clones one version's rows into another, in SQL, through a map from old ids to
 * new ids. Everything is copied by column (so a column added later must be added
 * here): sections, instructions, stimuli, groups, questions with the SAME
 * `question_key`, choices, tags and `question_math` (worked solutions). The
 * `after_test_solution_hash` stays valid because it hashes content, not ids.
 */
const CLONE_SQL: readonly string[] = [
  `CREATE TEMP TABLE clone_map (kind text NOT NULL, old_id uuid NOT NULL, new_id uuid NOT NULL) ON COMMIT DROP`,
  `INSERT INTO clone_map SELECT 'section', id, gen_random_uuid() FROM test_section WHERE test_version_id = $1`,
  `INSERT INTO clone_map SELECT 'stimulus', id, gen_random_uuid() FROM stimulus WHERE test_version_id = $1`,
  `INSERT INTO clone_map SELECT 'group', id, gen_random_uuid() FROM question_group WHERE test_version_id = $1`,
  `INSERT INTO clone_map SELECT 'question', id, gen_random_uuid() FROM question WHERE test_version_id = $1`,
  `INSERT INTO test_section (id, test_version_id, ordinal, title, type, duration_seconds, navigation,
                            allow_answer_change, default_max_plays, default_allow_pause, default_allow_seek)
   SELECT m.new_id, $2::uuid, s.ordinal, s.title, s.type, s.duration_seconds, s.navigation,
          s.allow_answer_change, s.default_max_plays, s.default_allow_pause, s.default_allow_seek
     FROM test_section s JOIN clone_map m ON m.kind = 'section' AND m.old_id = s.id
    WHERE s.test_version_id = $1`,
  `INSERT INTO section_instruction (test_section_id, ordinal, text)
   SELECT m.new_id, i.ordinal, i.text
     FROM section_instruction i JOIN clone_map m ON m.kind = 'section' AND m.old_id = i.test_section_id`,
  `INSERT INTO stimulus (id, test_version_id, type, title, body_text, media_asset_id, image_svg,
                         max_plays, allow_pause, allow_seek)
   SELECT m.new_id, $2::uuid, st.type, st.title, st.body_text, st.media_asset_id, st.image_svg,
          st.max_plays, st.allow_pause, st.allow_seek
     FROM stimulus st JOIN clone_map m ON m.kind = 'stimulus' AND m.old_id = st.id
    WHERE st.test_version_id = $1`,
  `INSERT INTO question_group (id, test_version_id, test_section_id, stimulus_id, ordinal)
   SELECT gm.new_id, $2::uuid, sm.new_id, stm.new_id, g.ordinal
     FROM question_group g
     JOIN clone_map gm ON gm.kind = 'group' AND gm.old_id = g.id
     JOIN clone_map sm ON sm.kind = 'section' AND sm.old_id = g.test_section_id
LEFT JOIN clone_map stm ON stm.kind = 'stimulus' AND stm.old_id = g.stimulus_id
    WHERE g.test_version_id = $1`,
  `INSERT INTO question (id, test_version_id, question_group_id, question_key, ordinal, prompt,
                         type, points, prompt_blocks, figure)
   SELECT qm.new_id, $2::uuid, gm.new_id, q.question_key, q.ordinal, q.prompt, q.type, q.points,
          q.prompt_blocks, q.figure
     FROM question q
     JOIN clone_map qm ON qm.kind = 'question' AND qm.old_id = q.id
     JOIN clone_map gm ON gm.kind = 'group' AND gm.old_id = q.question_group_id
    WHERE q.test_version_id = $1`,
  `INSERT INTO choice (question_id, ordinal, label, is_correct, image_svg, label_blocks)
   SELECT m.new_id, c.ordinal, c.label, c.is_correct, c.image_svg, c.label_blocks
     FROM choice c JOIN clone_map m ON m.kind = 'question' AND m.old_id = c.question_id`,
  `INSERT INTO question_tag (question_id, ordinal, tag)
   SELECT m.new_id, t.ordinal, t.tag
     FROM question_tag t JOIN clone_map m ON m.kind = 'question' AND m.old_id = t.question_id`,
  `INSERT INTO question_math (question_id, source_candidate_id, canonical_spec, answer_spec,
                             solution_blocks, after_test_solution_hash, verification_version, content_hash)
   SELECT m.new_id, qm.source_candidate_id, qm.canonical_spec, qm.answer_spec,
          qm.solution_blocks, qm.after_test_solution_hash, qm.verification_version, qm.content_hash
     FROM question_math qm JOIN clone_map m ON m.kind = 'question' AND m.old_id = qm.question_id`,
]

export function reviseQuiz(
  pool: pg.Pool,
  input: { testId: string; actor: AuditActor },
): Promise<{ testId: string; versionId: string; version: number; revision: 1 }> {
  return withTransaction(pool, async (tx) => {
    const test = await tx.query<{ current_version_id: string | null }>(
      `SELECT current_version_id FROM test WHERE id = $1 FOR UPDATE`,
      [input.testId],
    )

    if (test.rows.length === 0) {
      throw new QuizNotFoundError(input.testId)
    }

    const fromVersionId = test.rows[0].current_version_id

    if (fromVersionId === null) {
      throw new NoPublishedVersionError(input.testId)
    }

    const open = await tx.query(
      `SELECT 1 FROM test_version WHERE test_id = $1 AND published_at IS NULL`,
      [input.testId],
    )

    if (open.rows.length > 0) {
      throw new DraftExistsError(input.testId)
    }

    const created = await tx.query<{ id: string; version: number }>(
      `INSERT INTO test_version (test_id, version, title, level, duration_seconds)
       SELECT test_id, (SELECT max(version) + 1 FROM test_version WHERE test_id = $2),
              title, level, duration_seconds
         FROM test_version WHERE id = $1
       RETURNING id, version`,
      [fromVersionId, input.testId],
    )
    const { id: versionId, version } = created.rows[0]

    for (const statement of CLONE_SQL) {
      // Statements depend on each other (the id map first): strictly in order.
      // eslint-disable-next-line no-await-in-loop
      await tx.query(statement, statement.includes("$2") ? [fromVersionId, versionId] : statement.includes("$1") ? [fromVersionId] : [])
    }

    await tx.query(`UPDATE test SET updated_at = now() WHERE id = $1`, [input.testId])
    await insertAdminAudit(tx, input.actor, {
      action: "draft_revised",
      resourceType: "test_version",
      resourceId: versionId,
      metadata: { testId: input.testId, fromVersionId, version },
    })

    return { testId: input.testId, versionId, version, revision: 1 as const }
  })
}
```

Add `reviseQuiz` to the `admin.ts` exports. (Test expects audit metadata `{ fromVersionId, version, clientId }` via `toMatchObject`, which tolerates the extra `testId`.)

- [ ] **Step 4: Run to verify it passes**

Run: `cd packages/db && npx vitest run test/quiz-lifecycle.test.ts`
Expected: PASS. If the strip-and-compare fails on a column, a column was left out of `CLONE_SQL`: add it (the diff names the field).

- [ ] **Step 5: Commit**

```bash
git add packages/db/src packages/db/test/quiz-lifecycle.test.ts
git commit -m "feat(db): revise a quiz by cloning the published version in the database"
```

---


## Interfaces for later plans (this file's output, used by every later file)

- `@pp/db/admin`: error classes from `draft-errors.ts` (`DraftChangedError(revision)`, `DraftVersionNotFoundError`, `DraftQuestionNotFoundError`, `PublishedVersionMutationError`, `DraftNodeNotFoundError(kind, id)`, `DraftExistsError`, `QuizNotFoundError`, `QuizPublishedError`, `OnlyVersionError`, `NoPublishedVersionError`, `SlugTakenError`, `MathQuestionLockedError`, `QuestionKeyTakenError`, `MediaNotFoundError`, `InvalidOrderError`, `DraftRuleError(violations)`); `lockDraft`, `bumpDraft`, `loadVersionDetail`, `createQuiz`, `setQuizArchived`, `deleteDraft`, `deleteNeverPublishedQuiz`, `reviseQuiz`; `importTestDocument` throws `DraftExistsError`.
- Database: migration 1018 columns and table; the `publication_violation` view now has six columns (`group_id` last); `question.figure` is also in export, runner and review projections.
- Test helpers: `packages/db/test/helpers/authoring.ts` (`ACTOR`, `simpleDoc`, `importDraft`, `idsOf`, `revisionOf`, `audits`, `publish`). `audits()` orders by `created_at`: rows written in one transaction share a timestamp, so compare them as a set.
- Convention every later draft-changing function follows: `withTransaction(pool, async (tx) => { await lockDraft(tx, versionId, revision); ...change rows...; const next = await bumpDraft(tx, versionId); await insertAdminAudit(tx, actor, { ...entry, metadata: { versionId, revision: next } }); return { revision: next } })` (Task 9 wraps the last three lines as `commitChange`).

## Self-review

- Spec coverage here: Create, Revise (clone incl. `question_math` and `figure`, one draft per quiz), Delete draft (only beside a published version), Delete quiz (only if never published; candidates released), Archive/unarchive (database part), `draft_exists` on import, `test_version.revision` and its 409 carrier, migration 1018 in full (figure, geometry, revision, archived_at, duration 0 on drafts only, extended view, ticket table), figures through export, import, runner and review, audit rows in the same transaction.
- Deviations from the spec's data list, all additive: `media_asset.original_name` (so the library shows a readable name), `media_upload_ticket.created_client_id` and `created_at` (audit of an upload made with only the token), a `group_id` column on `publication_violation` (so a violation can name its group).
- Placeholders: none. Names used here (`lockDraft`, `bumpDraft`, `loadVersionDetail`, `reviseQuiz`, `removeVersionRows`) are spelled identically in every later file.
