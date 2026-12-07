/* eslint-disable max-classes-per-file -- Draft mutation errors share this repository boundary. */
import { isDeepStrictEqual } from "node:util"
import { withTransaction } from "@liam-workspace/node-postgres"
import {
  blocksText,
  draftQuestionPatchSchema,
  type AdminQuestion,
  type DraftQuestionPatch,
} from "@pp/common"
import type pg from "pg"

import { type AuditActor } from "./admin-audit.repository.js"
import { commitChange } from "./draft-content.repository.js"
import { assertFigureAgrees } from "./draft-questions.repository.js"
import {
  DraftQuestionNotFoundError,
  DraftVersionNotFoundError,
  MathQuestionLockedError,
  PublishedVersionMutationError,
} from "./draft-errors.js"
import { lockDraft } from "./draft-lock.repository.js"

export { DraftQuestionNotFoundError, PublishedVersionMutationError }

/** A choice id in a patch must belong to this question, once. */
export class InvalidDraftChoicesError extends Error {}

/** Flat text cannot safely replace multiple rich text fragments. */
export class AmbiguousDraftTextError extends Error {}

interface ChoiceRow {
  id: string
  label: string
  label_blocks: StoredBlock[] | null
  ordinal: number
  is_correct: boolean
  image_svg: string | null
}

interface StoredBlock {
  kind: string
  [key: string]: unknown
}

function synchronizeTextBlocks(
  blocks: StoredBlock[] | null,
  previousValue: string,
  value: string,
): string | null {
  if (value === previousValue) {
    return null
  }

  const existing = blocks ?? []
  const textBlocks = existing.filter((block) => block.kind === "text")

  if (textBlocks.length > 1) {
    throw new AmbiguousDraftTextError(
      "Cannot edit flat text with multiple text blocks",
    )
  }

  if (textBlocks.length === 0) {
    return JSON.stringify([...existing, { kind: "text", value }])
  }

  return JSON.stringify(
    existing.map((block) =>
      block.kind === "text" ? { ...block, value } : block,
    ),
  )
}


interface CurrentQuestion {
  prompt: string
  prompt_blocks: StoredBlock[] | null
  figure: unknown
  type: string
  points: number
  section_id: string
}

/** Whether the sent choice list differs from the stored one in any way that writes a row. */
function choicesChanged(
  sent: NonNullable<DraftQuestionPatch["choices"]>,
  stored: ChoiceRow[],
): boolean {
  return (
    sent.length !== stored.length ||
    sent.some((choice, index) => {
      const row = stored[index]

      return (
        choice.id?.toLowerCase() !== row.id ||
        choice.label !== row.label ||
        choice.isCorrect !== row.is_correct ||
        (choice.labelBlocks !== undefined &&
          !isDeepStrictEqual(choice.labelBlocks.length > 0 ? choice.labelBlocks : null, row.label_blocks)) ||
        (choice.imageSvg !== undefined && choice.imageSvg !== row.image_svg)
      )
    })
  )
}

export function patchDraftQuestion(
  pool: pg.Pool,
  input: { versionId: string; questionId: string; patch: DraftQuestionPatch; actor?: AuditActor },
): Promise<AdminQuestion & { revision: number }> {
  const patch = draftQuestionPatchSchema.parse(input.patch)

  return withTransaction(pool, async (tx) => {
    // Publication takes this same lock before validating. Whichever operation
    // acquires it first completes before the other checks the version's state.
    const locked = await lockDraft(tx, input.versionId, patch.revision).catch((error: unknown) => {
      throw error instanceof DraftVersionNotFoundError
        ? new DraftQuestionNotFoundError(input.versionId)
        : error
    })

    const { rows: questions } = await tx.query<CurrentQuestion>(
      `SELECT q.prompt, q.prompt_blocks, q.figure, q.type, q.points, g.test_section_id AS section_id
         FROM question q JOIN question_group g ON g.id = q.question_group_id
        WHERE q.id = $1 AND q.test_version_id = $2 FOR UPDATE OF q`,
      [input.questionId, input.versionId],
    )

    if (questions.length === 0) {
      throw new DraftQuestionNotFoundError(input.questionId)
    }

    const math = await tx.query(`SELECT 1 FROM question_math WHERE question_id = $1`, [input.questionId])

    if (math.rows.length > 0) {
      throw new MathQuestionLockedError(input.questionId)
    }

    const [current] = questions
    const { rows: choices } = await tx.query<ChoiceRow>(
      `SELECT id, label, label_blocks, ordinal, is_correct, image_svg FROM choice
        WHERE question_id = $1 ORDER BY ordinal FOR UPDATE`,
      [input.questionId],
    )
    const byId = new Map(choices.map((choice) => [choice.id, choice]))
    const keep = new Set<string>()

    for (const choice of patch.choices ?? []) {
      const id = choice.id?.toLowerCase()

      if (id !== undefined && (!byId.has(id) || keep.has(id))) {
        throw new InvalidDraftChoicesError(input.questionId)
      }

      if (id !== undefined) {
        keep.add(id)
      }
    }

    // What the question will be, checked BEFORE any row is written.
    let { prompt } = current
    let setBlocks: { value: string | null } | null = null

    if (patch.promptBlocks !== undefined) {
      const blocks = patch.promptBlocks && patch.promptBlocks.length > 0 ? patch.promptBlocks : null

      prompt = patch.prompt ?? (blocks ? blocksText(blocks) : current.prompt)

      if (!isDeepStrictEqual(blocks, current.prompt_blocks)) {
        setBlocks = { value: blocks === null ? null : JSON.stringify(blocks) }
      }
    } else if (patch.prompt !== undefined && patch.prompt !== current.prompt) {
      const { prompt: sent = current.prompt } = patch
      const synced = synchronizeTextBlocks(current.prompt_blocks, current.prompt, sent)

      prompt = sent

      if (synced !== null) {
        setBlocks = { value: synced }
      }
    }

    const { figure = current.figure } = patch
    const nextChoices = patch.choices ?? choices.map((choice) => ({ label: choice.label, isCorrect: choice.is_correct }))

    assertFigureAgrees({ id: input.questionId, prompt, choices: nextChoices, figure }, current.section_id)

    const sets: string[] = []
    const values: unknown[] = [input.questionId]
    const set = (column: string, value: unknown, cast = ""): void => {
      values.push(value)
      sets.push(`${column} = $${values.length}${cast}`)
    }

    if (prompt !== current.prompt) {
      set("prompt", prompt)
    }

    if (setBlocks !== null) {
      set("prompt_blocks", setBlocks.value, "::jsonb")
    }

    if (patch.type !== undefined && patch.type !== current.type) {
      set("type", patch.type)
    }

    if (patch.points !== undefined && patch.points !== current.points) {
      set("points", patch.points)
    }

    if (patch.figure !== undefined && !isDeepStrictEqual(patch.figure, current.figure)) {
      set("figure", patch.figure === null ? null : JSON.stringify(patch.figure), "::jsonb")
    }

    const { rows: storedTags } = await tx.query<{ tag: string }>(
      `SELECT tag FROM question_tag WHERE question_id = $1 ORDER BY ordinal`,
      [input.questionId],
    )
    const tagsChanged = patch.tags !== undefined && !isDeepStrictEqual(patch.tags, storedTags.map((t) => t.tag))
    const listChanged = patch.choices !== undefined && choicesChanged(patch.choices, choices)

    if (sets.length > 0) {
      await tx.query(`UPDATE question SET ${sets.join(", ")} WHERE id = $1`, values)
    }

    if (tagsChanged && patch.tags !== undefined) {
      await tx.query(`DELETE FROM question_tag WHERE question_id = $1`, [input.questionId])

      for (const [index, tag] of patch.tags.entries()) {
        // eslint-disable-next-line no-await-in-loop -- Ordered writes share one transaction connection.
        await tx.query(
          `INSERT INTO question_tag (question_id, ordinal, tag) VALUES ($1,$2,$3)`,
          [input.questionId, index + 1, tag],
        )
      }
    }

    if (listChanged && patch.choices !== undefined) {
      await tx.query(`DELETE FROM choice WHERE question_id = $1 AND NOT (id = ANY($2::uuid[]))`, [
        input.questionId,
        [...keep],
      ])
      // The ordinal constraint is immediate. Vacate every surviving row past the
      // new positions first, so a swap or an insert never collides.
      const offset = Math.max(0, ...choices.map((choice) => choice.ordinal)) + patch.choices.length
      await tx.query(`UPDATE choice SET ordinal = ordinal + $2 WHERE question_id = $1`, [
        input.questionId,
        offset,
      ])

      for (const [index, choice] of patch.choices.entries()) {
        const existing = choice.id === undefined ? undefined : byId.get(choice.id.toLowerCase())
        let blocks: string | null = null

        if (choice.labelBlocks !== undefined) {
          blocks = choice.labelBlocks.length > 0 ? JSON.stringify(choice.labelBlocks) : null
        } else if (existing) {
          blocks = synchronizeTextBlocks(existing.label_blocks, existing.label, choice.label)
        }

        if (existing) {
          // eslint-disable-next-line no-await-in-loop -- Ordered writes share one transaction connection.
          await tx.query(
            `UPDATE choice SET ordinal = $3, label = $4, is_correct = $5,
              label_blocks = CASE WHEN $7 THEN label_blocks ELSE $6::jsonb END,
              image_svg = CASE WHEN $8 THEN image_svg ELSE $9::text END
              WHERE question_id = $1 AND id = $2`,
            [
              input.questionId,
              existing.id,
              index + 1,
              choice.label,
              choice.isCorrect,
              blocks,
              choice.labelBlocks === undefined && choice.label === existing.label,
              choice.imageSvg === undefined,
              choice.imageSvg ?? null,
            ],
          )
        } else {
          // eslint-disable-next-line no-await-in-loop -- Ordered writes share one transaction connection.
          await tx.query(
            `INSERT INTO choice (question_id, ordinal, label, is_correct, image_svg, label_blocks)
             VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
            [input.questionId, index + 1, choice.label, choice.isCorrect, choice.imageSvg ?? null, blocks],
          )
        }
      }
    }

    const { rows: finalChoices } = await tx.query<{ id: string; label: string; is_correct: boolean }>(
      `SELECT id, label, is_correct FROM choice WHERE question_id = $1 ORDER BY ordinal`,
      [input.questionId],
    )
    // An edit that changes nothing is a no-op: no revision, no audit row.
    const changed = sets.length > 0 || tagsChanged || listChanged
    const revision = changed
      ? await commitChange(tx, input.versionId, input.actor, {
          action: "draft_question_updated",
          resourceType: "question",
          resourceId: input.questionId,
        })
      : locked.revision

    return {
      id: input.questionId,
      prompt,
      choices: finalChoices.map((c) => ({ id: c.id, label: c.label, isCorrect: c.is_correct })),
      revision,
    }
  })
}
