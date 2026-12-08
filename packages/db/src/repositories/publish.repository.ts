import {
  withTransaction,
  type PgQueryable,
} from "@liam-workspace/node-postgres"
import type pg from "pg"
import { insertAdminAudit, type AuditActor } from "./admin-audit.repository.js"
import { collectViolations, type PublishViolation } from "./draft-validation.repository.js"
import { DraftChangedError } from "./draft-errors.js"

export type { PublishViolation }

/** Thrown when `testId` names nothing, or names a test with no draft outstanding. */
export class DraftNotFoundError extends Error {}

interface DraftRow {
  id: string
  version: number
  test_id: string
  revision: number
}

async function publishInTransaction(
  tx: PgQueryable,
  input: { testId: string; now: Date; actor?: AuditActor; revision?: number },
): Promise<
  | { ok: true; versionId: string; version: number; publishedAt: Date }
  | { ok: false; violations: PublishViolation[] }
> {
  const { rows: draftRows } = await tx.query<DraftRow>(
    `SELECT id, version, test_id, revision FROM test_version
      WHERE test_id = $1 AND published_at IS NULL
      FOR UPDATE`,
    [input.testId],
  )

  if (draftRows.length === 0) {
    throw new DraftNotFoundError(input.testId)
  }

  const [draft] = draftRows

  if (input.revision !== undefined && draft.revision !== input.revision) {
    throw new DraftChangedError(draft.revision)
  }

  const violations = await collectViolations(tx, draft.id)

  if (violations.length > 0) {
    return { ok: false, violations }
  }

  const { rows: publishedRows } = await tx.query<{ published_at: Date }>(
    `UPDATE test_version SET published_at = $2 WHERE id = $1 RETURNING published_at`,
    [draft.id, input.now],
  )

  await tx.query(
    `UPDATE test SET current_version_id = $1, updated_at = $2 WHERE id = $3`,
    [draft.id, input.now, draft.test_id],
  )

  if (input.actor) {
    await insertAdminAudit(tx, input.actor, {
      action: "test_published",
      resourceType: "test_version",
      resourceId: draft.id,
      metadata: { testId: draft.test_id, version: draft.version, revision: draft.revision },
    })
  }

  return {
    ok: true,
    versionId: draft.id,
    version: draft.version,
    publishedAt: publishedRows[0].published_at,
  }
}

/**
 * Marks a test's outstanding draft version published and immutable, after
 * re-verifying the cross-row checks column constraints cannot express.
 * Attempts pin versions, so once this returns `ok: true`, the version's
 * content can never change under a recorded score (migration 1003's
 * immutability triggers refuse every INSERT, UPDATE and DELETE beneath it).
 *
 * Throws `DraftNotFoundError` when `testId` names nothing, or a test with
 * no draft outstanding -- `test_version_one_draft` guarantees at most one,
 * so there is nothing ambiguous about "the" draft once one exists.
 */
export function publishDraftVersion(
  db: PgQueryable,
  input: { testId: string; now: Date; actor?: AuditActor; revision?: number },
): Promise<
  | { ok: true; versionId: string; version: number; publishedAt: Date }
  | { ok: false; violations: PublishViolation[] }
> {
  return withTransaction(db as pg.Pool, (tx) => publishInTransaction(tx, input))
}

/**
 * Resolves `testId` (+ optional version number) to a `test_version.id`, for
 * `GET /admin/tests/{testId}/export`. Omitting `version` resolves to the
 * test's current (published) version, per the contract's "Defaults to the
 * current version." An explicit version number resolves regardless of
 * publication state, so an admin can inspect any version, including a draft
 * that has not been published yet.
 */
export async function resolveVersionId(
  db: PgQueryable,
  input: { testId: string; version?: number },
): Promise<string | null> {
  const { rows } =
    input.version === undefined
      ? await db.query<{ id: string }>(
          `SELECT tv.id
             FROM test t
             JOIN test_version tv ON tv.id = t.current_version_id
            WHERE t.id = $1`,
          [input.testId],
        )
      : await db.query<{ id: string }>(
          `SELECT id FROM test_version WHERE test_id = $1 AND version = $2`,
          [input.testId, input.version],
        )

  if (rows.length === 0) {
    return null
  }

  const [row] = rows

  return row.id
}
