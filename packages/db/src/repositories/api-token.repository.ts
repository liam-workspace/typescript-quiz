import { createHash, randomBytes } from "node:crypto"
import {
  withTransaction,
  type PgQueryable,
} from "@liam-workspace/node-postgres"
import type pg from "pg"
import { insertAdminAudit, type AuditActor } from "./admin-audit.repository.js"

/** Every personal API token starts with this, so a leaked one is recognisable. */
export const API_TOKEN_PREFIX = "qzt_"

const TOKEN = /^qzt_[A-Za-z0-9_-]{43}$/u
const DAY_MS = 24 * 60 * 60 * 1000

export interface ApiTokenRow {
  id: string
  name: string
  createdAt: Date
  expiresAt: Date
  lastUsedAt: Date | null
  revokedAt: Date | null
}

interface ApiTokenDbRow {
  id: string
  name: string
  created_at: Date
  expires_at: Date
  last_used_at: Date | null
  revoked_at: Date | null
}

// `token_hash` is deliberately absent: it never leaves the database.
const COLUMNS = `id, name, created_at, expires_at, last_used_at, revoked_at`

function toRow(row: ApiTokenDbRow): ApiTokenRow {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    lastUsedAt: row.last_used_at,
    revokedAt: row.revoked_at,
  }
}

function hashApiToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

/** The only time the plaintext token exists is the return value of this call. */
export function createApiToken(
  pool: pg.Pool,
  input: { name: string; expiresInDays: number; now: Date; actor: AuditActor },
): Promise<ApiTokenRow & { token: string }> {
  const token = `${API_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`
  const expiresAt = new Date(input.now.getTime() + input.expiresInDays * DAY_MS)

  return withTransaction(pool, async (tx) => {
    const { rows } = await tx.query<ApiTokenDbRow>(
      `INSERT INTO api_token (owner_sub, name, token_hash, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5) RETURNING ${COLUMNS}`,
      [
        input.actor.subject,
        input.name,
        hashApiToken(token),
        input.now,
        expiresAt,
      ],
    )

    await insertAdminAudit(tx, input.actor, {
      action: "api_token_created",
      resourceType: "api_token",
      resourceId: rows[0].id,
      metadata: { name: input.name, expiresAt: expiresAt.toISOString() },
    })

    return { ...toRow(rows[0]), token }
  })
}

export async function listApiTokens(
  db: PgQueryable,
  ownerSub: string,
): Promise<ApiTokenRow[]> {
  const { rows } = await db.query<ApiTokenDbRow>(
    `SELECT ${COLUMNS} FROM api_token WHERE owner_sub = $1 ORDER BY created_at DESC, id`,
    [ownerSub],
  )

  return rows.map(toRow)
}

/**
 * `false` when the actor owns no token with this id. Revoking a revoked token
 * keeps the first time and writes no second audit row.
 */
export function revokeApiToken(
  pool: pg.Pool,
  input: { id: string; now: Date; actor: AuditActor },
): Promise<boolean> {
  return withTransaction(pool, async (tx) => {
    const revoked = await tx.query(
      `UPDATE api_token SET revoked_at = $3
        WHERE id = $1 AND owner_sub = $2 AND revoked_at IS NULL
        RETURNING id`,
      [input.id, input.actor.subject, input.now],
    )

    if (revoked.rows.length === 0) {
      const owned = await tx.query(
        `SELECT 1 FROM api_token WHERE id = $1 AND owner_sub = $2`,
        [input.id, input.actor.subject],
      )

      return owned.rows.length > 0
    }

    await insertAdminAudit(tx, input.actor, {
      action: "api_token_revoked",
      resourceType: "api_token",
      resourceId: input.id,
    })

    return true
  })
}

/**
 * The owner of a live token, or `null`. One statement, so a token revoked or
 * expired at `now` can never be admitted between a read and the last-used write.
 */
export async function authenticateApiToken(
  db: PgQueryable,
  token: string,
  now: Date,
): Promise<{ id: string; ownerSub: string } | null> {
  if (!TOKEN.test(token)) {
    return null
  }

  const { rows } = await db.query<{ id: string; owner_sub: string }>(
    `UPDATE api_token SET last_used_at = $2
      WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > $2
      RETURNING id, owner_sub`,
    [hashApiToken(token), now],
  )

  return rows.length === 0
    ? null
    : { id: rows[0].id, ownerSub: rows[0].owner_sub }
}
