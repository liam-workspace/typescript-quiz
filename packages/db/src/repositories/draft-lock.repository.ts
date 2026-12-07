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
 * skips the comparison (operator scripts only; the HTTP layer always sends one,
 * and question saves require it).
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

  if (rows.length === 0) {
    throw new DraftVersionNotFoundError(versionId)
  }

  await tx.query(`UPDATE test SET updated_at = now() WHERE id = $1`, [rows[0].test_id])

  return rows[0].revision
}
