import { withTransaction } from "@liam-workspace/node-postgres"
import type pg from "pg"
import { describe, expect, it } from "vitest"
import {
  createQuiz,
  deleteDraft,
  deleteNeverPublishedQuiz,
  DraftChangedError,
  DraftExistsError,
  DraftVersionNotFoundError,
  importTestDocument,
  NoPublishedVersionError,
  OnlyVersionError,
  patchDraftQuestion,
  PublishedVersionMutationError,
  QuizNotFoundError,
  QuizPublishedError,
  reviseQuiz,
  setQuizArchived,
  SlugTakenError,
} from "../src/admin.js"
import { bumpDraft, lockDraft } from "../src/repositories/draft-lock.repository.js"
import { loadVersionDetail } from "../src/repositories/version-detail.repository.js"
import { withDatabase } from "./helpers/database.js"
import { ACTOR, audits, idsOf, importDraft, publish, revisionOf, simpleDoc } from "./helpers/authoring.js"

describe("draft lock and revision", () => {
  it("two writers holding revision 1: exactly one wins, the other learns revision 2", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const write = () =>
        withTransaction(pool, async (tx) => {
          await lockDraft(tx, versionId, 1)
          await new Promise<void>((resolve) => {
            setTimeout(resolve, 150)
          })

          return bumpDraft(tx, versionId)
        })

      const results = await Promise.allSettled([write(), write()])
      const won = results.filter((r) => r.status === "fulfilled")
      const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected")

      expect(won).toHaveLength(1)
      expect(lost).toHaveLength(1)
      expect(lost[0].reason).toBeInstanceOf(DraftChangedError)
      expect((lost[0].reason as DraftChangedError).revision).toBe(2)
      expect(await revisionOf(pool, versionId)).toBe(2)
    })
  }, 120_000)

  it("a writer holding the new revision succeeds after the first bump; the stale one is refused", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)

      await withTransaction(pool, async (tx) => {
        await lockDraft(tx, versionId, 1)

        return bumpDraft(tx, versionId)
      })

      await expect(withTransaction(pool, (tx) => lockDraft(tx, versionId, 1))).rejects.toBeInstanceOf(DraftChangedError)
      await expect(
        withTransaction(pool, async (tx) => {
          await lockDraft(tx, versionId, 2)

          return bumpDraft(tx, versionId)
        }),
      ).resolves.toBe(3)
    })
  }, 120_000)

  it("a question save bumps the revision once, so an old-revision writer conflicts", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { questionIds } = await idsOf(pool, versionId)

      await patchDraftQuestion(pool, { versionId, questionId: questionIds[0], patch: { revision: 1, prompt: "Changed?" }, actor: ACTOR })

      expect(await revisionOf(pool, versionId)).toBe(2)

      const stale = withTransaction(pool, (tx) => lockDraft(tx, versionId, 1))

      await expect(stale).rejects.toBeInstanceOf(DraftChangedError)
      await expect(stale).rejects.toMatchObject({ revision: 2 })
    })
  }, 120_000)

  it("refuses an unknown or published version and skips the check without a revision", async () => {
    await withDatabase(async (pool) => {
      const { versionId, testId } = await importDraft(pool)

      await expect(
        withTransaction(pool, (tx) => lockDraft(tx, "00000000-0000-4000-8000-000000000000", 1)),
      ).rejects.toBeInstanceOf(DraftVersionNotFoundError)
      await expect(
        withTransaction(pool, (tx) => lockDraft(tx, versionId, undefined)),
      ).resolves.toMatchObject({ revision: 1, version: 1 })

      await publish(pool, testId)
      await expect(
        withTransaction(pool, (tx) => lockDraft(tx, versionId, 1)),
      ).rejects.toBeInstanceOf(PublishedVersionMutationError)
    })
  }, 120_000)

  it("bumpDraft re-sums the sections into the draft duration", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)

      await pool.query(
        `INSERT INTO test_section (test_version_id, ordinal, title, type, duration_seconds, navigation, allow_answer_change)
         VALUES ($1, 2, 'Extra', 'math', 45, 'free', true)`,
        [versionId],
      )

      expect(await withTransaction(pool, (tx) => bumpDraft(tx, versionId))).toBe(2)

      const { rows } = await pool.query<{ duration_seconds: number }>(`SELECT duration_seconds FROM test_version WHERE id = $1`, [versionId])
      expect(rows[0].duration_seconds).toBe(105)
    })
  }, 120_000)
})

describe("loadVersionDetail", () => {
  it("returns the whole tree with ids, tags, instructions, stimulus and the locked flag", async () => {
    await withDatabase(async (pool) => {
      const { versionId, testId, slug } = await importDraft(pool, simpleDoc(undefined, 2))
      const { questionIds } = await idsOf(pool, versionId)

      await pool.query(
        `INSERT INTO question_math (question_id, canonical_spec, answer_spec, solution_blocks, verification_version, content_hash)
         VALUES ($1, '{}', '{}', '[{"kind":"text","value":"Because"}]', 'v1', 'h')`,
        [questionIds[0]],
      )

      const detail = await loadVersionDetail(pool, versionId)

      expect(detail).toMatchObject({
        versionId,
        testId,
        slug,
        version: 1,
        revision: 1,
        published: false,
        title: "Authoring quiz",
        level: "primary-step-1",
        durationSeconds: 60,
      })
      const [section] = detail!.sections
      const [group] = section.groups

      expect(section).toMatchObject({ title: "Reading", type: "reading", instructions: ["Read carefully."], playback: null })
      expect(group.stimulus).toMatchObject({ type: "passage", title: "Passage", bodyText: "Once upon a time.", mediaFilename: null })
      expect(group.questions.map((q) => q.questionKey)).toEqual(["q1", "q2"])
      expect(group.questions[0]).toMatchObject({ id: questionIds[0], locked: true, tags: ["tag-a"], figure: null })
      expect(group.questions[0].solutionBlocks).toEqual([{ kind: "text", value: "Because" }])
      expect(group.questions[1].locked).toBe(false)
      expect(group.questions[0].choices.map((c) => [c.label, c.isCorrect])).toEqual([["Yes", true], ["No", false]])
    })
  }, 120_000)

  it("refuses a malformed stored figure like the runner, review and export reads do", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { questionIds } = await idsOf(pool, versionId)

      await pool.query(`UPDATE question SET figure = '{"kind":"circle"}'::jsonb WHERE id = $1`, [questionIds[0]])

      await expect(loadVersionDetail(pool, versionId)).rejects.toThrow()
    })
  }, 120_000)

  it("marks a published version and returns null for an unknown one", async () => {
    await withDatabase(async (pool) => {
      const { versionId, testId } = await importDraft(pool)

      await publish(pool, testId)

      expect((await loadVersionDetail(pool, versionId))?.published).toBe(true)
      expect(await loadVersionDetail(pool, "00000000-0000-4000-8000-000000000000")).toBeNull()
    })
  }, 120_000)
})

async function candidateFor(pool: pg.Pool, versionId: string): Promise<string> {
  const request = await pool.query<{ id: string }>(
    `INSERT INTO ai_generation_request (parameters, provider, model, prompt_template_version, seed)
     VALUES ('{}', 'p', 'm', 'v1', 's') RETURNING id`,
  )
  const result = await pool.query<{ id: string }>(
    `INSERT INTO ai_generation_candidate (request_id, canonical_spec, content_hash, test_version_id)
     VALUES ($1, '{}', $2, $3) RETURNING id`,
    [request.rows[0].id, `hash-${versionId}`, versionId],
  )

  return result.rows[0].id
}

describe("create, archive, delete", () => {
  it("creates an empty draft at revision 1 with duration 0, and audits it", async () => {
    await withDatabase(async (pool) => {
      const made = await createQuiz(pool, { title: "New quiz", slug: "new-quiz", level: "primary-step-2", actor: ACTOR })

      expect(made).toMatchObject({ slug: "new-quiz", version: 1, revision: 1 })

      const { rows } = await pool.query(
        `SELECT tv.title, tv.level::text AS level, tv.duration_seconds, tv.published_at FROM test_version tv WHERE tv.id = $1`,
        [made.versionId],
      )
      expect(rows[0]).toEqual({ title: "New quiz", level: "primary-step-2", duration_seconds: 0, published_at: null })
      expect(await audits(pool)).toEqual([
        expect.objectContaining({
          action: "test_created",
          resource_type: "test",
          resource_id: made.testId,
          admin_subject: ACTOR.subject,
          metadata: { versionId: made.versionId, slug: "new-quiz", title: "New quiz", clientId: ACTOR.clientId },
        }),
      ])

      await expect(
        createQuiz(pool, { title: "Again", slug: "new-quiz", level: null, actor: ACTOR }),
      ).rejects.toBeInstanceOf(SlugTakenError)
      expect((await audits(pool)).length).toBe(1)
    })
  }, 120_000)

  it("an empty draft cannot be imported into: draft_exists", async () => {
    await withDatabase(async (pool) => {
      await createQuiz(pool, { title: "Q", slug: "q-one", level: null, actor: ACTOR })

      await expect(importDraft(pool, simpleDoc("q-one"))).rejects.toBeInstanceOf(DraftExistsError)
    })
  }, 120_000)

  it("archives and unarchives idempotently, keeping the first archive time and auditing only real changes", async () => {
    await withDatabase(async (pool) => {
      const { testId } = await importDraft(pool)
      const first = await setQuizArchived(pool, { testId, archived: true, actor: ACTOR })
      const second = await setQuizArchived(pool, { testId, archived: true, actor: ACTOR })

      expect(first.archived).toBe(true)
      expect(second.archivedAt).toEqual(first.archivedAt)
      expect(await setQuizArchived(pool, { testId, archived: false, actor: ACTOR })).toEqual({ testId, archived: false, archivedAt: null })
      expect((await audits(pool)).map((a) => a.action)).toEqual(["test_archived", "test_unarchived"])
      await expect(
        setQuizArchived(pool, { testId: "00000000-0000-4000-8000-000000000000", archived: true, actor: ACTOR }),
      ).rejects.toBeInstanceOf(QuizNotFoundError)
    })
  }, 120_000)

  it("deletes a never-published quiz, its draft and every row beneath it, and frees its math candidates", async () => {
    await withDatabase(async (pool) => {
      const { testId, versionId } = await importDraft(pool)
      const candidateId = await candidateFor(pool, versionId)
      const { questionIds } = await idsOf(pool, versionId)

      await pool.query(
        `INSERT INTO question_math (question_id, canonical_spec, answer_spec, solution_blocks, verification_version, content_hash)
         VALUES ($1, '{}', '{}', '[]', 'v1', 'h')`,
        [questionIds[0]],
      )

      expect(await deleteNeverPublishedQuiz(pool, { testId, actor: ACTOR })).toEqual({ testId, releasedCandidates: 1 })

      for (const table of ["test", "test_version", "test_section", "question_group", "stimulus", "question", "choice", "question_tag", "question_math", "section_instruction"]) {
        expect((await pool.query(`SELECT 1 FROM ${table}`)).rowCount, table).toBe(0)
      }
      const cand = await pool.query<{ test_version_id: string | null }>(`SELECT test_version_id FROM ai_generation_candidate WHERE id = $1`, [candidateId])
      expect(cand.rows[0].test_version_id).toBeNull()
      const [audit, ...rest] = await audits(pool)

      expect(rest).toEqual([])
      expect(audit).toMatchObject({ action: "test_deleted", resource_id: testId })
      expect(audit.metadata.releasedCandidates).toBe(1)
    })
  }, 120_000)

  it("refuses to delete a quiz that was ever published", async () => {
    await withDatabase(async (pool) => {
      const { testId } = await importDraft(pool)

      await publish(pool, testId)
      await expect(deleteNeverPublishedQuiz(pool, { testId, actor: ACTOR })).rejects.toBeInstanceOf(QuizPublishedError)
      expect((await pool.query(`SELECT 1 FROM test`)).rowCount).toBe(1)
      expect(await audits(pool)).toEqual([])
    })
  }, 120_000)

  it("deletes a draft only beside a published version, at the right revision", async () => {
    await withDatabase(async (pool) => {
      const only = await importDraft(pool)

      await expect(deleteDraft(pool, { testId: only.testId, revision: 1, actor: ACTOR })).rejects.toBeInstanceOf(OnlyVersionError)
      expect((await pool.query(`SELECT 1 FROM test_version`)).rowCount).toBe(1)

      await publish(pool, only.testId)
      await expect(deleteDraft(pool, { testId: only.testId, revision: 1, actor: ACTOR })).rejects.toBeInstanceOf(DraftVersionNotFoundError)
      await expect(
        deleteDraft(pool, { testId: "00000000-0000-4000-8000-000000000000", revision: 1, actor: ACTOR }),
      ).rejects.toBeInstanceOf(QuizNotFoundError)
    })
  }, 120_000)

  it("deletes the draft beside a published version: values, audit, survivors, released candidates, stale revision", async () => {
    await withDatabase(async (pool) => {
      const first = await importDraft(pool)

      await publish(pool, first.testId)

      const second = await importTestDocument(pool, simpleDoc(first.slug))
      const candidateId = await candidateFor(pool, second.versionId)
      const before = await pool.query(`SELECT current_version_id FROM test WHERE id = $1`, [first.testId])

      await expect(
        deleteDraft(pool, { testId: first.testId, revision: 7, actor: ACTOR }),
      ).rejects.toMatchObject({ revision: 1 })
      await expect(
        deleteDraft(pool, { testId: first.testId, revision: 7, actor: ACTOR }),
      ).rejects.toBeInstanceOf(DraftChangedError)
      expect((await pool.query(`SELECT 1 FROM test_version`)).rowCount).toBe(2)
      expect(await audits(pool)).toEqual([])

      expect(await deleteDraft(pool, { testId: first.testId, revision: 1, actor: ACTOR })).toEqual({
        testId: first.testId,
        deletedVersion: 2,
        releasedCandidates: 1,
      })

      const versions = await pool.query<{ id: string }>(`SELECT id FROM test_version`)

      expect(versions.rows.map((r) => r.id)).toEqual([first.versionId])
      expect((await pool.query(`SELECT 1 FROM question WHERE test_version_id = $1`, [second.versionId])).rowCount).toBe(0)
      expect((await pool.query(`SELECT 1 FROM question WHERE test_version_id = $1`, [first.versionId])).rowCount).toBe(2)
      expect((await pool.query(`SELECT current_version_id FROM test WHERE id = $1`, [first.testId])).rows).toEqual(before.rows)

      const cand = await pool.query<{ test_version_id: string | null }>(
        `SELECT test_version_id FROM ai_generation_candidate WHERE id = $1`,
        [candidateId],
      )

      expect(cand.rows[0].test_version_id).toBeNull()

      const [audit, ...rest] = await audits(pool)

      expect(rest).toEqual([])
      expect(audit).toMatchObject({ action: "draft_deleted", resource_type: "test", resource_id: first.testId, admin_subject: ACTOR.subject })
      expect(audit.metadata).toMatchObject({ version: 2, releasedCandidates: 1, clientId: ACTOR.clientId })
    })
  }, 120_000)
})

describe("revise by cloning", () => {
  const TREE_SQL: Record<string, string> = {
    sections: `SELECT to_jsonb(t) - 'id' - 'test_version_id' AS r FROM test_section t WHERE t.test_version_id = $1 ORDER BY t.ordinal`,
    instructions: `SELECT to_jsonb(i) - 'test_section_id' AS r FROM section_instruction i JOIN test_section s ON s.id = i.test_section_id WHERE s.test_version_id = $1 ORDER BY s.ordinal, i.ordinal`,
    stimuli: `SELECT to_jsonb(t) - 'id' - 'test_version_id' AS r FROM stimulus t WHERE t.test_version_id = $1 ORDER BY t.title, t.type`,
    groups: `SELECT to_jsonb(g) - 'id' - 'test_version_id' - 'test_section_id' - 'stimulus_id' AS r FROM question_group g JOIN test_section s ON s.id = g.test_section_id WHERE g.test_version_id = $1 ORDER BY s.ordinal, g.ordinal`,
    questions: `SELECT to_jsonb(q) - 'id' - 'test_version_id' - 'question_group_id' AS r FROM question q WHERE q.test_version_id = $1 ORDER BY q.ordinal`,
    choices: `SELECT to_jsonb(c) - 'id' - 'question_id' AS r FROM choice c JOIN question q ON q.id = c.question_id WHERE q.test_version_id = $1 ORDER BY q.ordinal, c.ordinal`,
    tags: `SELECT to_jsonb(t) - 'question_id' AS r FROM question_tag t JOIN question q ON q.id = t.question_id WHERE q.test_version_id = $1 ORDER BY q.ordinal, t.ordinal`,
    math: `SELECT to_jsonb(m) - 'question_id' AS r FROM question_math m JOIN question q ON q.id = m.question_id WHERE q.test_version_id = $1 ORDER BY q.ordinal`,
  }

  /** Every column except row ids and foreign keys, so a column the clone drops shows up as a diff. */
  async function tree(pool: pg.Pool, versionId: string) {
    const out: Record<string, unknown[]> = {}

    for (const [name, sql] of Object.entries(TREE_SQL)) {
      // eslint-disable-next-line no-await-in-loop
      out[name] = (await pool.query<{ r: unknown }>(sql, [versionId])).rows.map((row) => row.r)
    }

    return out
  }

  /** Publishes a quiz in which every nullable cloned column holds a value. */
  async function publishedWithSolution(pool: pg.Pool) {
    const doc = simpleDoc(undefined, 2)
    const { testId, versionId } = await importDraft(pool, doc)
    const { questionIds, sectionIds } = await idsOf(pool, versionId)
    const solution = '[{"kind":"text","value":"Because"}]'
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="1"/></svg>'
    const asset = await pool.query<{ id: string }>(
      `INSERT INTO media_asset (kind, filename, mime_type, byte_size, checksum)
       VALUES ('audio', 'clone.mp3', 'audio/mpeg', 10, 'sum') RETURNING id`,
    )
    const candidateId = await candidateFor(pool, versionId)

    await pool.query(`UPDATE question SET figure = '{"kind":"rect","w":8,"h":5}' WHERE id = $1`, [questionIds[1]])
    await pool.query(`UPDATE question SET prompt_blocks = '[{"kind":"text","value":"Blocks"}]'::jsonb`)
    await pool.query(`UPDATE choice SET label_blocks = '[{"kind":"text","value":"Lbl"}]'::jsonb, image_svg = $1`, [svg])
    await pool.query(
      `UPDATE stimulus SET type = 'audio', media_asset_id = $2, image_svg = $3,
              max_plays = 1, allow_pause = false, allow_seek = false WHERE test_version_id = $1`,
      [versionId, asset.rows[0].id, svg],
    )
    await pool.query(
      `UPDATE test_section SET type = 'listening', default_max_plays = 2, default_allow_pause = true, default_allow_seek = false
        WHERE test_version_id = $1`,
      [versionId],
    )
    await pool.query(`INSERT INTO section_instruction (test_section_id, ordinal, text) VALUES ($1, 2, 'Second instruction')`, [sectionIds[0]])
    await pool.query(`INSERT INTO question_tag (question_id, ordinal, tag) SELECT id, 2, 'tag-b' FROM question WHERE test_version_id = $1`, [versionId])
    await pool.query(
      `INSERT INTO question_math (question_id, source_candidate_id, canonical_spec, answer_spec, solution_blocks, verification_version, content_hash, after_test_solution_hash)
       SELECT q.id, $3, '{"a":1}', '{}', $2::jsonb, 'v1', 'h', math_question_solution_hash(q, $2::jsonb)
         FROM question q WHERE q.id = $1`,
      [questionIds[0], solution, candidateId],
    )
    await publish(pool, testId)

    return { testId, versionId, questionIds, assetId: asset.rows[0].id }
  }

  it("copies every row, keeps question keys and worked solutions, and leaves the published version alone", async () => {
    await withDatabase(async (pool) => {
      const old = await publishedWithSolution(pool)
      const before = await loadVersionDetail(pool, old.versionId)
      const revised = await reviseQuiz(pool, { testId: old.testId, actor: ACTOR })

      expect(revised).toMatchObject({ testId: old.testId, version: 2, revision: 1 })

      const after = await loadVersionDetail(pool, revised.versionId)

      expect(after).toMatchObject({ published: false, revision: 1, title: before!.title, level: before!.level, durationSeconds: before!.durationSeconds })
      const strip = (d: typeof before) =>
        d!.sections.map((s) => ({
          ...s, id: undefined,
          groups: s.groups.map((g) => ({
            ...g, id: undefined, stimulus: g.stimulus && { ...g.stimulus, id: undefined },
            questions: g.questions.map((q) => ({ ...q, id: undefined, choices: q.choices.map((c) => ({ ...c, id: undefined })) })),
          })),
        }))

      expect(strip(after)).toEqual(strip(before))
      expect(await tree(pool, revised.versionId)).toEqual(await tree(pool, old.versionId))
      expect(after!.sections[0].groups[0].questions.map((q) => q.id)).not.toContain(old.questionIds[0])
      expect(after!.sections[0].groups[0].questions[0]).toMatchObject({ locked: true, questionKey: "q1" })
      expect(after!.sections[0].groups[0].questions[1].figure).toEqual({ kind: "rect", w: 8, h: 5 })

      const hash = await pool.query<{ ok: boolean }>(
        `SELECT math_question_solution_hash(q, qm.solution_blocks) = qm.after_test_solution_hash AS ok
           FROM question_math qm JOIN question q ON q.id = qm.question_id WHERE q.test_version_id = $1`,
        [revised.versionId],
      )
      expect(hash.rows).toEqual([{ ok: true }])

      await expect(
        pool.query(`UPDATE question SET prompt = 'changed' WHERE id = $1`, [old.questionIds[0]]),
      ).rejects.toThrow(/immutable/)
      expect((await pool.query<{ current_version_id: string }>(`SELECT current_version_id FROM test WHERE id = $1`, [old.testId])).rows[0].current_version_id).toBe(old.versionId)
      expect((await audits(pool)).at(-1)).toMatchObject({ action: "draft_revised", metadata: { fromVersionId: old.versionId, version: 2, clientId: ACTOR.clientId } })
    })
  }, 120_000)

  it("a second revise is draft_exists, a never-published quiz is no_published_version", async () => {
    await withDatabase(async (pool) => {
      const old = await publishedWithSolution(pool)

      await reviseQuiz(pool, { testId: old.testId, actor: ACTOR })
      await expect(reviseQuiz(pool, { testId: old.testId, actor: ACTOR })).rejects.toBeInstanceOf(DraftExistsError)

      const fresh = await importDraft(pool)

      await expect(reviseQuiz(pool, { testId: fresh.testId, actor: ACTOR })).rejects.toBeInstanceOf(NoPublishedVersionError)
      await expect(
        reviseQuiz(pool, { testId: "00000000-0000-4000-8000-000000000000", actor: ACTOR }),
      ).rejects.toBeInstanceOf(QuizNotFoundError)
    })
  }, 120_000)

  it("two concurrent revises produce one draft; the loser is draft_exists and writes no audit", async () => {
    await withDatabase(async (pool) => {
      const old = await publishedWithSolution(pool)
      const results = await Promise.allSettled([
        reviseQuiz(pool, { testId: old.testId, actor: ACTOR }),
        reviseQuiz(pool, { testId: old.testId, actor: ACTOR }),
      ])
      const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected")

      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1)
      expect(lost).toHaveLength(1)
      expect(lost[0].reason).toBeInstanceOf(DraftExistsError)
      expect((await pool.query(`SELECT version FROM test_version WHERE test_id = $1 ORDER BY version`, [old.testId])).rows).toEqual([{ version: 1 }, { version: 2 }])
      expect((await audits(pool)).filter((a) => a.action === "draft_revised")).toHaveLength(1)
    })
  }, 120_000)

  it("keeps every nullable column, the media link, two tags and two instructions", async () => {
    await withDatabase(async (pool) => {
      const old = await publishedWithSolution(pool)
      const revised = await reviseQuiz(pool, { testId: old.testId, actor: ACTOR })
      const cloned = await tree(pool, revised.versionId)

      expect(cloned).toEqual(await tree(pool, old.versionId))
      expect(cloned.instructions).toHaveLength(2)
      expect(cloned.tags).toHaveLength(4)
      expect(cloned.stimuli[0]).toMatchObject({ media_asset_id: old.assetId, max_plays: 1, allow_pause: false, allow_seek: false })
      expect(cloned.sections[0]).toMatchObject({ default_max_plays: 2, default_allow_pause: true, default_allow_seek: false })
      expect((cloned.math[0] as { source_candidate_id: string | null }).source_candidate_id).not.toBeNull()
      expect(cloned.questions[0]).toMatchObject({ prompt_blocks: [{ kind: "text", value: "Blocks" }] })
      expect(cloned.choices[0]).toMatchObject({ label_blocks: [{ kind: "text", value: "Lbl" }] })
      expect((cloned.choices[0] as { image_svg: string | null }).image_svg).toContain("<svg")
    })
  }, 120_000)

  it("a competing uncommitted draft makes the backstop map to draft_exists", async () => {
    await withDatabase(async (pool) => {
      const old = await publishedWithSolution(pool)
      const rival = await pool.connect()

      try {
        await rival.query("BEGIN")
        await rival.query(
          `INSERT INTO test_version (test_id, version, title, duration_seconds) VALUES ($1, 2, 'Rival', 60)`,
          [old.testId],
        )

        const revising = reviseQuiz(pool, { testId: old.testId, actor: ACTOR }).then(
          () => "revised",
          (error: unknown) => error,
        )

        await new Promise<void>((resolve) => {
          setTimeout(resolve, 500)
        })
        await rival.query("COMMIT")

        expect(await revising).toBeInstanceOf(DraftExistsError)
      } finally {
        rival.release()
      }

      expect((await pool.query(`SELECT version FROM test_version WHERE test_id = $1 ORDER BY version`, [old.testId])).rows).toEqual([{ version: 1 }, { version: 2 }])
    })
  }, 120_000)

  it("deleting the revised draft releases its candidates and keeps the published version", async () => {
    await withDatabase(async (pool) => {
      const old = await publishedWithSolution(pool)
      const revised = await reviseQuiz(pool, { testId: old.testId, actor: ACTOR })
      const candidateId = await candidateFor(pool, revised.versionId)

      await expect(deleteDraft(pool, { testId: old.testId, revision: 5, actor: ACTOR })).rejects.toBeInstanceOf(DraftChangedError)
      expect(await deleteDraft(pool, { testId: old.testId, revision: 1, actor: ACTOR })).toEqual({
        testId: old.testId, deletedVersion: 2, releasedCandidates: 1,
      })
      expect((await pool.query(`SELECT version FROM test_version WHERE test_id = $1`, [old.testId])).rows).toEqual([{ version: 1 }])
      expect((await pool.query<{ test_version_id: string | null }>(`SELECT test_version_id FROM ai_generation_candidate WHERE id = $1`, [candidateId])).rows[0].test_version_id).toBeNull()
      expect((await loadVersionDetail(pool, old.versionId))?.sections[0].groups[0].questions).toHaveLength(2)
    })
  }, 120_000)
})
