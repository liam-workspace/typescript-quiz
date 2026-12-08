import { withTransaction, type PgQueryable } from "@liam-workspace/node-postgres"
import {
  playbackProblems,
  type AddSectionInput,
  type DraftMutation,
  type QuizLevel,
  type StimulusInput,
  type UpdateSectionInput,
} from "@pp/common"
import type pg from "pg"
import { insertAdminAudit, type AuditActor } from "./admin-audit.repository.js"
import { bumpDraft, lockDraft } from "./draft-lock.repository.js"
import { DraftNodeNotFoundError, DraftRuleError, MediaNotFoundError } from "./draft-errors.js"

type SectionPlayback = { maxPlays: number | null; allowPause: boolean; allowSeek: boolean } | null

/**
 * Dense ordinals again, after a removal or an append. Each pass first moves the
 * whole level up by 1 000 000 (ordinals are unique and the constraint is
 * immediate) and then writes 1..n in the final order. Sections, then groups
 * within a section, then questions across the whole version (the question
 * ordinal is "position within the whole test").
 */
export async function renumber(tx: PgQueryable, versionId: string): Promise<void> {
  const steps = [
    `UPDATE test_section SET ordinal = ordinal + 1000000 WHERE test_version_id = $1`,
    `UPDATE test_section s SET ordinal = r.n
       FROM (SELECT id, row_number() OVER (ORDER BY ordinal) AS n
               FROM test_section WHERE test_version_id = $1) r WHERE s.id = r.id`,
    `UPDATE question_group SET ordinal = ordinal + 1000000 WHERE test_version_id = $1`,
    `UPDATE question_group g SET ordinal = r.n
       FROM (SELECT id, row_number() OVER (PARTITION BY test_section_id ORDER BY ordinal) AS n
               FROM question_group WHERE test_version_id = $1) r WHERE g.id = r.id`,
    `UPDATE question SET ordinal = ordinal + 1000000 WHERE test_version_id = $1`,
    `UPDATE question q SET ordinal = r.n
       FROM (SELECT q2.id, row_number() OVER (ORDER BY ts.ordinal, g.ordinal, q2.ordinal) AS n
               FROM question q2
               JOIN question_group g ON g.id = q2.question_group_id
               JOIN test_section ts ON ts.id = g.test_section_id
              WHERE q2.test_version_id = $1) r WHERE q.id = r.id`,
  ]

  for (const sql of steps) {
    // Each pass depends on the one before it.
    // eslint-disable-next-line no-await-in-loop
    await tx.query(sql, [versionId])
  }
}

/** Bump the revision and append the audit row, in the caller's transaction. */
// eslint-disable-next-line max-params -- Fixed four-argument shape the later draft-editing tasks call.
export async function commitChange(
  tx: PgQueryable,
  versionId: string,
  actor: AuditActor | undefined,
  entry: { action: string; resourceType: string; resourceId: string; metadata?: Record<string, unknown> },
): Promise<number> {
  const revision = await bumpDraft(tx, versionId)

  if (actor) {
    await insertAdminAudit(tx, actor, {
      ...entry,
      metadata: { ...entry.metadata, versionId, revision },
    })
  }

  return revision
}

export async function insertStimulus(
  tx: PgQueryable,
  versionId: string,
  st: StimulusInput,
): Promise<string> {
  let mediaAssetId: string | null = null

  if (st.mediaFilename) {
    const asset = await tx.query<{ id: string }>(
      `SELECT id FROM media_asset WHERE filename = $1`,
      [st.mediaFilename],
    )

    if (asset.rows.length === 0) {
      throw new MediaNotFoundError(st.mediaFilename)
    }

    mediaAssetId = asset.rows[0].id
  }

  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO stimulus (test_version_id, type, title, body_text, media_asset_id,
                           image_svg, max_plays, allow_pause, allow_seek)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [versionId, st.type, st.title ?? null, st.bodyText ?? null, mediaAssetId,
     st.imageSvg ?? null, st.maxPlays ?? null, st.allowPause ?? null, st.allowSeek ?? null],
  )

  return rows[0].id
}

async function dropStimulusIfUnused(tx: PgQueryable, stimulusId: string | null): Promise<void> {
  if (stimulusId !== null) {
    await tx.query(
      `DELETE FROM stimulus WHERE id = $1
          AND NOT EXISTS (SELECT 1 FROM question_group g WHERE g.stimulus_id = $1)`,
      [stimulusId],
    )
  }
}

function loosenedBy(
  playback: SectionPlayback,
  stimulus: StimulusInput | { maxPlays: number | null; allowPause: boolean | null; allowSeek: boolean | null },
  sectionId: string,
): DraftRuleError | null {
  const problems = playbackProblems(playback, {
    maxPlays: stimulus.maxPlays ?? undefined,
    allowPause: stimulus.allowPause ?? undefined,
    allowSeek: stimulus.allowSeek ?? undefined,
  })

  return problems.length > 0
    ? new DraftRuleError(problems.map((detail) => ({ rule: "playback_loosened", detail, sectionId })))
    : null
}

interface SectionRow {
  id: string
  default_max_plays: number | null
  default_allow_pause: boolean | null
  default_allow_seek: boolean | null
}

async function loadSection(tx: PgQueryable, versionId: string, sectionId: string): Promise<{ row: SectionRow; playback: SectionPlayback }> {
  const { rows } = await tx.query<SectionRow>(
    `SELECT id, default_max_plays, default_allow_pause, default_allow_seek
       FROM test_section WHERE id = $1 AND test_version_id = $2 FOR UPDATE`,
    [sectionId, versionId],
  )

  if (rows.length === 0) {
    throw new DraftNodeNotFoundError("section", sectionId)
  }

  const [row] = rows

  return {
    row,
    playback:
      row.default_allow_pause === null || row.default_allow_seek === null
        ? null
        : { maxPlays: row.default_max_plays, allowPause: row.default_allow_pause, allowSeek: row.default_allow_seek },
  }
}

export function patchDraftSettings(
  pool: pg.Pool,
  input: { versionId: string; revision: number; title?: string; level?: QuizLevel | null; actor: AuditActor },
): Promise<DraftMutation> {
  return withTransaction(pool, async (tx) => {
    const locked = await lockDraft(tx, input.versionId, input.revision)

    if (input.title === undefined && input.level === undefined) {
      return { revision: locked.revision }
    }

    const fields: string[] = []

    if (input.title !== undefined) {
      await tx.query(`UPDATE test_version SET title = $2 WHERE id = $1`, [input.versionId, input.title])
      fields.push("title")
    }

    if (input.level !== undefined) {
      await tx.query(`UPDATE test_version SET level = $2 WHERE id = $1`, [input.versionId, input.level])
      fields.push("level")
    }

    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "draft_updated", resourceType: "test_version", resourceId: input.versionId, metadata: { fields },
    })

    return { revision }
  })
}

export function addSection(
  pool: pg.Pool,
  input: { versionId: string; revision: number; section: AddSectionInput; actor: AuditActor },
): Promise<{ id: string; revision: number }> {
  return withTransaction(pool, async (tx) => {
    await lockDraft(tx, input.versionId, input.revision)

    const s = input.section
    const next = await tx.query<{ n: number }>(
      `SELECT COALESCE(max(ordinal), 0) + 1 AS n FROM test_section WHERE test_version_id = $1`,
      [input.versionId],
    )
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO test_section (test_version_id, ordinal, title, type, duration_seconds, navigation,
                                 allow_answer_change, default_max_plays, default_allow_pause, default_allow_seek)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [input.versionId, next.rows[0].n, s.title, s.type, s.durationSeconds, s.navigation, s.allowAnswerChange,
       s.playback?.maxPlays ?? null, s.playback ? s.playback.allowPause : null, s.playback ? s.playback.allowSeek : null],
    )
    const [{ id }] = rows

    for (const [index, text] of (s.instructions ?? []).entries()) {
      // eslint-disable-next-line no-await-in-loop
      await tx.query(`INSERT INTO section_instruction (test_section_id, ordinal, text) VALUES ($1,$2,$3)`, [id, index + 1, text])
    }

    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "section_added", resourceType: "test_section", resourceId: id, metadata: { title: s.title, type: s.type },
    })

    return { id, revision }
  })
}

export function updateSection(
  pool: pg.Pool,
  input: { versionId: string; sectionId: string; revision: number; changes: UpdateSectionInput; actor: AuditActor },
): Promise<DraftMutation> {
  return withTransaction(pool, async (tx) => {
    const locked = await lockDraft(tx, input.versionId, input.revision)

    await loadSection(tx, input.versionId, input.sectionId)

    const c = input.changes
    const fields = Object.keys(c).filter((key) => c[key as keyof typeof c] !== undefined)

    if (fields.length === 0) {
      return { revision: locked.revision }
    }

    const sets: string[] = []
    const values: unknown[] = [input.sectionId]
    const set = (column: string, value: unknown): void => {
      values.push(value)
      sets.push(`${column} = $${values.length}`)
    }

    const scalars: Array<[string, unknown]> = [
      ["title", c.title],
      ["type", c.type],
      ["duration_seconds", c.durationSeconds],
      ["navigation", c.navigation],
      ["allow_answer_change", c.allowAnswerChange],
    ]

    for (const [column, value] of scalars) {
      if (value !== undefined) {
        set(column, value)
      }
    }

    if (c.playback !== undefined) {
      set("default_max_plays", c.playback?.maxPlays ?? null)
      set("default_allow_pause", c.playback ? c.playback.allowPause : null)
      set("default_allow_seek", c.playback ? c.playback.allowSeek : null)

      const stimuli = await tx.query<{ max_plays: number | null; allow_pause: boolean | null; allow_seek: boolean | null }>(
        `SELECT s.max_plays, s.allow_pause, s.allow_seek
           FROM question_group g JOIN stimulus s ON s.id = g.stimulus_id
          WHERE g.test_section_id = $1`,
        [input.sectionId],
      )

      for (const stimulus of stimuli.rows) {
        const refused = loosenedBy(c.playback, { maxPlays: stimulus.max_plays, allowPause: stimulus.allow_pause, allowSeek: stimulus.allow_seek }, input.sectionId)

        if (refused) {
          throw refused
        }
      }
    }

    if (sets.length > 0) {
      await tx.query(`UPDATE test_section SET ${sets.join(", ")} WHERE id = $1`, values)
    }

    if (c.instructions !== undefined) {
      await tx.query(`DELETE FROM section_instruction WHERE test_section_id = $1`, [input.sectionId])

      for (const [index, text] of c.instructions.entries()) {
        // eslint-disable-next-line no-await-in-loop
        await tx.query(`INSERT INTO section_instruction (test_section_id, ordinal, text) VALUES ($1,$2,$3)`, [input.sectionId, index + 1, text])
      }
    }

    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "section_updated", resourceType: "test_section", resourceId: input.sectionId,
      metadata: { fields },
    })

    return { revision }
  })
}

async function deleteGroups(tx: PgQueryable, groupIds: string[]): Promise<void> {
  if (groupIds.length === 0) {
    return
  }

  const stimuli = await tx.query<{ stimulus_id: string | null }>(
    `SELECT DISTINCT stimulus_id FROM question_group WHERE id = ANY($1::uuid[])`,
    [groupIds],
  )

  await tx.query(`DELETE FROM question WHERE question_group_id = ANY($1::uuid[])`, [groupIds])
  await tx.query(`DELETE FROM question_group WHERE id = ANY($1::uuid[])`, [groupIds])

  for (const row of stimuli.rows) {
    // eslint-disable-next-line no-await-in-loop
    await dropStimulusIfUnused(tx, row.stimulus_id)
  }
}

export function removeSection(
  pool: pg.Pool,
  input: { versionId: string; sectionId: string; revision: number; actor: AuditActor },
): Promise<DraftMutation> {
  return withTransaction(pool, async (tx) => {
    await lockDraft(tx, input.versionId, input.revision)
    await loadSection(tx, input.versionId, input.sectionId)

    const groups = await tx.query<{ id: string }>(`SELECT id FROM question_group WHERE test_section_id = $1`, [input.sectionId])

    await deleteGroups(tx, groups.rows.map((g) => g.id))
    await tx.query(`DELETE FROM test_section WHERE id = $1`, [input.sectionId])
    await renumber(tx, input.versionId)

    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "section_removed", resourceType: "test_section", resourceId: input.sectionId,
    })

    return { revision }
  })
}

export function addGroup(
  pool: pg.Pool,
  input: { versionId: string; revision: number; sectionId: string; stimulus?: StimulusInput; actor: AuditActor },
): Promise<{ id: string; revision: number }> {
  return withTransaction(pool, async (tx) => {
    await lockDraft(tx, input.versionId, input.revision)

    const { playback } = await loadSection(tx, input.versionId, input.sectionId)
    const refused = input.stimulus ? loosenedBy(playback, input.stimulus, input.sectionId) : null

    if (refused) {
      throw refused
    }

    const stimulusId = input.stimulus ? await insertStimulus(tx, input.versionId, input.stimulus) : null
    const next = await tx.query<{ n: number }>(
      `SELECT COALESCE(max(ordinal), 0) + 1 AS n FROM question_group WHERE test_section_id = $1`,
      [input.sectionId],
    )
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO question_group (test_version_id, test_section_id, stimulus_id, ordinal)
       VALUES ($1,$2,$3,$4) RETURNING id`,
      [input.versionId, input.sectionId, stimulusId, next.rows[0].n],
    )
    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "group_added", resourceType: "question_group", resourceId: rows[0].id, metadata: { sectionId: input.sectionId },
    })

    return { id: rows[0].id, revision }
  })
}

interface GroupRow {
  test_section_id: string
  stimulus_id: string | null
}

async function loadGroup(tx: PgQueryable, versionId: string, groupId: string): Promise<GroupRow> {
  const { rows } = await tx.query<GroupRow>(
    `SELECT test_section_id, stimulus_id FROM question_group WHERE id = $1 AND test_version_id = $2 FOR UPDATE`,
    [groupId, versionId],
  )

  if (rows.length === 0) {
    throw new DraftNodeNotFoundError("group", groupId)
  }

  return rows[0]
}

export function updateGroup(
  pool: pg.Pool,
  input: { versionId: string; groupId: string; revision: number; stimulus: StimulusInput | null; actor: AuditActor },
): Promise<DraftMutation> {
  return withTransaction(pool, async (tx) => {
    await lockDraft(tx, input.versionId, input.revision)

    const group = await loadGroup(tx, input.versionId, input.groupId)
    const { playback } = await loadSection(tx, input.versionId, group.test_section_id)
    const refused = input.stimulus ? loosenedBy(playback, input.stimulus, group.test_section_id) : null

    if (refused) {
      throw refused
    }

    const stimulusId = input.stimulus ? await insertStimulus(tx, input.versionId, input.stimulus) : null

    await tx.query(`UPDATE question_group SET stimulus_id = $2 WHERE id = $1`, [input.groupId, stimulusId])
    await dropStimulusIfUnused(tx, group.stimulus_id)

    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "group_updated", resourceType: "question_group", resourceId: input.groupId,
      metadata: { stimulus: input.stimulus ? input.stimulus.type : null },
    })

    return { revision }
  })
}

export function removeGroup(
  pool: pg.Pool,
  input: { versionId: string; groupId: string; revision: number; actor: AuditActor },
): Promise<DraftMutation> {
  return withTransaction(pool, async (tx) => {
    await lockDraft(tx, input.versionId, input.revision)
    await loadGroup(tx, input.versionId, input.groupId)
    await deleteGroups(tx, [input.groupId])
    await renumber(tx, input.versionId)

    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "group_removed", resourceType: "question_group", resourceId: input.groupId,
    })

    return { revision }
  })
}
