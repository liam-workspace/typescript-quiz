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
      const v = await pool.query<{ revision: number }>(`SELECT revision FROM test_version WHERE id = $1`, [versionId])
      const t = await pool.query<{ archived_at: Date | null }>(`SELECT archived_at FROM test WHERE id = $1`, [testId])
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

      await insert("{\"kind\":\"rect\",\"w\":8,\"h\":5}", 1)
      await expect(insert("{\"kind\":\"hexagon\"}", 2)).rejects.toThrow(/question_figure_shape/)
      await expect(insert("[1]", 3)).rejects.toThrow(/question_figure_shape/)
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
