import { withTransaction } from "@liam-workspace/node-postgres"
import { describe, expect, it } from "vitest"
import {
  DraftChangedError,
  DraftVersionNotFoundError,
  patchDraftQuestion,
  PublishedVersionMutationError,
} from "../src/admin.js"
import { bumpDraft, lockDraft } from "../src/repositories/draft-lock.repository.js"
import { loadVersionDetail } from "../src/repositories/version-detail.repository.js"
import { withDatabase } from "./helpers/database.js"
import { idsOf, importDraft, publish, revisionOf, simpleDoc } from "./helpers/authoring.js"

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

  it("the interim revision-less question patch bumps the revision once, so an old-revision writer conflicts", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { questionIds } = await idsOf(pool, versionId)

      await patchDraftQuestion(pool, { versionId, questionId: questionIds[0], patch: { prompt: "Changed?" } })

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
