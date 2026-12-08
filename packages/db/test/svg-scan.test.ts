import { describe, expect, it } from "vitest"
import { formatOffenders, scanStoredSvg, withReadOnlyTransaction } from "../src/svg-scan.js"
import { withDatabase } from "./helpers/database.js"
import { idsOf, importDraft, publish, simpleDoc } from "./helpers/authoring.js"

const SAFE = '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="none" stroke="currentColor"/></svg>'
const HOSTILE = '<svg><text x="</text><svg onload=alert(1)>"</text></svg>'
const SCRIPT = "<svg><script>alert(1)</script></svg>"

describe("stored SVG scan", () => {
  it("flags hostile rows, passes safe ones, never returns SVG content, and writes nothing", async () => {
    await withDatabase(async (pool, { databaseUrl }) => {
      const draft = await importDraft(pool, simpleDoc("svg-draft", 1))
      const pub = await importDraft(pool, simpleDoc("svg-pub", 1))
      const [draftQ] = (await idsOf(pool, draft.versionId)).questionIds
      const [pubQ] = (await idsOf(pool, pub.versionId)).questionIds
      const stim = await pool.query<{ id: string }>(
        `SELECT id FROM stimulus WHERE test_version_id = $1`,
        [draft.versionId],
      )

      const put = (sql: string, params: unknown[]) => pool.query(sql, params)
      const ins = async (q: string, ord: number, svg: string) => {
        const { rows } = await pool.query<{ id: string }>(
          `INSERT INTO choice (question_id, ordinal, label, image_svg, is_correct) VALUES ($1, $2, 'x', $3, false) RETURNING id`,
          [q, ord, svg],
        )

        return rows[0].id
      }

      const safeChoice = await ins(draftQ, 10, SAFE)
      const hostileDraft = await ins(draftQ, 11, HOSTILE)
      const scriptPub = await ins(pubQ, 10, SCRIPT)

      await put(`UPDATE stimulus SET image_svg = $1 WHERE id = $2`, [HOSTILE, stim.rows[0].id])
      expect((await publish(pool, pub.testId)).ok).toBe(true)

      const before = await pool.query(`SELECT count(*) FROM choice`)
      const { default: pg } = await import("pg")
      const client = new pg.Client({ connectionString: databaseUrl })
      await client.connect()

      try {
        // Batch of 1 forces the keyset paging across several pages
        const result = await scanStoredSvg(client, { batchSize: 1 })
        const ids = result.offenders.map((o) => o.id).sort()

        expect(ids).toEqual([hostileDraft, scriptPub, stim.rows[0].id].sort())
        expect(ids).not.toContain(safeChoice)
        expect(result.counts).toEqual([
          { table: "choice", column: "image_svg", scanned: 3, flagged: 2 },
          { table: "stimulus", column: "image_svg", scanned: 1, flagged: 1 },
        ])

        const published = result.offenders.find((o) => o.id === scriptPub)
        expect(published).toMatchObject({ testSlug: "svg-pub", version: 1, published: true, questionId: pubQ })

        const listing = formatOffenders(result.offenders)
        expect(listing).not.toContain("<svg")
        expect(listing).not.toContain("alert")
        expect(JSON.stringify(result)).not.toContain("alert")

        // The connection is usable and no longer in a transaction afterwards
        const status = await client.query<{ transaction_read_only: string }>("SHOW transaction_read_only")
        expect(status.rows[0].transaction_read_only).toBe("off")
      } finally {
        await client.end()
      }

      expect((await pool.query(`SELECT count(*) FROM choice`)).rows).toEqual(before.rows)
    })
  })

  it("the scan transaction is read-only: a write inside it fails", async () => {
    await withDatabase(async (pool, { databaseUrl }) => {
      const { default: pg } = await import("pg")
      const client = new pg.Client({ connectionString: databaseUrl })
      await client.connect()

      try {
        await expect(
          withReadOnlyTransaction(client, () =>
            client.query(`INSERT INTO test (id, slug, visibility) VALUES (gen_random_uuid(), 'w', 'assigned')`),
          ),
        ).rejects.toMatchObject({ code: "25006" })

        expect((await pool.query<{ count: string }>(`SELECT count(*) FROM test`)).rows[0].count).toBe("0")
        // Rolled back cleanly: the connection still works
        await expect(client.query("SELECT 1")).resolves.toBeTruthy()
      } finally {
        await client.end()
      }
    })
  })

  it("reports a clean database as clean", async () => {
    await withDatabase(async (pool, { databaseUrl }) => {
      const { default: pg } = await import("pg")
      const client = new pg.Client({ connectionString: databaseUrl })
      await client.connect()

      try {
        const result = await scanStoredSvg(client)
        expect(result.offenders).toEqual([])
        expect(result.counts.every((c) => c.scanned === 0)).toBe(true)
      } finally {
        await client.end()
      }
    })
  })
})
