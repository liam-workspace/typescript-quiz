import { withTransaction, type PgQueryable } from "@liam-workspace/node-postgres"
import type { QuizLevel } from "@pp/common"
import type pg from "pg"
import { insertAdminAudit, type AuditActor } from "./admin-audit.repository.js"
import { lockDraft } from "./draft-lock.repository.js"
import {
  DraftExistsError,
  DraftVersionNotFoundError,
  NoPublishedVersionError,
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
    const current = await tx.query<{ archived_at: Date | null }>(
      `SELECT archived_at FROM test WHERE id = $1 FOR UPDATE`,
      [input.testId],
    )

    if (current.rows.length === 0) {
      throw new QuizNotFoundError(input.testId)
    }

    const [{ archived_at: archivedAt }] = current.rows

    if ((archivedAt !== null) === input.archived) {
      return { testId: input.testId, archived: input.archived, archivedAt }
    }

    const { rows } = await tx.query<{ archived_at: Date | null }>(
      `UPDATE test SET archived_at = CASE WHEN $2::boolean THEN now() ELSE NULL END, updated_at = now()
        WHERE id = $1 RETURNING archived_at`,
      [input.testId, input.archived],
    )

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

// Both deletes take the version rows' locks first and the test row last (the
// order publication uses), so a concurrent publish and a delete cannot deadlock.
// The test row is deliberately not locked until the end for that reason.
export function deleteDraft(
  pool: pg.Pool,
  input: { testId: string; revision: number; actor: AuditActor },
): Promise<{ testId: string; deletedVersion: number; releasedCandidates: number }> {
  return withTransaction(pool, async (tx) => {
    const test = await tx.query(`SELECT 1 FROM test WHERE id = $1`, [input.testId])

    if (test.rows.length === 0) {
      throw new QuizNotFoundError(input.testId)
    }

    const versions = await tx.query<{ id: string; published_at: Date | null }>(
      `SELECT id, published_at FROM test_version WHERE test_id = $1 ORDER BY id FOR UPDATE`,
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
      `SELECT slug FROM test WHERE id = $1`,
      [input.testId],
    )

    if (test.rows.length === 0) {
      throw new QuizNotFoundError(input.testId)
    }

    const versions = await tx.query<{ id: string; published_at: Date | null; title: string }>(
      `SELECT id, published_at, title FROM test_version WHERE test_id = $1 ORDER BY id FOR UPDATE`,
      [input.testId],
    )

    if (versions.rows.some((v) => v.published_at !== null)) {
      throw new QuizPublishedError(input.testId)
    }

    let releasedCandidates = 0

    for (const version of versions.rows) {
      // Sequential on one transaction client; one draft per quiz in practice.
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

/**
 * Clones one version's rows into another, in SQL, through a map from old ids to
 * new ids. Everything is copied by column (so a column added later must be added
 * here): sections, instructions, stimuli, groups, questions with the SAME
 * `question_key`, choices, tags and `question_math` (worked solutions). The
 * `after_test_solution_hash` stays valid because it hashes content, not ids.
 * $1 is the source version id and $2 the new one; `params` says which a step takes.
 */
interface CloneStep {
  readonly sql: string
  readonly params: "none" | "from" | "both"
}

const CLONE_STEPS: readonly CloneStep[] = [
  { sql: `CREATE TEMP TABLE clone_map (kind text NOT NULL, old_id uuid NOT NULL, new_id uuid NOT NULL) ON COMMIT DROP`, params: "none" },
  { sql: `INSERT INTO clone_map SELECT 'section', id, gen_random_uuid() FROM test_section WHERE test_version_id = $1`, params: "from" },
  { sql: `INSERT INTO clone_map SELECT 'stimulus', id, gen_random_uuid() FROM stimulus WHERE test_version_id = $1`, params: "from" },
  { sql: `INSERT INTO clone_map SELECT 'group', id, gen_random_uuid() FROM question_group WHERE test_version_id = $1`, params: "from" },
  { sql: `INSERT INTO clone_map SELECT 'question', id, gen_random_uuid() FROM question WHERE test_version_id = $1`, params: "from" },
  { sql: `INSERT INTO test_section (id, test_version_id, ordinal, title, type, duration_seconds, navigation,
                            allow_answer_change, default_max_plays, default_allow_pause, default_allow_seek)
   SELECT m.new_id, $2::uuid, s.ordinal, s.title, s.type, s.duration_seconds, s.navigation,
          s.allow_answer_change, s.default_max_plays, s.default_allow_pause, s.default_allow_seek
     FROM test_section s JOIN clone_map m ON m.kind = 'section' AND m.old_id = s.id
    WHERE s.test_version_id = $1`, params: "both" },
  { sql: `INSERT INTO section_instruction (test_section_id, ordinal, text)
   SELECT m.new_id, i.ordinal, i.text
     FROM section_instruction i JOIN clone_map m ON m.kind = 'section' AND m.old_id = i.test_section_id`, params: "none" },
  { sql: `INSERT INTO stimulus (id, test_version_id, type, title, body_text, media_asset_id, image_svg,
                         max_plays, allow_pause, allow_seek)
   SELECT m.new_id, $2::uuid, st.type, st.title, st.body_text, st.media_asset_id, st.image_svg,
          st.max_plays, st.allow_pause, st.allow_seek
     FROM stimulus st JOIN clone_map m ON m.kind = 'stimulus' AND m.old_id = st.id
    WHERE st.test_version_id = $1`, params: "both" },
  { sql: `INSERT INTO question_group (id, test_version_id, test_section_id, stimulus_id, ordinal)
   SELECT gm.new_id, $2::uuid, sm.new_id, stm.new_id, g.ordinal
     FROM question_group g
     JOIN clone_map gm ON gm.kind = 'group' AND gm.old_id = g.id
     JOIN clone_map sm ON sm.kind = 'section' AND sm.old_id = g.test_section_id
LEFT JOIN clone_map stm ON stm.kind = 'stimulus' AND stm.old_id = g.stimulus_id
    WHERE g.test_version_id = $1`, params: "both" },
  { sql: `INSERT INTO question (id, test_version_id, question_group_id, question_key, ordinal, prompt,
                         type, points, prompt_blocks, figure)
   SELECT qm.new_id, $2::uuid, gm.new_id, q.question_key, q.ordinal, q.prompt, q.type, q.points,
          q.prompt_blocks, q.figure
     FROM question q
     JOIN clone_map qm ON qm.kind = 'question' AND qm.old_id = q.id
     JOIN clone_map gm ON gm.kind = 'group' AND gm.old_id = q.question_group_id
    WHERE q.test_version_id = $1`, params: "both" },
  { sql: `INSERT INTO choice (question_id, ordinal, label, is_correct, image_svg, label_blocks)
   SELECT m.new_id, c.ordinal, c.label, c.is_correct, c.image_svg, c.label_blocks
     FROM choice c JOIN clone_map m ON m.kind = 'question' AND m.old_id = c.question_id`, params: "none" },
  { sql: `INSERT INTO question_tag (question_id, ordinal, tag)
   SELECT m.new_id, t.ordinal, t.tag
     FROM question_tag t JOIN clone_map m ON m.kind = 'question' AND m.old_id = t.question_id`, params: "none" },
  { sql: `INSERT INTO question_math (question_id, source_candidate_id, canonical_spec, answer_spec,
                             solution_blocks, after_test_solution_hash, verification_version, content_hash)
   SELECT m.new_id, qm.source_candidate_id, qm.canonical_spec, qm.answer_spec,
          qm.solution_blocks, qm.after_test_solution_hash, qm.verification_version, qm.content_hash
     FROM question_math qm JOIN clone_map m ON m.kind = 'question' AND m.old_id = qm.question_id`, params: "none" },
]

/** The two unique indexes a concurrent draft insert can trip. */
function isDraftRace(error: unknown): boolean {
  const { code, constraint } = error as { code?: string; constraint?: string }

  return code === "23505" && (constraint === "test_version_one_draft" || constraint === "test_version_unique_number")
}

function cloneParams(step: CloneStep, fromVersionId: string, versionId: string): string[] {
  if (step.params === "both") {
    return [fromVersionId, versionId]
  }

  return step.params === "from" ? [fromVersionId] : []
}

/**
 * Opens a new draft as a copy of the published version. Lock order is the
 * global one: the version rows first (ORDER BY id), the test row last. Two
 * concurrent revisions queue on the version rows, but the first one's new row
 * is not one they locked, so the second may pass the draft check before the
 * first commits. Its insert then waits and fails on the (test_id, version)
 * unique index or on the one-draft index, whichever Postgres checks first;
 * both mean "a draft appeared" and map to DraftExistsError.
 */
export function reviseQuiz(
  pool: pg.Pool,
  input: { testId: string; actor: AuditActor },
): Promise<{ testId: string; versionId: string; version: number; revision: 1 }> {
  return withTransaction(pool, async (tx) => {
    const exists = await tx.query(`SELECT 1 FROM test WHERE id = $1`, [input.testId])

    if (exists.rows.length === 0) {
      throw new QuizNotFoundError(input.testId)
    }

    const versions = await tx.query<{ published_at: Date | null }>(
      `SELECT published_at FROM test_version WHERE test_id = $1 ORDER BY id FOR UPDATE`,
      [input.testId],
    )

    if (!versions.rows.some((v) => v.published_at !== null)) {
      throw new NoPublishedVersionError(input.testId)
    }

    if (versions.rows.some((v) => v.published_at === null)) {
      throw new DraftExistsError(input.testId)
    }

    const test = await tx.query<{ current_version_id: string | null }>(
      `SELECT current_version_id FROM test WHERE id = $1 FOR UPDATE`,
      [input.testId],
    )
    const fromVersionId = test.rows[0]?.current_version_id ?? null

    if (fromVersionId === null) {
      throw new NoPublishedVersionError(input.testId)
    }

    const created = await tx
      .query<{ id: string; version: number }>(
        `INSERT INTO test_version (test_id, version, title, level, duration_seconds)
         SELECT test_id, (SELECT max(version) + 1 FROM test_version WHERE test_id = $2),
                title, level, duration_seconds
           FROM test_version WHERE id = $1
         RETURNING id, version`,
        [fromVersionId, input.testId],
      )
      .catch((error: unknown) => {
        throw isDraftRace(error) ? new DraftExistsError(input.testId) : error
      })
    const [{ id: versionId, version }] = created.rows

    for (const step of CLONE_STEPS) {
      // Each step reads the id map the previous ones filled: strictly in order.
      // eslint-disable-next-line no-await-in-loop
      await tx.query(step.sql, cloneParams(step, fromVersionId, versionId))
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
