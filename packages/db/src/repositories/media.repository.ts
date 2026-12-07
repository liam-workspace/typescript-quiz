import type { PgQueryable } from "@liam-workspace/node-postgres"
import { insertAdminAudit, type AuditActor } from "./admin-audit.repository.js"

export type MediaKind = "audio" | "image"

export interface MediaAssetRow {
  id: string
  kind: MediaKind
  filename: string
  mimeType: string
  byteSize: number
  checksum: string
  originalName: string | null
}

interface MediaAssetDbRow {
  id: string
  kind: MediaKind
  filename: string
  mime_type: string
  byte_size: string
  checksum: string
  original_name: string | null
}

function toMediaAsset(row: MediaAssetDbRow): MediaAssetRow {
  return {
    id: row.id,
    kind: row.kind,
    filename: row.filename,
    mimeType: row.mime_type,
    // `byte_size` is `bigint`, so node-postgres returns it as a string.
    // Numbers this size never approach MAX_SAFE_INTEGER (`mediaMaxBytes`
    // caps uploads far below it), so a plain `Number(...)` is safe here.
    byteSize: Number(row.byte_size),
    checksum: row.checksum,
    originalName: row.original_name,
  }
}

const COLUMNS = `id, kind, filename, mime_type, byte_size, checksum, original_name`

interface MediaInput {
  kind: MediaKind
  filename: string
  mimeType: string
  byteSize: number
  checksum: string
  originalName?: string | null
}

async function auditUpload(
  db: PgQueryable,
  row: MediaAssetRow,
  actor: AuditActor | undefined,
): Promise<void> {
  if (actor) {
    await insertAdminAudit(db, actor, {
      action: "media_uploaded",
      resourceType: "media_asset",
      resourceId: row.id,
      metadata: {
        filename: row.filename,
        kind: row.kind,
        byteSize: row.byteSize,
      },
    })
  }
}

/**
 * Metadata-only insert. The caller (admin.service.ts) is the one that
 * coordinates a transaction wrapping this call with the file write to
 * `config.mediaRoot` -- that write is filesystem I/O, which does not
 * belong in a repository. Calling with a transactional client (rather
 * than the pool directly) is what lets the caller INSERT, then stream the
 * file, then COMMIT, so a mid-write failure rolls the row back too.
 *
 * `filename` is `UNIQUE` in the schema (`media_asset_filename_key`); a
 * duplicate surfaces here as a `23505` the caller maps to `409`, before
 * any bytes reach disk.
 */
export async function recordMediaAsset(
  db: PgQueryable,
  input: MediaInput,
  actor?: AuditActor,
): Promise<MediaAssetRow> {
  const { rows } = await db.query<MediaAssetDbRow>(
    `INSERT INTO media_asset (kind, filename, mime_type, byte_size, checksum, original_name)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING ${COLUMNS}`,
    [
      input.kind,
      input.filename,
      input.mimeType,
      input.byteSize,
      input.checksum,
      input.originalName ?? null,
    ],
  )
  const row = toMediaAsset(rows[0])

  await auditUpload(db, row, actor)

  return row
}

export class MediaAssetVanishedError extends Error {
  constructor(readonly filename: string) {
    super(`media asset ${filename} conflicted on insert, then disappeared before it could be read`)
  }
}

const OR_EXISTING_ATTEMPTS = 3

/**
 * Same bytes, same content-addressed filename: return what is already stored.
 * The row that caused the conflict can be deleted before the follow-up read,
 * so the insert is retried a bounded number of times, then reported as
 * `MediaAssetVanishedError` rather than a `TypeError` on an empty result.
 */
export async function recordMediaAssetOrExisting(
  db: PgQueryable,
  input: MediaInput,
  actor?: AuditActor,
): Promise<{ row: MediaAssetRow; created: boolean }> {
  for (let attempt = 0; attempt < OR_EXISTING_ATTEMPTS; attempt += 1) {
    // eslint-disable-next-line no-await-in-loop -- each retry depends on the previous attempt's outcome
    const result = await insertOrFind(db, input, actor)

    if (result !== null) {
      return result
    }
  }

  throw new MediaAssetVanishedError(input.filename)
}

async function insertOrFind(
  db: PgQueryable,
  input: MediaInput,
  actor?: AuditActor,
): Promise<{ row: MediaAssetRow; created: boolean } | null> {
  const inserted = await db.query<MediaAssetDbRow>(
    `INSERT INTO media_asset (kind, filename, mime_type, byte_size, checksum, original_name)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (filename) DO NOTHING
     RETURNING ${COLUMNS}`,
    [
      input.kind,
      input.filename,
      input.mimeType,
      input.byteSize,
      input.checksum,
      input.originalName ?? null,
    ],
  )

  if (inserted.rows.length > 0) {
    const row = toMediaAsset(inserted.rows[0])

    await auditUpload(db, row, actor)

    return { row, created: true }
  }

  const existing = await db.query<MediaAssetDbRow>(
    `SELECT ${COLUMNS} FROM media_asset WHERE filename = $1`,
    [input.filename],
  )

  return existing.rows.length === 0 ? null : { row: toMediaAsset(existing.rows[0]), created: false }
}
