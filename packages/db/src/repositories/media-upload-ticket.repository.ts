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

interface MediaDbRow {
  id: string
  kind: MediaKind
  filename: string
  mime_type: string
  byte_size: string
  checksum: string
  original_name: string | null
}

const COLUMNS = `id, kind, mime_type, created_by, created_client_id, expires_at, used_at, media_asset_id`

function toTicket(row: TicketDbRow): UploadTicketRow {
  return {
    id: row.id,
    kind: row.kind,
    mimeType: row.mime_type,
    createdBy: row.created_by,
    createdClientId: row.created_client_id,
    expiresAt: row.expires_at,
    usedAt: row.used_at,
    mediaAssetId: row.media_asset_id,
  }
}

function toMedia(row: MediaDbRow): MediaAssetRow {
  return {
    id: row.id,
    kind: row.kind,
    filename: row.filename,
    mimeType: row.mime_type,
    byteSize: Number(row.byte_size),
    checksum: row.checksum,
    originalName: row.original_name,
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

  if (ticket.mediaAssetId === null) {
    return { ticket, media: null }
  }

  const media = await db.query<MediaDbRow>(
    `SELECT id, kind, filename, mime_type, byte_size, checksum, original_name FROM media_asset WHERE id = $1`,
    [ticket.mediaAssetId],
  )

  return { ticket, media: media.rows.length === 0 ? null : toMedia(media.rows[0]) }
}

export const TICKET_LOCK_WAIT_MS = 3_000

/**
 * A redeemer queued behind another holds a pool connection while it waits.
 * Bounding the wait (SQLSTATE 55P03 when it runs out) keeps a stuck holder from
 * pinning the small job pool; the caller maps it to a retryable 503.
 */
async function lockPendingTicket(tx: PgQueryable, id: string, now: Date): Promise<UploadTicketRow> {
  await tx.query(`SELECT set_config('lock_timeout', $1, true)`, [`${TICKET_LOCK_WAIT_MS}ms`])

  const found = await tx.query<TicketDbRow>(
    `SELECT ${COLUMNS} FROM media_upload_ticket WHERE id = $1 FOR UPDATE`,
    [id],
  )

  if (found.rows.length === 0) {
    throw new UploadTicketError("not_found")
  }

  const ticket = toTicket(found.rows[0])
  const state = ticketState(ticket, now)

  if (state !== "pending") {
    throw new UploadTicketError(state)
  }

  return ticket
}

async function redeemTicket(tx: PgQueryable, ticket: { id: string; assetId: string; now: Date }): Promise<void> {
  const redeemed = await tx.query(
    `UPDATE media_upload_ticket SET used_at = $2, media_asset_id = $3
     WHERE id = $1 AND used_at IS NULL AND expires_at > $2
     RETURNING id`,
    [ticket.id, ticket.now, ticket.assetId],
  )

  if (redeemed.rows.length === 0) {
    throw new UploadTicketError("used")
  }
}

/**
 * Redeems a ticket once. The row is locked first (`FOR UPDATE`), so racing
 * uploads take turns and a loser never writes a file. The redemption itself
 * is one conditional UPDATE (`used_at IS NULL AND expires_at > now`), which
 * stays correct even if the lock were lost. Any refusal or failed write rolls
 * everything back, leaving the ticket usable.
 *
 * `requireSubject` is the browser path: the caller must be the admin who asked
 * for the ticket. `write` stores the bytes and is called only for a new asset,
 * inside the transaction.
 */
export function completeUploadTicket(
  pool: pg.Pool,
  input: {
    ticketId: string
    now: Date
    actor: AuditActor
    requireSubject?: string
    file: { mimeType: string; byteSize: number; checksum: string; filename: string; originalName: string | null }
    write: () => Promise<void>
  },
): Promise<{ asset: MediaAssetRow; duplicate: boolean }> {
  return withTransaction(pool, async (tx) => {
    const ticket = await lockPendingTicket(tx, input.ticketId, input.now)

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

    await redeemTicket(tx, { id: ticket.id, assetId: row.id, now: input.now })
    await insertAdminAudit(tx, input.actor, {
      action: "media_upload_ticket_completed",
      resourceType: "media_upload_ticket",
      resourceId: ticket.id,
      metadata: { assetId: row.id, duplicate: !created },
    })

    return { asset: row, duplicate: !created }
  })
}
