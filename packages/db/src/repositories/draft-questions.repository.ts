import { randomBytes } from "node:crypto"
import { withTransaction, type PgQueryable } from "@liam-workspace/node-postgres"
import { figureProblem, type AddQuestionInput, type DraftMutation } from "@pp/common"
import type pg from "pg"
import { type AuditActor } from "./admin-audit.repository.js"
import { commitChange, renumber } from "./draft-content.repository.js"
import {
  DraftNodeNotFoundError,
  DraftQuestionNotFoundError,
  DraftRuleError,
  QuestionKeyTakenError,
} from "./draft-errors.js"
import { lockDraft } from "./draft-lock.repository.js"

export function newQuestionKey(): string {
  return `q-${randomBytes(6).toString("hex")}`
}

/** Throws `DraftRuleError` when the figure is malformed or disagrees with the marked answer. */
export function assertFigureAgrees(
  question: {
    id?: string
    prompt: string
    choices: ReadonlyArray<{ label: string; isCorrect: boolean }>
    figure: unknown
  },
  sectionId?: string,
): void {
  const problem = figureProblem(question)

  if (problem) {
    throw new DraftRuleError([
      {
        rule: problem.rule,
        detail: problem.detail,
        ...(question.id ? { questionId: question.id } : {}),
        ...(sectionId ? { sectionId } : {}),
      },
    ])
  }
}

const isUnique = (error: unknown, constraint: string): boolean => {
  const driver = error as { code?: unknown; constraint?: unknown } | null | undefined

  return driver?.code === "23505" && driver.constraint === constraint
}

export async function addQuestion(
  pool: pg.Pool,
  input: {
    versionId: string
    revision: number
    groupId: string
    question: AddQuestionInput
    actor: AuditActor
  },
): Promise<{ id: string; questionKey: string; revision: number }> {
  try {
    return await withTransaction(pool, async (tx) => {
      await lockDraft(tx, input.versionId, input.revision)

      const group = await tx.query<{ test_section_id: string }>(
        `SELECT test_section_id FROM question_group WHERE id = $1 AND test_version_id = $2 FOR UPDATE`,
        [input.groupId, input.versionId],
      )

      if (group.rows.length === 0) {
        throw new DraftNodeNotFoundError("group", input.groupId)
      }

      const q = input.question

      assertFigureAgrees(
        { prompt: q.prompt, choices: q.choices, figure: q.figure },
        group.rows[0].test_section_id,
      )

      const questionKey = q.questionKey ?? newQuestionKey()
      const next = await tx.query<{ n: number }>(
        `SELECT COALESCE(max(ordinal), 0) + 1 AS n FROM question WHERE test_version_id = $1`,
        [input.versionId],
      )
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO question (test_version_id, question_group_id, question_key, ordinal, prompt,
                               type, points, prompt_blocks, figure)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb) RETURNING id`,
        [
          input.versionId,
          input.groupId,
          questionKey,
          next.rows[0].n,
          q.prompt,
          q.type,
          q.points,
          q.promptBlocks ? JSON.stringify(q.promptBlocks) : null,
          q.figure === undefined || q.figure === null ? null : JSON.stringify(q.figure),
        ],
      )
      const [{ id }] = rows

      for (const [index, c] of q.choices.entries()) {
        // eslint-disable-next-line no-await-in-loop -- Ordered writes share one transaction connection.
        await tx.query(
          `INSERT INTO choice (question_id, ordinal, label, is_correct, image_svg, label_blocks)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
          [
            id,
            index + 1,
            c.label,
            c.isCorrect,
            c.imageSvg ?? null,
            c.labelBlocks?.length ? JSON.stringify(c.labelBlocks) : null,
          ],
        )
      }

      for (const [index, tag] of (q.tags ?? []).entries()) {
        // eslint-disable-next-line no-await-in-loop -- Ordered writes share one transaction connection.
        await tx.query(
          `INSERT INTO question_tag (question_id, ordinal, tag) VALUES ($1,$2,$3)`,
          [id, index + 1, tag],
        )
      }

      await renumber(tx, input.versionId)

      const revision = await commitChange(tx, input.versionId, input.actor, {
        action: "question_added",
        resourceType: "question",
        resourceId: id,
        metadata: { groupId: input.groupId, questionKey },
      })

      return { id, questionKey, revision }
    })
  } catch (error) {
    if (isUnique(error, "question_unique_key")) {
      throw new QuestionKeyTakenError(input.question.questionKey ?? "")
    }

    throw error
  }
}

export function removeQuestion(
  pool: pg.Pool,
  input: { versionId: string; questionId: string; revision: number; actor: AuditActor },
): Promise<DraftMutation> {
  return withTransaction(pool, async (tx: PgQueryable) => {
    await lockDraft(tx, input.versionId, input.revision)

    const found = await tx.query<{ question_key: string }>(
      `SELECT question_key FROM question WHERE id = $1 AND test_version_id = $2 FOR UPDATE`,
      [input.questionId, input.versionId],
    )

    if (found.rows.length === 0) {
      throw new DraftQuestionNotFoundError(input.questionId)
    }

    await tx.query(`DELETE FROM question WHERE id = $1`, [input.questionId])
    await renumber(tx, input.versionId)

    const revision = await commitChange(tx, input.versionId, input.actor, {
      action: "question_removed",
      resourceType: "question",
      resourceId: input.questionId,
      metadata: { questionKey: found.rows[0].question_key },
    })

    return { revision }
  })
}
