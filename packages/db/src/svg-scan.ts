import { isSafeInlineSvg } from "@pp/common"
import type pg from "pg"

/**
 * Read-only scan of every stored inline SVG against the CURRENT allowlist.
 *
 * Why it exists: rows saved under an earlier, bypassable check may carry a
 * payload. The two columns that store inline SVG are `choice.image_svg` and
 * `stimulus.image_svg` (migrations 1005 / 1006). Every other jsonb column
 * (`label_blocks`, `prompt_blocks`, `question.figure`,
 * `ai_generation_candidate.choices`) holds no SVG markup; `question.figure`
 * is a closed shape descriptor capped at 500 characters.
 *
 * The scan never writes. It opens `BEGIN READ ONLY`, verifies the server
 * agrees, pages by primary key in bounded batches and always ends with
 * ROLLBACK. It reports row ids and owners only, never the SVG itself.
 */

export const SVG_MAX_LENGTH = 20_000

/** The same composition the admin preview and the schema use for one stored picture. */
export function isSafeStoredSvg(svg: string): boolean {
  return (
    svg.length > 0 &&
    svg.length <= SVG_MAX_LENGTH &&
    /^\s*<svg[\s>]/iu.test(svg) &&
    isSafeInlineSvg(svg)
  )
}

export interface SvgColumn {
  table: "choice" | "stimulus"
  column: "image_svg"
  /** Selects id, svg and owner for rows after $1 (keyset), at most $2 rows. */
  pageSql: string
}

const OWNER_JOINS = `
  JOIN test_version v ON v.id = %V%
  JOIN test t ON t.id = v.test_id`

export const SVG_COLUMNS: readonly SvgColumn[] = [
  {
    table: "choice",
    column: "image_svg",
    pageSql: `SELECT c.id, c.image_svg AS svg, t.slug, v.version,
                     v.published_at IS NOT NULL AS published, v.id AS version_id,
                     q.id AS question_id
                FROM choice c
                JOIN question q ON q.id = c.question_id
                ${OWNER_JOINS.replace("%V%", "q.test_version_id")}
               WHERE c.image_svg IS NOT NULL AND c.id > $1
               ORDER BY c.id LIMIT $2`,
  },
  {
    table: "stimulus",
    column: "image_svg",
    pageSql: `SELECT s.id, s.image_svg AS svg, t.slug, v.version,
                     v.published_at IS NOT NULL AS published, v.id AS version_id,
                     NULL::uuid AS question_id
                FROM stimulus s
                ${OWNER_JOINS.replace("%V%", "s.test_version_id")}
               WHERE s.image_svg IS NOT NULL AND s.id > $1
               ORDER BY s.id LIMIT $2`,
  },
]

export interface Offender {
  table: string
  column: string
  id: string
  testSlug: string
  version: number
  published: boolean
  versionId: string
  questionId: string | null
}

export interface ScanCount {
  table: string
  column: string
  scanned: number
  flagged: number
}

export interface ScanResult {
  counts: ScanCount[]
  offenders: Offender[]
}

export interface ScanOptions {
  batchSize?: number
  isSafe?: (svg: string) => boolean
}

const NIL_UUID = "00000000-0000-0000-0000-000000000000"

/** Runs `fn` inside BEGIN READ ONLY and always rolls back. Exported so a test can prove writes fail. */
export async function withReadOnlyTransaction<T>(
  client: pg.ClientBase,
  fn: () => Promise<T>,
): Promise<T> {
  await client.query("BEGIN READ ONLY")

  try {
    const { rows } = await client.query<{ transaction_read_only: string }>(
      "SHOW transaction_read_only",
    )

    if (rows[0]?.transaction_read_only !== "on") {
      throw new Error("refusing to scan: the transaction is not read-only")
    }

    return await fn()
  } finally {
    await client.query("ROLLBACK")
  }
}

interface PageRow {
  id: string
  svg: string
  slug: string
  version: number
  published: boolean
  version_id: string
  question_id: string | null
}

export function scanStoredSvg(
  client: pg.ClientBase,
  options: ScanOptions = {},
): Promise<ScanResult> {
  const batchSize = options.batchSize ?? 500
  const isSafe = options.isSafe ?? isSafeStoredSvg

  if (!Number.isInteger(batchSize) || batchSize < 1) {
    return Promise.reject(new Error("batchSize must be a positive integer"))
  }

  return withReadOnlyTransaction(client, async () => {
    const counts: ScanCount[] = []
    const offenders: Offender[] = []

    for (const spec of SVG_COLUMNS) {
      const count: ScanCount = {
        table: spec.table,
        column: spec.column,
        scanned: 0,
        flagged: 0,
      }
      let after = NIL_UUID

      for (;;) {
        // eslint-disable-next-line no-await-in-loop -- Keyset paging is sequential by design.
        const { rows } = await client.query<PageRow>(spec.pageSql, [after, batchSize])

        for (const row of rows) {
          count.scanned += 1

          if (!isSafe(row.svg)) {
            count.flagged += 1
            offenders.push({
              table: spec.table,
              column: spec.column,
              id: row.id,
              testSlug: row.slug,
              version: row.version,
              published: row.published,
              versionId: row.version_id,
              questionId: row.question_id,
            })
          }
        }

        if (rows.length < batchSize) {
          break
        }

        after = rows[rows.length - 1].id
      }

      counts.push(count)
    }

    return { counts, offenders }
  })
}

/** Tab-separated id list: one header line, then one line per offender. */
export function formatOffenders(offenders: readonly Offender[]): string {
  const header = "table\tcolumn\tid\tquestion_id\ttest_slug\tversion\tstate\tversion_id"

  return [
    header,
    ...offenders.map((o) =>
      [
        o.table,
        o.column,
        o.id,
        o.questionId ?? "",
        o.testSlug,
        o.version,
        o.published ? "published" : "draft",
        o.versionId,
      ].join("\t"),
    ),
  ].join("\n")
}
