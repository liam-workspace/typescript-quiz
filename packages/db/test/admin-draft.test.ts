import { randomUUID } from "node:crypto"
import type pg from "pg"
import { describe, expect, it } from "vitest"
import {
  DraftQuestionNotFoundError,
  InvalidDraftChoicesError,
  PublishedVersionMutationError,
  importTestDocument,
  patchDraftQuestion,
} from "../src/admin.js"
import { withDatabase } from "./helpers/database.js"

async function insertDraft(pool: pg.Pool) {
  const { versionId } = await importTestDocument(pool, {
    title: "Draft editing",
    slug: `draft-edit-${randomUUID()}`,
    durationSeconds: 60,
    sections: [
      {
        title: "Reading",
        type: "reading",
        durationSeconds: 60,
        navigation: "free",
        allowAnswerChange: true,
        instructions: [],
        playback: null,
        groups: [
          {
            questions: [1, 2].map((n) => ({
              questionKey: `q${n}`,
              prompt: `Question ${n}?`,
              type: "single_choice" as const,
              points: 1,
              choices: [
                { label: "Yes", isCorrect: true },
                { label: "No", isCorrect: false },
              ],
            })),
          },
        ],
      },
    ],
  })
  const { rows: questions } = await pool.query<{ id: string }>(
    `SELECT id FROM question WHERE test_version_id = $1 ORDER BY ordinal`,
    [versionId],
  )
  const questionId = questions[0].id
  const { rows: choices } = await pool.query<{
    id: string
    label: string
    isCorrect: boolean
  }>(
    `SELECT id, label, is_correct AS "isCorrect" FROM choice WHERE question_id = $1 ORDER BY ordinal`,
    [questionId],
  )

  return { versionId, questionId, otherQuestionId: questions[1].id, choices }
}

async function readQuestion(pool: pg.Pool, questionId: string) {
  const { rows } = await pool.query<{
    prompt: string
    id: string
    ordinal: number
    label: string
    is_correct: boolean
    image_svg: string | null
    prompt_blocks: unknown[] | null
    label_blocks: unknown[] | null
  }>(
    `SELECT q.prompt, q.prompt_blocks, c.id, c.ordinal, c.label,
            c.label_blocks, c.is_correct, c.image_svg
       FROM question q JOIN choice c ON c.question_id = q.id
      WHERE q.id = $1 ORDER BY c.ordinal`,
    [questionId],
  )

  return rows
}

type HeadInput = Omit<Parameters<typeof patchDraftQuestion>[1], "patch"> & {
  patch: Omit<Parameters<typeof patchDraftQuestion>[1]["patch"], "revision"> & { revision?: number }
}

async function patchHead(pool: pg.Pool, input: HeadInput) {
  const { rows } = await pool.query<{ revision: number }>(`SELECT revision FROM test_version WHERE id = $1`, [input.versionId])

  return patchDraftQuestion(pool, { ...input, patch: { revision: rows[0]?.revision ?? 1, ...input.patch } })
}

describe("patchDraftQuestion", () => {
  it("holds the publication lock throughout prompt and choice writes", async () => {
    await withDatabase(async (pool) => {
      const f = await insertDraft(pool)
      const editor = await pool.connect()
      const publisher = await pool.connect()
      let checkedWrites = 0
      const interceptedEditor = {
        query: async (...args: Parameters<pg.PoolClient["query"]>) => {
          const [statement] = args

          if (
            typeof statement === "string" &&
            /^UPDATE (question|choice)\b/.test(statement)
          ) {
            await expect(
              publisher.query(
                "SELECT id FROM test_version WHERE id = $1 FOR UPDATE NOWAIT",
                [f.versionId],
              ),
            ).rejects.toMatchObject({ code: "55P03" })
            checkedWrites += 1
          }

          return Promise.resolve(editor.query(...args))
        },
        release: editor.release.bind(editor),
      } as pg.PoolClient

      try {
        const result = await patchDraftQuestion(
          {
            connect: () => Promise.resolve(interceptedEditor),
          } as pg.Pool,
          {
            ...f,
            patch: {
              revision: 1,
              prompt: "Locked question?",
              choices: [...f.choices].reverse(),
            },
          },
        )
        expect(result.prompt).toBe("Locked question?")
        expect(checkedWrites).toBe(4)
        await expect(
          publisher.query(
            "SELECT id FROM test_version WHERE id = $1 FOR UPDATE NOWAIT",
            [f.versionId],
          ),
        ).resolves.toMatchObject({ rowCount: 1 })
      } finally {
        publisher.release()
      }
    })
  }, 120_000)

  it("synchronizes flat text and blocks while preserving choice IDs, images, and other block fields", async () => {
    await withDatabase(async (pool) => {
      const f = await insertDraft(pool)
      const image =
        '<svg xmlns="http://www.w3.org/2000/svg"><circle r="5"/></svg>'
      await pool.query(`UPDATE question SET prompt_blocks = $1 WHERE id = $2`, [
        JSON.stringify([
          { kind: "text", value: "Question 1?", language: "en" },
          { kind: "math", value: "x + 1", display: true },
        ]),
        f.questionId,
      ])
      await pool.query(
        `UPDATE choice SET image_svg = $1, label_blocks = $2 WHERE id = $3`,
        [
          image,
          JSON.stringify([
            { kind: "image", value: "diagram.svg", alt: "Diagram" },
            { kind: "text", value: "Yes", language: "en" },
          ]),
          f.choices[0].id,
        ],
      )
      const patch = {
        prompt: "Updated question?",
        choices: [
          { id: f.choices[1].id, label: "Second first", isCorrect: true },
          { id: f.choices[0].id, label: "First second", isCorrect: false },
        ],
      }
      expect(await patchHead(pool, { ...f, patch })).toMatchObject({
        id: f.questionId,
        prompt: "Updated question?",
        choices: patch.choices,
      })
      expect(await readQuestion(pool, f.questionId)).toEqual([
        {
          prompt: "Updated question?",
          prompt_blocks: [
            { kind: "text", value: "Updated question?", language: "en" },
            { kind: "math", value: "x + 1", display: true },
          ],
          id: f.choices[1].id,
          ordinal: 1,
          label: "Second first",
          label_blocks: [{ kind: "text", value: "Second first" }],
          is_correct: true,
          image_svg: null,
        },
        {
          prompt: "Updated question?",
          prompt_blocks: [
            { kind: "text", value: "Updated question?", language: "en" },
            { kind: "math", value: "x + 1", display: true },
          ],
          id: f.choices[0].id,
          ordinal: 2,
          label: "First second",
          label_blocks: [
            { kind: "image", value: "diagram.svg", alt: "Diagram" },
            { kind: "text", value: "First second", language: "en" },
          ],
          is_correct: false,
          image_svg: image,
        },
      ])
    })
  }, 120_000)

  it("preserves interleaved blocks during unchanged text and choice reorder", async () => {
    await withDatabase(async (pool) => {
      const f = await insertDraft(pool)
      const promptBlocks = [
        { kind: "text", value: "Question ", language: "en" },
        { kind: "math", value: "1", display: true },
        { kind: "text", value: "?", emphasis: true },
      ]
      const labelBlocks = [
        { kind: "text", value: "Y" },
        { kind: "image", value: "diagram.svg", alt: "diagram" },
        { kind: "text", value: "es", language: "en" },
      ]
      await pool.query(`UPDATE question SET prompt_blocks = $1 WHERE id = $2`, [
        JSON.stringify(promptBlocks),
        f.questionId,
      ])
      await pool.query(`UPDATE choice SET label_blocks = $1 WHERE id = $2`, [
        JSON.stringify(labelBlocks),
        f.choices[0].id,
      ])
      await patchHead(pool, {
        ...f,
        patch: {
          prompt: "Question 1?",
          choices: [
            { ...f.choices[1], isCorrect: true },
            { ...f.choices[0], isCorrect: false },
          ],
        },
      })
      const rows = await readQuestion(pool, f.questionId)
      expect(rows[0]).toMatchObject({ id: f.choices[1].id, is_correct: true })
      expect(rows[1]).toMatchObject({ id: f.choices[0].id, is_correct: false })
      expect(rows[0].prompt_blocks).toEqual(promptBlocks)
      expect(rows[1].label_blocks).toEqual(labelBlocks)
      expect(rows[0].label_blocks).toBeNull()
    })
  }, 120_000)

  it("rejects ambiguous prompt and choice edits without partial writes", async () => {
    await withDatabase(async (pool) => {
      const f = await insertDraft(pool)
      const blocks = JSON.stringify([
        { kind: "text", value: "first" },
        { kind: "math", value: "x" },
        { kind: "text", value: "last" },
      ])
      await pool.query(`UPDATE question SET prompt_blocks = $1 WHERE id = $2`, [
        blocks,
        f.questionId,
      ])
      await pool.query(`UPDATE choice SET label_blocks = $1 WHERE id = $2`, [
        blocks,
        f.choices[0].id,
      ])
      const before = await readQuestion(pool, f.questionId)
      await expect(
        patchHead(pool, {
          ...f,
          patch: { prompt: "Changed?", choices: [...f.choices].reverse() },
        }),
      ).rejects.toThrow("Cannot edit flat text with multiple text blocks")
      expect(await readQuestion(pool, f.questionId)).toEqual(before)
      await expect(
        patchHead(pool, {
          ...f,
          patch: {
            choices: [f.choices[1], { ...f.choices[0], label: "Changed" }],
          },
        }),
      ).rejects.toThrow("Cannot edit flat text with multiple text blocks")
      expect(await readQuestion(pool, f.questionId)).toEqual(before)
    })
  }, 120_000)

  it("supports prompt-only and choices-only patches without changing omitted fields", async () => {
    await withDatabase(async (pool) => {
      const f = await insertDraft(pool)
      expect(
        await patchHead(pool, {
          ...f,
          patch: { prompt: "Prompt only?" },
        }),
      ).toMatchObject({
        id: f.questionId,
        prompt: "Prompt only?",
        choices: f.choices,
      })
      expect(await readQuestion(pool, f.questionId)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            prompt_blocks: [{ kind: "text", value: "Prompt only?" }],
            label_blocks: null,
          }),
        ]),
      )
      const choices = [...f.choices].reverse()
      expect(
        await patchHead(pool, { ...f, patch: { choices } }),
      ).toMatchObject({
        id: f.questionId,
        prompt: "Prompt only?",
        choices,
      })
    })
  }, 120_000)

  it("adds canonical text to empty and non-text-only blocks", async () => {
    await withDatabase(async (pool) => {
      const f = await insertDraft(pool)
      await pool.query(
        `UPDATE question SET prompt_blocks = '[]' WHERE id = $1`,
        [f.questionId],
      )
      await pool.query(
        `UPDATE choice SET label_blocks = '[{"kind":"math","value":"2"}]' WHERE id = $1`,
        [f.choices[0].id],
      )
      await patchHead(pool, {
        ...f,
        patch: {
          prompt: "New text?",
          choices: [{ ...f.choices[0], label: "New label" }, f.choices[1]],
        },
      })
      const rows = await readQuestion(pool, f.questionId)
      expect(rows[0].prompt_blocks).toEqual([
        { kind: "text", value: "New text?" },
      ])
      expect(rows[0].label_blocks).toEqual([
        { kind: "math", value: "2" },
        { kind: "text", value: "New label" },
      ])
    })
  }, 120_000)

  it("rejects a question belonging to a different version without changing it", async () => {
    await withDatabase(async (pool) => {
      const f = await insertDraft(pool)
      const other = await insertDraft(pool)
      const before = await readQuestion(pool, f.questionId)
      await expect(
        patchHead(pool, {
          ...f,
          versionId: other.versionId,
          patch: { prompt: "Wrong version?" },
        }),
      ).rejects.toBeInstanceOf(DraftQuestionNotFoundError)
      expect(await readQuestion(pool, f.questionId)).toEqual(before)
    })
  }, 120_000)

  it("rejects an unknown version or question", async () => {
    await withDatabase(async (pool) => {
      const f = await insertDraft(pool)
      await expect(
        patchHead(pool, {
          ...f,
          versionId: randomUUID(),
          patch: { prompt: "Unknown version?" },
        }),
      ).rejects.toBeInstanceOf(DraftQuestionNotFoundError)
      await expect(
        patchHead(pool, {
          ...f,
          questionId: randomUUID(),
          patch: { prompt: "Unknown question?" },
        }),
      ).rejects.toBeInstanceOf(DraftQuestionNotFoundError)
    })
  }, 120_000)

  it("rejects all edits to a published version", async () => {
    await withDatabase(async (pool) => {
      const f = await insertDraft(pool)
      await pool.query(
        `UPDATE question SET prompt_blocks = jsonb_build_array(jsonb_build_object('kind', 'text', 'value', prompt))
          WHERE id = $1`,
        [f.questionId],
      )
      await pool.query(
        `UPDATE choice SET label_blocks = jsonb_build_array(jsonb_build_object('kind', 'text', 'value', label))
          WHERE question_id = $1`,
        [f.questionId],
      )
      await pool.query(
        `UPDATE test_version SET published_at = now() WHERE id = $1`,
        [f.versionId],
      )
      const before = await readQuestion(pool, f.questionId)
      await expect(
        patchHead(pool, {
          ...f,
          patch: {
            prompt: "Published edit?",
            choices: [...f.choices].reverse(),
          },
        }),
      ).rejects.toBeInstanceOf(PublishedVersionMutationError)
      expect(await readQuestion(pool, f.questionId)).toEqual(before)
    })
  }, 120_000)

  it("rejects foreign and duplicate choice IDs atomically", async () => {
    await withDatabase(async (pool) => {
      const f = await insertDraft(pool)
      const extra = await pool.query<{ id: string }>(
        `INSERT INTO choice (question_id, ordinal, label, is_correct)
         VALUES ($1, 3, 'Maybe', false) RETURNING id`,
        [f.questionId],
      )
      const foreign = await pool.query<{ id: string }>(
        `SELECT id FROM choice WHERE question_id = $1 ORDER BY ordinal LIMIT 1`,
        [f.otherQuestionId],
      )
      const third = { id: extra.rows[0].id, label: "Maybe", isCorrect: false }
      const before = await readQuestion(pool, f.questionId)
      // Each rejection must finish before the next scenario reads the same rows.
      /* eslint-disable no-await-in-loop */
      for (const choices of [
        [...f.choices, { ...third, id: foreign.rows[0].id }],
        [...f.choices, f.choices[0]],
      ]) {
        await expect(
          patchHead(pool, {
            ...f,
            patch: { prompt: "Must roll back?", choices },
          }),
        ).rejects.toBeInstanceOf(InvalidDraftChoicesError)
        expect(await readQuestion(pool, f.questionId)).toEqual(before)
      }
      /* eslint-enable no-await-in-loop */
    })
  }, 120_000)

  it("deletes a choice that is left out of the list", async () => {
    await withDatabase(async (pool) => {
      const f = await insertDraft(pool)
      const extra = await pool.query<{ id: string }>(
        `INSERT INTO choice (question_id, ordinal, label, is_correct)
         VALUES ($1, 3, 'Maybe', false) RETURNING id`,
        [f.questionId],
      )
      const out = await patchHead(pool, { ...f, patch: { choices: f.choices } })

      expect(out.choices.map((c) => c.id)).toEqual(f.choices.map((c) => c.id))
      expect((await pool.query(`SELECT 1 FROM choice WHERE id = $1`, [extra.rows[0].id])).rowCount).toBe(0)
      expect((await pool.query(`SELECT 1 FROM choice WHERE question_id = $1`, [f.questionId])).rowCount).toBe(2)
    })
  }, 120_000)

  it("rolls back the prompt and all ordered choices if a choice write fails", async () => {
    await withDatabase(async (pool) => {
      const f = await insertDraft(pool)
      const before = await readQuestion(pool, f.questionId)
      await pool.query(`
        CREATE FUNCTION reject_test_choice() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.label = 'Fail choice' THEN RAISE EXCEPTION 'choice write rejected'; END IF;
          RETURN NEW;
        END; $$;
        CREATE TRIGGER reject_test_choice BEFORE UPDATE ON choice
          FOR EACH ROW EXECUTE FUNCTION reject_test_choice();
      `)
      await expect(
        patchHead(pool, {
          ...f,
          patch: {
            prompt: "Must roll back?",
            choices: [
              { ...f.choices[1], label: "Changed first", isCorrect: true },
              { ...f.choices[0], label: "Fail choice", isCorrect: false },
            ],
          },
        }),
      ).rejects.toThrow("choice write rejected")
      expect(await readQuestion(pool, f.questionId)).toEqual(before)
    })
  }, 120_000)
})
