import { describe, expect, it } from "vitest"
import {
  DraftChangedError,
  addQuestion,
  addSection,
  createQuiz,
  publishDraftVersion,
  validateDraft,
} from "../src/admin.js"
import { renderFormula } from "../src/formula.js"
import { withDatabase } from "./helpers/database.js"
import { ACTOR, audits, idsOf, importDraft, publish, simpleDoc } from "./helpers/authoring.js"

const geo = { title: "G", type: "geometry" as const, durationSeconds: 60, navigation: "free" as const, allowAnswerChange: true }

describe("renderFormula", () => {
  it.each(["\\frac{1}{4}", "x^2 + 1", "\\sqrt{2}"])("renders %s", (tex) => {
    expect(renderFormula(tex, false)).toContain("katex")
  })

  it.each([
    ["an unclosed brace", "\\frac{1}{"],
    ["an unknown command", "\\nonsense{1}"],
    ["an unsafe command", "\\href{https://x.test}{a}"],
    ["a macro definition", "\\def\\a{b}"],
    ["blank", "   "],
    ["too long", "x".repeat(4097)],
  ])("refuses %s", (_name, tex) => {
    expect(renderFormula(tex, true)).toBeNull()
  })
})

describe("validateDraft", () => {
  it("a new quiz has no_sections; a section without groups and a group without questions follow", async () => {
    await withDatabase(async (pool) => {
      const made = await createQuiz(pool, { title: "Empty", slug: "empty", level: null, actor: ACTOR })

      expect((await validateDraft(pool, made.versionId))?.violations.map((v) => v.rule)).toEqual(["no_sections"])

      const section = await addSection(pool, { versionId: made.versionId, revision: 1, section: geo, actor: ACTOR })

      expect((await validateDraft(pool, made.versionId))?.violations).toEqual([
        { rule: "empty_section", detail: "Section G has no question groups", sectionId: section.id },
      ])

      const { rows } = await pool.query<{ id: string }>(
        `INSERT INTO question_group (test_version_id, test_section_id, ordinal) VALUES ($1, $2, 1) RETURNING id`,
        [made.versionId, section.id],
      )

      expect((await validateDraft(pool, made.versionId))?.violations).toEqual([
        { rule: "empty_group", detail: "A question group in section G has no questions", sectionId: section.id, groupId: rows[0].id },
      ])
    })
  }, 120_000)

  it("a valid draft has none, and an unknown version is null", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)

      expect(await validateDraft(pool, versionId)).toEqual({ versionId, revision: 1, violations: [] })
      expect(await validateDraft(pool, "00000000-0000-4000-8000-000000000000")).toBeNull()
    })
  }, 120_000)

  it("reports an unrenderable formula in a prompt or a choice, once per question, naming it", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool, simpleDoc(undefined, 3))
      const { questionIds } = await idsOf(pool, versionId)
      const bad = '[{"kind":"math","tex":"\\\\frac{1}{","display":false}]'
      const good = '[{"kind":"text","value":"x"},{"kind":"math","tex":"\\\\frac{1}{2}","display":false}]'

      await pool.query(`UPDATE question SET prompt_blocks = $2::jsonb WHERE id = $1`, [questionIds[0], bad])
      await pool.query(`UPDATE question SET prompt_blocks = $2::jsonb WHERE id = $1`, [questionIds[1], good])
      await pool.query(`UPDATE choice SET label_blocks = $2::jsonb WHERE question_id = $1 AND ordinal = 1`, [questionIds[2], bad])
      await pool.query(`UPDATE choice SET label_blocks = $2::jsonb WHERE question_id = $1 AND ordinal = 2`, [questionIds[2], bad])

      const found = (await validateDraft(pool, versionId))!.violations

      expect(found.map((v) => [v.rule, v.questionId])).toEqual([["invalid_formula", questionIds[0]], ["invalid_formula", questionIds[2]]])
      expect(found[0].detail).toContain("Question 1")
    })
  }, 120_000)

  it("reports invalid_figure and figure_mismatch against the stored rows", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool, simpleDoc(undefined, 2))
      const { questionIds } = await idsOf(pool, versionId)

      await pool.query(`UPDATE question SET prompt = 'What is the area?', figure = '{"kind":"rect","w":8,"h":5}' WHERE id = $1`, [questionIds[0]])
      await pool.query(`UPDATE question SET figure = '{"kind":"rect","w":-1,"h":5}' WHERE id = $1`, [questionIds[1]])

      const found = (await validateDraft(pool, versionId))!.violations

      expect(found.map((v) => [v.rule, v.questionId])).toEqual([["figure_mismatch", questionIds[0]], ["invalid_figure", questionIds[1]]])
      expect(found[0].detail).toBe("Question 1: The marked answer does not match the figure. It should be 40 cm².")
    })
  }, 120_000)
})

describe("publish by revision", () => {
  it("an empty created quiz is refused with no_sections, not a check-constraint error", async () => {
    await withDatabase(async (pool) => {
      const made = await createQuiz(pool, { title: "Empty", slug: "empty-2", level: null, actor: ACTOR })
      const out = await publishDraftVersion(pool, { testId: made.testId, now: new Date(), actor: ACTOR, revision: 1 })

      expect(out.ok).toBe(false)
      expect(!out.ok && out.violations.map((v) => v.code)).toEqual(["no_sections"])
      expect(await audits(pool)).toHaveLength(1)
    })
  }, 120_000)

  it("a stale revision loses with the current one and publishes nothing; the right one publishes and audits it", async () => {
    await withDatabase(async (pool) => {
      const { testId, versionId } = await importDraft(pool)
      const { groupIds } = await idsOf(pool, versionId)

      await addQuestion(pool, { versionId, revision: 1, groupId: groupIds[0], question: { prompt: "More?", type: "single_choice", points: 1, choices: [{ label: "y", isCorrect: true }, { label: "n", isCorrect: false }] }, actor: ACTOR })

      const stale = publishDraftVersion(pool, { testId, now: new Date(), actor: ACTOR, revision: 1 })

      await expect(stale).rejects.toBeInstanceOf(DraftChangedError)
      await expect(stale).rejects.toMatchObject({ revision: 2 })
      const row = await pool.query<{ published_at: Date | null }>(`SELECT published_at FROM test_version WHERE id = $1`, [versionId])

      expect(row.rows[0].published_at).toBeNull()

      const out = await publishDraftVersion(pool, { testId, now: new Date(), actor: ACTOR, revision: 2 })

      expect(out.ok).toBe(true)
      expect((await audits(pool)).at(-1)).toMatchObject({ action: "test_published", metadata: { testId, version: 1, revision: 2, clientId: ACTOR.clientId } })
    })
  }, 120_000)

  it("without a revision (operator scripts) it still publishes", async () => {
    await withDatabase(async (pool) => {
      const { testId } = await importDraft(pool)

      expect((await publish(pool, testId)).ok).toBe(true)
    })
  }, 120_000)
})
