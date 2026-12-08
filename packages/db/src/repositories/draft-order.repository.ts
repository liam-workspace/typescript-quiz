import { withTransaction, type PgQueryable } from "@liam-workspace/node-postgres"
import type { DraftMutation, DraftOrder } from "@pp/common"
import type pg from "pg"
import { type AuditActor } from "./admin-audit.repository.js"
import { commitChange, renumber } from "./draft-content.repository.js"
import { InvalidOrderError } from "./draft-errors.js"
import { lockDraft } from "./draft-lock.repository.js"

const BIG = 1_000_000

/** `a` and `b` hold the same ids, each exactly once. */
const same = (a: readonly string[], b: readonly string[]): boolean => {
  const inB = new Set(b)

  return a.length === b.length && new Set(a).size === a.length && a.every((id) => inB.has(id))
}

async function ids(tx: PgQueryable, sql: string, params: readonly unknown[]): Promise<string[]> {
  return (await tx.query<{ id: string }>(sql, [...params])).rows.map((r) => r.id)
}

/** The whole tree's order as one string: section, group and question positions with their parents. */
async function snapshot(tx: PgQueryable, versionId: string): Promise<string> {
  const { rows } = await tx.query<{ s: string }>(
    `SELECT concat_ws('|',
        (SELECT coalesce(string_agg(id::text, ',' ORDER BY ordinal), '') FROM test_section WHERE test_version_id = $1),
        (SELECT coalesce(string_agg(g.id::text || '@' || g.test_section_id::text, ',' ORDER BY s.ordinal, g.ordinal), '')
           FROM question_group g JOIN test_section s ON s.id = g.test_section_id WHERE g.test_version_id = $1),
        (SELECT coalesce(string_agg(id::text || '@' || question_group_id::text, ',' ORDER BY ordinal), '')
           FROM question WHERE test_version_id = $1)) AS s`,
    [versionId],
  )

  return rows[0].s
}

/**
 * Validates the whole request first, then writes. Ordinals are unique per level
 * and the constraint is immediate, so every level is first moved far out of the
 * way and the final `renumber` closes the gaps. A request that leaves the order
 * as it was writes nothing: no bump, no audit.
 */
export function reorderDraft(
  pool: pg.Pool,
  input: { versionId: string; revision: number; order: DraftOrder; actor: AuditActor },
): Promise<DraftMutation> {
  return withTransaction(pool, async (tx) => {
    const locked = await lockDraft(tx, input.versionId, input.revision)
    const before = await snapshot(tx, input.versionId)
    const { sections, groups, questions } = input.order

    if (sections) {
      const all = await ids(tx, `SELECT id FROM test_section WHERE test_version_id = $1`, [input.versionId])

      if (!same(sections.map((s) => s.toLowerCase()), all)) {
        throw new InvalidOrderError("sections must list every section of the draft exactly once")
      }

      await tx.query(`UPDATE test_section SET ordinal = ordinal + ${BIG} WHERE test_version_id = $1`, [input.versionId])
      await tx.query(
        `UPDATE test_section s SET ordinal = v.n FROM unnest($1::uuid[]) WITH ORDINALITY AS v(id, n) WHERE s.id = v.id`,
        [sections],
      )
    }

    for (const [sectionId, list] of Object.entries(groups ?? {})) {
      // Sections are validated and rewritten one at a time.
      // eslint-disable-next-line no-await-in-loop
      const all = await ids(tx, `SELECT id FROM question_group WHERE test_section_id = $1 AND test_version_id = $2`, [sectionId, input.versionId])

      if (all.length === 0 || !same(list.map((g) => g.toLowerCase()), all)) {
        throw new InvalidOrderError(`groups of section ${sectionId} must list that section's groups exactly once`)
      }

      // eslint-disable-next-line no-await-in-loop
      await tx.query(`UPDATE question_group SET ordinal = ordinal + ${BIG} WHERE test_section_id = $1`, [sectionId])
      // eslint-disable-next-line no-await-in-loop
      await tx.query(`UPDATE question_group g SET ordinal = v.n FROM unnest($1::uuid[]) WITH ORDINALITY AS v(id, n) WHERE g.id = v.id`, [list])
    }

    if (questions) {
      const named = Object.values(questions).flat().map((q) => q.toLowerCase())
      const inVersion = new Set(await ids(tx, `SELECT id FROM question WHERE test_version_id = $1`, [input.versionId]))

      if (new Set(named).size !== named.length || named.some((q) => !inVersion.has(q))) {
        throw new InvalidOrderError("questions must be unique and belong to this draft")
      }

      const namedSet = new Set(named)

      for (const groupId of Object.keys(questions)) {
        // eslint-disable-next-line no-await-in-loop
        const members = await ids(tx, `SELECT id FROM question WHERE question_group_id = $1`, [groupId])
        // eslint-disable-next-line no-await-in-loop
        const known = await ids(tx, `SELECT id FROM question_group WHERE id = $1 AND test_version_id = $2`, [groupId, input.versionId])

        if (known.length === 0) {
          throw new InvalidOrderError(`group ${groupId} is not in this draft`)
        }

        if (members.some((m) => !namedSet.has(m))) {
          throw new InvalidOrderError(`a question of group ${groupId} is missing from the new order`)
        }
      }

      await tx.query(`UPDATE question SET ordinal = ordinal + ${BIG} WHERE test_version_id = $1`, [input.versionId])

      let start = 2 * BIG

      for (const [groupId, list] of Object.entries(questions)) {
        // eslint-disable-next-line no-await-in-loop
        await tx.query(
          `UPDATE question q SET question_group_id = $1, ordinal = $2::int + v.n
             FROM unnest($3::uuid[]) WITH ORDINALITY AS v(id, n) WHERE q.id = v.id`,
          [groupId, start, list],
        )
        start += list.length
      }
    }

    await renumber(tx, input.versionId)

    if ((await snapshot(tx, input.versionId)) === before) {
      return { revision: locked.revision }
    }

    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "draft_reordered", resourceType: "test_version", resourceId: input.versionId,
      metadata: { levels: Object.keys(input.order) },
    })

    return { revision }
  })
}
