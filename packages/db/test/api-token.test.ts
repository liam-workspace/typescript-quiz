import { createHash } from "node:crypto"
import { describe, expect, it } from "vitest"
import {
  authenticateApiToken,
  createApiToken,
  listApiTokens,
  revokeApiToken,
} from "../src/repositories/api-token.repository.js"
import { ACTOR, audits } from "./helpers/authoring.js"
import { withDatabase } from "./helpers/database.js"

const NOW = new Date("2026-12-02T10:00:00.000Z")
const DAY = 24 * 60 * 60 * 1000
const after = (days: number) => new Date(NOW.getTime() + days * DAY)
const OTHER = { subject: "oidc|someone-else", clientId: "quiz-admin-web" }
const make = (pool: Parameters<typeof createApiToken>[0], actor = ACTOR) =>
  createApiToken(pool, { name: "Laptop", expiresInDays: 90, now: NOW, actor })

describe("API tokens", () => {
  it("returns a prefixed 256-bit token once and stores only its hash", async () => {
    await withDatabase(async (pool) => {
      const made = await make(pool)

      expect(made.token).toMatch(/^qzt_[A-Za-z0-9_-]{43}$/)
      expect((await make(pool)).token).not.toBe(made.token)

      const { rows } = await pool.query(
        `SELECT * FROM api_token WHERE id = $1`,
        [made.id],
      )
      expect(rows[0]).toMatchObject({
        owner_sub: ACTOR.subject,
        name: "Laptop",
        token_hash: createHash("sha256").update(made.token).digest("hex"),
        expires_at: after(90),
        last_used_at: null,
        revoked_at: null,
      })
      expect(JSON.stringify(rows)).not.toContain(made.token.slice(4))
      expect(
        JSON.stringify(await listApiTokens(pool, ACTOR.subject)),
      ).not.toContain(made.token.slice(4))
    })
  }, 120_000)

  it("authenticates a live token as its owner and records when it was used", async () => {
    await withDatabase(async (pool) => {
      const made = await make(pool)

      await expect(
        authenticateApiToken(pool, made.token, after(1)),
      ).resolves.toEqual({
        id: made.id,
        ownerSub: ACTOR.subject,
      })
      const [row] = await listApiTokens(pool, ACTOR.subject)
      expect(row.lastUsedAt).toEqual(after(1))
    })
  }, 120_000)

  it("refuses an unknown, malformed, expired or revoked token", async () => {
    await withDatabase(async (pool) => {
      const made = await make(pool)

      for (const token of [
        "",
        "qzt_",
        `qzt_${"a".repeat(43)}`,
        `${made.token}x`,
        made.token.slice(4),
      ]) {
        await expect(
          authenticateApiToken(pool, token, NOW),
          token,
        ).resolves.toBeNull()
      }
      await expect(
        authenticateApiToken(pool, made.token, after(90)),
      ).resolves.toBeNull()
      await expect(
        revokeApiToken(pool, { id: made.id, now: NOW, actor: ACTOR }),
      ).resolves.toBe(true)
      await expect(
        authenticateApiToken(pool, made.token, NOW),
      ).resolves.toBeNull()
    })
  }, 120_000)

  it("lists and revokes only the caller's own tokens, and audits both changes", async () => {
    await withDatabase(async (pool) => {
      const mine = await make(pool)
      await make(pool, OTHER)

      expect(
        (await listApiTokens(pool, ACTOR.subject)).map((t) => t.id),
      ).toEqual([mine.id])
      await expect(
        revokeApiToken(pool, { id: mine.id, now: NOW, actor: OTHER }),
      ).resolves.toBe(false)
      await expect(
        authenticateApiToken(pool, mine.token, NOW),
      ).resolves.not.toBeNull()

      await expect(
        revokeApiToken(pool, { id: mine.id, now: after(1), actor: ACTOR }),
      ).resolves.toBe(true)
      // Revoking again keeps the first time and is not an error.
      await expect(
        revokeApiToken(pool, { id: mine.id, now: after(2), actor: ACTOR }),
      ).resolves.toBe(true)
      expect((await listApiTokens(pool, ACTOR.subject))[0].revokedAt).toEqual(
        after(1),
      )

      const rows = await audits(pool)
      expect(rows.map((r) => r.action)).toEqual([
        "api_token_created",
        "api_token_created",
        "api_token_revoked",
      ])
      expect(JSON.stringify(rows)).not.toContain(mine.token.slice(4))
    })
  }, 120_000)
})
