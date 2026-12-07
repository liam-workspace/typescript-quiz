import { createHash } from "node:crypto"
import type pg from "pg"
import { describe, expect, it, vi } from "vitest"
import { MediaAssetVanishedError, recordMediaAssetOrExisting } from "../src/repositories/media.repository.js"
import {
  UploadTicketError,
  completeUploadTicket,
  createUploadTicket,
  findTicketByToken,
  hashUploadToken,
  loadUploadTicket,
  ticketState,
} from "../src/repositories/media-upload-ticket.repository.js"
import { withDatabase } from "./helpers/database.js"
import { ACTOR, audits } from "./helpers/authoring.js"

const NOW = new Date("2026-12-02T10:00:00.000Z")
const file = (n: number, over: Partial<{ mimeType: string; originalName: string | null }> = {}) => ({
  mimeType: "audio/mpeg", byteSize: n, checksum: `sum-${n}`, filename: `sum-${n}.mp3`, originalName: "talk.mp3", ...over,
})
const ticket = (pool: pg.Pool, mimeType = "audio/mpeg") =>
  createUploadTicket(pool, { kind: mimeType.startsWith("audio") ? "audio" : "image", mimeType, now: NOW, actor: ACTOR })

async function expectCode(promise: Promise<unknown>, code: UploadTicketError["code"]) {
  await expect(promise).rejects.toBeInstanceOf(UploadTicketError)
  await expect(promise).rejects.toMatchObject({ code })
}

describe("create and find", () => {
  it("stores only the hash, expires in ten minutes and is found by its token", async () => {
    await withDatabase(async (pool) => {
      const made = await ticket(pool)

      expect(made.token).toMatch(/^[A-Za-z0-9_-]{43}$/)
      expect(made.expiresAt).toEqual(new Date("2026-12-02T10:10:00.000Z"))

      const stored = await pool.query<{ token_hash: string }>(`SELECT token_hash FROM media_upload_ticket`)
      expect(stored.rows).toEqual([{ token_hash: createHash("sha256").update(made.token).digest("hex") }])
      expect(JSON.stringify(stored.rows)).not.toContain(made.token)
      expect(hashUploadToken(made.token)).toBe(stored.rows[0].token_hash)

      expect(await findTicketByToken(pool, made.token)).toMatchObject({ id: made.id, kind: "audio", mimeType: "audio/mpeg", createdBy: ACTOR.subject, usedAt: null })
      expect(await findTicketByToken(pool, `${made.token.slice(0, 42)}x`)).toBeNull()
      expect((await audits(pool)).map((a) => a.action)).toEqual(["media_upload_ticket_created"])
    })
  }, 120_000)

  it("reports state: pending, expired, used (used wins)", async () => {
    await withDatabase(async (pool) => {
      const made = await ticket(pool)
      const row = (await findTicketByToken(pool, made.token))!

      expect(ticketState(row, new Date("2026-12-02T10:09:59Z"))).toBe("pending")
      expect(ticketState(row, new Date("2026-12-02T10:10:00Z"))).toBe("expired")
      expect(ticketState({ ...row, usedAt: NOW, mediaAssetId: "x" }, new Date("2026-12-02T11:00:00Z"))).toBe("used")
    })
  }, 120_000)
})

describe("completeUploadTicket", () => {
  it("records the asset, writes the file once, marks the ticket used and audits both", async () => {
    await withDatabase(async (pool) => {
      const made = await ticket(pool)
      const write = vi.fn().mockResolvedValue(undefined)
      const out = await completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: ACTOR, file: file(11), write })

      expect(out).toMatchObject({ duplicate: false, asset: { filename: "sum-11.mp3", originalName: "talk.mp3", byteSize: 11 } })
      expect(write).toHaveBeenCalledOnce()

      const loaded = await loadUploadTicket(pool, made.id)
      expect(loaded?.ticket.usedAt).not.toBeNull()
      expect(loaded?.media?.id).toBe(out.asset.id)
      // The last two share one transaction, hence one timestamp: compare as a set.
      expect((await audits(pool)).map((a) => a.action).sort()).toEqual(["media_upload_ticket_completed", "media_upload_ticket_created", "media_uploaded"])
    })
  }, 120_000)

  it("works once; an expired ticket and a wrong MIME type are refused and leave it usable", async () => {
    await withDatabase(async (pool) => {
      const write = vi.fn().mockResolvedValue(undefined)
      const made = await ticket(pool)

      await expectCode(completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: ACTOR, file: file(1, { mimeType: "audio/wav" }), write }), "mime_mismatch")
      await expectCode(completeUploadTicket(pool, { ticketId: made.id, now: new Date("2026-12-02T10:10:00Z"), actor: ACTOR, file: file(1), write }), "expired")
      expect(write).not.toHaveBeenCalled()

      await completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: ACTOR, file: file(1), write })
      await expectCode(completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: ACTOR, file: file(2), write }), "used")
      await expectCode(
        completeUploadTicket(pool, { ticketId: "00000000-0000-4000-8000-000000000000", now: NOW, actor: ACTOR, file: file(3), write }),
        "not_found",
      )
      expect((await pool.query(`SELECT 1 FROM media_asset`)).rowCount).toBe(1)
    })
  }, 120_000)

  it("a failed file write rolls the row back and the ticket can be retried", async () => {
    await withDatabase(async (pool) => {
      const made = await ticket(pool)
      const broken = vi.fn().mockRejectedValue(new Error("disk full"))

      await expect(completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: ACTOR, file: file(5), write: broken })).rejects.toThrow("disk full")
      expect((await pool.query(`SELECT 1 FROM media_asset`)).rowCount).toBe(0)
      expect(ticketState((await loadUploadTicket(pool, made.id))!.ticket, NOW)).toBe("pending")

      const out = await completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: ACTOR, file: file(5), write: vi.fn().mockResolvedValue(undefined) })
      expect(out.duplicate).toBe(false)
    })
  }, 120_000)

  it("identical bytes resolve a second ticket to the existing asset without a second row or write", async () => {
    await withDatabase(async (pool) => {
      const write = vi.fn().mockResolvedValue(undefined)
      const a = await ticket(pool)
      const b = await ticket(pool)
      const first = await completeUploadTicket(pool, { ticketId: a.id, now: NOW, actor: ACTOR, file: file(9), write })
      const second = await completeUploadTicket(pool, { ticketId: b.id, now: NOW, actor: ACTOR, file: file(9), write })

      expect(second).toMatchObject({ duplicate: true, asset: { id: first.asset.id } })
      expect(write).toHaveBeenCalledOnce()
      expect((await pool.query(`SELECT 1 FROM media_asset`)).rowCount).toBe(1)
      expect((await loadUploadTicket(pool, b.id))?.media?.id).toBe(first.asset.id)
    })
  }, 120_000)

  it("the browser path must be the ticket's own admin", async () => {
    await withDatabase(async (pool) => {
      const made = await ticket(pool)

      await expectCode(
        completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: { subject: "oidc|other", clientId: "quiz-admin-web" }, requireSubject: "oidc|other", file: file(4), write: vi.fn() }),
        "not_yours",
      )
      await completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: { subject: ACTOR.subject, clientId: "quiz-admin-web" }, requireSubject: ACTOR.subject, file: file(4), write: vi.fn().mockResolvedValue(undefined) })
    })
  }, 120_000)

  it("two uploads racing on one ticket: one wins, one is refused as used, one media row", async () => {
    await withDatabase(async (pool) => {
      const made = await ticket(pool)
      const slowWrite = () => new Promise<void>((resolve) => {
        setTimeout(resolve, 200)
      })
      const race = (n: number) => completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: ACTOR, file: file(n), write: slowWrite })
      const results = await Promise.allSettled([race(21), race(22)])
      const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected")

      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
      expect(lost).toHaveLength(1)
      expect(lost[0].reason).toMatchObject({ code: "used" })
      expect((await pool.query(`SELECT 1 FROM media_asset`)).rowCount).toBe(1)
    })
  }, 120_000)
})

describe("atomic redemption", () => {
  it("simultaneous redemptions on separate connections: exactly one wins, every round", async () => {
    await withDatabase(async (pool) => {
      for (let round = 0; round < 5; round += 1) {
        const made = await ticket(pool)
        const write = vi.fn().mockResolvedValue(undefined)
        const attempt = (n: number) => completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: ACTOR, file: file(100 * round + n), write })
        const results = await Promise.allSettled([attempt(1), attempt(2)])
        const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected")

        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
        expect(lost.map((r): unknown => r.reason)).toEqual([expect.objectContaining({ code: "used" })])
        expect(write).toHaveBeenCalledOnce()
      }

      expect((await pool.query(`SELECT 1 FROM media_asset`)).rowCount).toBe(5)
    })
  }, 120_000)

  it("a redemption that starts while another transaction holds the ticket waits, then sees it used", async () => {
    await withDatabase(async (pool) => {
      const made = await ticket(pool)
      const holder = await pool.connect()

      try {
        await holder.query("BEGIN")
        const asset = await holder.query<{ id: string }>(
          `INSERT INTO media_asset (kind, filename, mime_type, byte_size, checksum) VALUES ('audio', 'held.mp3', 'audio/mpeg', 1, 'held') RETURNING id`,
        )

        await holder.query(`UPDATE media_upload_ticket SET used_at = $2, media_asset_id = $3 WHERE id = $1`, [made.id, NOW, asset.rows[0].id])

        const waiting = completeUploadTicket(pool, { ticketId: made.id, now: NOW, actor: ACTOR, file: file(7), write: vi.fn() })
        const early = await Promise.race([waiting.then(() => "done", () => "done"), new Promise((resolve) => {
          setTimeout(() => resolve("blocked"), 300)
        })])

        expect(early).toBe("blocked")
        await holder.query("COMMIT")
        await expectCode(waiting, "used")
      } finally {
        holder.release()
      }
    })
  }, 120_000)
})

describe("recordMediaAssetOrExisting when the conflicting row vanishes", () => {
  const input = { kind: "audio" as const, filename: "gone.mp3", mimeType: "audio/mpeg", byteSize: 1, checksum: "gone" }

  it("retries, then raises a typed error instead of a TypeError", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] })

    await expect(recordMediaAssetOrExisting({ query } as never, input)).rejects.toBeInstanceOf(MediaAssetVanishedError)
    expect(query).toHaveBeenCalledTimes(6)
  })

  it("succeeds when the retry's insert goes through", async () => {
    const row = { id: "a", kind: "audio", filename: "gone.mp3", mime_type: "audio/mpeg", byte_size: "1", checksum: "gone", original_name: null }
    const query = vi.fn().mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [row] })

    expect(await recordMediaAssetOrExisting({ query } as never, input)).toMatchObject({ created: true, row: { id: "a" } })
  })
})

