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
