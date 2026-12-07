import type pg from "pg"
import { describe, expect, it } from "vitest"
import { testDocumentSchema } from "@pp/common"
import {
  DraftChangedError,
  DraftNodeNotFoundError,
  DraftQuestionNotFoundError,
  DraftRuleError,
  InvalidDraftChoicesError,
  InvalidOrderError,
  MathQuestionLockedError,
  MediaNotFoundError,
  PublishedVersionMutationError,
  QuestionKeyTakenError,
  addGroup,
  addQuestion,
  addSection,
  commitChange,
  exportTestDocument,
  importTestDocument,
  patchDraftQuestion,
  patchDraftSettings,
  reorderDraft,
  removeQuestion,
  removeGroup,
  removeSection,
  updateGroup,
  updateSection,
} from "../src/admin.js"
import { loadVersionDetail } from "../src/repositories/version-detail.repository.js"
import { withDatabase } from "./helpers/database.js"
import { ACTOR, audits, idsOf, importDraft, publish, revisionOf, simpleDoc } from "./helpers/authoring.js"

const geo = { title: "Geometry", type: "geometry" as const, durationSeconds: 120, navigation: "free" as const, allowAnswerChange: true }

function twoSections() {
  const section = (title: string, keys: string[]) => ({
    title, type: "reading", durationSeconds: 60, navigation: "free", allowAnswerChange: true, playback: null,
    groups: [{ questions: keys.map((k) => ({ questionKey: k, prompt: `${k}?`, type: "single_choice", points: 1, choices: [{ label: "y", isCorrect: true }, { label: "n", isCorrect: false }] })) }],
  })

  return testDocumentSchema.parse({
    title: "Two", slug: "two-sections", durationSeconds: 120,
    sections: [section("One", ["a", "b"]), section("Two", ["c", "d"])],
  })
}

describe("settings and sections", () => {
  it("edits title and level, bumps the revision and audits with the actor", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const out = await patchDraftSettings(pool, { versionId, revision: 1, title: "Renamed", level: null, actor: ACTOR })

      expect(out).toEqual({ revision: 2 })
      expect(await loadVersionDetail(pool, versionId)).toMatchObject({ title: "Renamed", level: null, revision: 2 })
      expect(await audits(pool)).toEqual([
        expect.objectContaining({
          action: "draft_updated", resource_type: "test_version", resource_id: versionId, admin_subject: ACTOR.subject,
          metadata: { versionId, revision: 2, fields: ["title", "level"], clientId: ACTOR.clientId },
        }),
      ])
    })
  }, 120_000)

  it("adds a section at the end and re-sums the draft duration", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const added = await addSection(pool, { versionId, revision: 1, section: { ...geo, instructions: ["Use a ruler."] }, actor: ACTOR })
      const detail = await loadVersionDetail(pool, versionId)

      expect(added.revision).toBe(2)
      expect(detail?.durationSeconds).toBe(180)
      expect(detail?.sections.map((s) => [s.ordinal, s.title, s.type])).toEqual([[1, "Reading", "reading"], [2, "Geometry", "geometry"]])
      expect(detail?.sections[1]).toMatchObject({ id: added.id, instructions: ["Use a ruler."], playback: null, groups: [] })
      expect((await audits(pool)).at(-1)).toMatchObject({ action: "section_added", resource_type: "test_section", resource_id: added.id })
    })
  }, 120_000)

  it("updates a section, replaces its instructions and re-sums the duration", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { sectionIds } = await idsOf(pool, versionId)

      await updateSection(pool, {
        versionId, sectionId: sectionIds[0], revision: 1, actor: ACTOR,
        changes: { title: "Reading 2", durationSeconds: 90, instructions: ["One.", "Two."], playback: { maxPlays: 1, allowPause: false, allowSeek: false } },
      })

      const detail = await loadVersionDetail(pool, versionId)
      expect(detail?.durationSeconds).toBe(90)
      expect(detail?.sections[0]).toMatchObject({ title: "Reading 2", instructions: ["One.", "Two."], playback: { maxPlays: 1, allowPause: false, allowSeek: false } })
    })
  }, 120_000)

  it("refuses playback that would loosen an existing stimulus and writes nothing", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { sectionIds } = await idsOf(pool, versionId)

      await addGroup(pool, { versionId, revision: 1, sectionId: sectionIds[0], stimulus: { type: "passage", bodyText: "Text", maxPlays: 3 }, actor: ACTOR })

      const attempt = updateSection(pool, {
        versionId, sectionId: sectionIds[0], revision: 2, actor: ACTOR,
        changes: { playback: { maxPlays: 2, allowPause: true, allowSeek: true } },
      })

      await expect(attempt).rejects.toBeInstanceOf(DraftRuleError)
      await expect(attempt).rejects.toMatchObject({ violations: [{ rule: "playback_loosened", sectionId: sectionIds[0] }] })
      expect(await revisionOf(pool, versionId)).toBe(2)
    })
  }, 120_000)

  it("removes a section with everything in it and keeps ordinals dense so export still works", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importTestDocument(pool, twoSections())
      const { sectionIds } = await idsOf(pool, versionId)

      await removeSection(pool, { versionId, sectionId: sectionIds[0], revision: 1, actor: ACTOR })

      const rows = await pool.query(`SELECT ordinal, question_key FROM question WHERE test_version_id = $1 ORDER BY ordinal`, [versionId])
      expect(rows.rows).toEqual([{ ordinal: 1, question_key: "c" }, { ordinal: 2, question_key: "d" }])
      expect((await pool.query(`SELECT ordinal FROM test_section WHERE test_version_id = $1`, [versionId])).rows).toEqual([{ ordinal: 1 }])

      const exported = await exportTestDocument(pool, versionId)
      expect(exported.sections.map((s) => s.title)).toEqual(["Two"])
      expect(exported.durationSeconds).toBe(60)
    })
  }, 120_000)
})

describe("groups and stimuli", () => {
  it("adds a group with a stimulus that cites media by filename, and refuses an unknown file", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { sectionIds } = await idsOf(pool, versionId)

      await expect(
        addGroup(pool, { versionId, revision: 1, sectionId: sectionIds[0], stimulus: { type: "audio", mediaFilename: "missing.mp3" }, actor: ACTOR }),
      ).rejects.toBeInstanceOf(MediaNotFoundError)
      expect(await revisionOf(pool, versionId)).toBe(1)

      await pool.query(`INSERT INTO media_asset (kind, filename, mime_type, byte_size, checksum) VALUES ('audio', 'abc.mp3', 'audio/mpeg', 5, 'abc')`)
      const added = await addGroup(pool, { versionId, revision: 1, sectionId: sectionIds[0], stimulus: { type: "audio", mediaFilename: "abc.mp3", maxPlays: 1 }, actor: ACTOR })
      const detail = await loadVersionDetail(pool, versionId)

      expect(detail?.sections[0].groups.map((g) => g.id)).toContain(added.id)
      expect(detail?.sections[0].groups[1]).toMatchObject({ ordinal: 2, stimulus: { type: "audio", mediaFilename: "abc.mp3", mediaKind: "audio", maxPlays: 1 }, questions: [] })
    })
  }, 120_000)

  it("replaces and removes a stimulus; an unshared stimulus row goes with it", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { groupIds } = await idsOf(pool, versionId)
      const count = async () => (await pool.query(`SELECT 1 FROM stimulus WHERE test_version_id = $1`, [versionId])).rowCount

      expect(await count()).toBe(1)
      await updateGroup(pool, { versionId, groupId: groupIds[0], revision: 1, stimulus: { type: "passage", title: "New", bodyText: "New text" }, actor: ACTOR })
      expect(await count()).toBe(1)
      expect((await loadVersionDetail(pool, versionId))?.sections[0].groups[0].stimulus).toMatchObject({ title: "New", bodyText: "New text" })

      await updateGroup(pool, { versionId, groupId: groupIds[0], revision: 2, stimulus: null, actor: ACTOR })
      expect(await count()).toBe(0)
      expect((await loadVersionDetail(pool, versionId))?.sections[0].groups[0].stimulus).toBeNull()
    })
  }, 120_000)

  it("removes a group with its questions and renumbers the rest", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool, simpleDoc(undefined, 2))
      const { sectionIds, groupIds } = await idsOf(pool, versionId)
      const second = await addGroup(pool, { versionId, revision: 1, sectionId: sectionIds[0], actor: ACTOR })

      await removeGroup(pool, { versionId, groupId: groupIds[0], revision: 2, actor: ACTOR })

      const detail = await loadVersionDetail(pool, versionId)
      expect(detail?.sections[0].groups.map((g) => [g.id, g.ordinal])).toEqual([[second.id, 1]])
      expect((await pool.query(`SELECT 1 FROM question WHERE test_version_id = $1`, [versionId])).rowCount).toBe(0)
    })
  }, 120_000)
})

describe("what every edit refuses", () => {
  it("a stale revision, a published version and another version's node", async () => {
    await withDatabase(async (pool) => {
      const mine = await importDraft(pool)
      const other = await importDraft(pool)
      const theirs = await idsOf(pool, other.versionId)

      const stale = addSection(pool, { versionId: mine.versionId, revision: 7, section: geo, actor: ACTOR })

      await expect(stale).rejects.toBeInstanceOf(DraftChangedError)
      await expect(stale).rejects.toMatchObject({ revision: 1 })
      await expect(
        updateSection(pool, { versionId: mine.versionId, sectionId: theirs.sectionIds[0], revision: 1, changes: { title: "x" }, actor: ACTOR }),
      ).rejects.toBeInstanceOf(DraftNodeNotFoundError)
      await expect(
        removeGroup(pool, { versionId: mine.versionId, groupId: theirs.groupIds[0], revision: 1, actor: ACTOR }),
      ).rejects.toBeInstanceOf(DraftNodeNotFoundError)

      await publish(pool, mine.testId)
      await expect(
        addSection(pool, { versionId: mine.versionId, revision: 1, section: geo, actor: ACTOR }),
      ).rejects.toBeInstanceOf(PublishedVersionMutationError)
      // `publish` passes no actor, so any audit row here would be a refused edit leaking one.
      expect(await audits(pool)).toEqual([])
    })
  }, 120_000)
})

describe("a stale revision on every write", () => {
  it("refuses with the current revision, writes nothing and audits nothing", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { sectionIds, groupIds } = await idsOf(pool, versionId)
      const stale = 9
      const writes = [
        () => patchDraftSettings(pool, { versionId, revision: stale, title: "x", actor: ACTOR }),
        () => addSection(pool, { versionId, revision: stale, section: geo, actor: ACTOR }),
        () => updateSection(pool, { versionId, sectionId: sectionIds[0], revision: stale, changes: { title: "x" }, actor: ACTOR }),
        () => removeSection(pool, { versionId, sectionId: sectionIds[0], revision: stale, actor: ACTOR }),
        () => addGroup(pool, { versionId, revision: stale, sectionId: sectionIds[0], actor: ACTOR }),
        () => updateGroup(pool, { versionId, groupId: groupIds[0], revision: stale, stimulus: null, actor: ACTOR }),
        () => removeGroup(pool, { versionId, groupId: groupIds[0], revision: stale, actor: ACTOR }),
      ]

      for (const write of writes) {
        // eslint-disable-next-line no-await-in-loop
        await expect(write()).rejects.toMatchObject({ revision: 1 })
      }

      expect(await revisionOf(pool, versionId)).toBe(1)
      expect(await audits(pool)).toEqual([])
      expect((await loadVersionDetail(pool, versionId))?.sections).toHaveLength(1)
    })
  }, 120_000)
})

describe("a stimulus may only tighten a capped section", () => {
  const loose = { type: "passage" as const, bodyText: "Text", maxPlays: 3 }

  async function cappedSection(pool: pg.Pool) {
    const { versionId } = await importDraft(pool)
    const { sectionIds, groupIds } = await idsOf(pool, versionId)

    await updateSection(pool, { versionId, sectionId: sectionIds[0], revision: 1, changes: { playback: { maxPlays: 2, allowPause: true, allowSeek: true } }, actor: ACTOR })

    return { versionId, sectionId: sectionIds[0], groupId: groupIds[0] }
  }

  async function untouched(pool: pg.Pool, versionId: string, sectionId: string) {
    const stimuli = (await pool.query(`SELECT 1 FROM stimulus WHERE test_version_id = $1`, [versionId])).rowCount
    const { rows: [playback] } = await pool.query<{ default_max_plays: number; default_allow_pause: boolean; default_allow_seek: boolean }>(`SELECT default_max_plays, default_allow_pause, default_allow_seek FROM test_section WHERE id = $1`, [sectionId])

    expect(await revisionOf(pool, versionId)).toBe(2)
    expect(stimuli).toBe(1)
    expect(playback).toEqual({ default_max_plays: 2, default_allow_pause: true, default_allow_seek: true })
  }

  it("addGroup refuses a looser stimulus and writes nothing", async () => {
    await withDatabase(async (pool) => {
      const { versionId, sectionId } = await cappedSection(pool)
      const attempt = addGroup(pool, { versionId, revision: 2, sectionId, stimulus: loose, actor: ACTOR })

      await expect(attempt).rejects.toBeInstanceOf(DraftRuleError)
      await expect(attempt).rejects.toMatchObject({ violations: [{ rule: "playback_loosened", sectionId }] })
      await untouched(pool, versionId, sectionId)
      expect((await pool.query(`SELECT 1 FROM question_group WHERE test_version_id = $1`, [versionId])).rowCount).toBe(1)
    })
  }, 120_000)

  it("updateGroup refuses a looser stimulus and keeps the old one", async () => {
    await withDatabase(async (pool) => {
      const { versionId, sectionId, groupId } = await cappedSection(pool)
      const attempt = updateGroup(pool, { versionId, groupId, revision: 2, stimulus: loose, actor: ACTOR })

      await expect(attempt).rejects.toBeInstanceOf(DraftRuleError)
      await expect(attempt).rejects.toMatchObject({ violations: [{ rule: "playback_loosened", sectionId }] })
      await untouched(pool, versionId, sectionId)
      expect((await loadVersionDetail(pool, versionId))?.sections[0].groups[0].stimulus).toMatchObject({ bodyText: "Once upon a time." })
    })
  }, 120_000)
})

describe("removals leave nothing behind", () => {
  async function addMath(pool: pg.Pool, versionId: string, questionId: string) {
    await pool.query(`INSERT INTO media_asset (kind, filename, mime_type, byte_size, checksum) VALUES ('audio', 'm.mp3', 'audio/mpeg', 5, 'm')`)
    await pool.query(
      `INSERT INTO question_math (question_id, canonical_spec, answer_spec, solution_blocks, verification_version, content_hash)
       VALUES ($1, '{}', '{}', '[]', 'v1', 'h')`,
      [questionId],
    )
    await pool.query(`UPDATE stimulus SET type = 'audio', body_text = NULL, media_asset_id = (SELECT id FROM media_asset WHERE filename = 'm.mp3') WHERE test_version_id = $1`, [versionId])
  }

  const tables = ["test_section", "question_group", "stimulus", "question", "choice", "question_tag", "question_math", "section_instruction"]

  it("removeSection deletes a section holding a math question, its media-backed stimulus and all child rows", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { sectionIds, questionIds } = await idsOf(pool, versionId)

      await addMath(pool, versionId, questionIds[0])
      await removeSection(pool, { versionId, sectionId: sectionIds[0], revision: 1, actor: ACTOR })

      for (const table of tables) {
        expect((await pool.query(`SELECT 1 FROM ${table}`)).rowCount, table).toBe(0)
      }

      expect((await pool.query(`SELECT 1 FROM media_asset`)).rowCount).toBe(1)
      expect((await audits(pool)).at(-1)).toMatchObject({ action: "section_removed", resource_type: "test_section", resource_id: sectionIds[0], metadata: { versionId, revision: 2, clientId: ACTOR.clientId } })
    })
  }, 120_000)

  it("removeGroup deletes a group holding a math question and renumbers questions across the version", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importTestDocument(pool, twoSections())
      const { groupIds, questionIds } = await idsOf(pool, versionId)

      await pool.query(
        `INSERT INTO question_math (question_id, canonical_spec, answer_spec, solution_blocks, verification_version, content_hash)
         VALUES ($1, '{}', '{}', '[]', 'v1', 'h')`,
        [questionIds[0]],
      )
      await removeGroup(pool, { versionId, groupId: groupIds[0], revision: 1, actor: ACTOR })

      expect((await pool.query(`SELECT 1 FROM question_math`)).rowCount).toBe(0)
      expect((await pool.query(`SELECT question_key, ordinal FROM question WHERE test_version_id = $1 ORDER BY ordinal`, [versionId])).rows).toEqual([
        { question_key: "c", ordinal: 1 },
        { question_key: "d", ordinal: 2 },
      ])
      expect((await pool.query(`SELECT 1 FROM choice`)).rowCount).toBe(4)
      expect((await audits(pool)).at(-1)).toMatchObject({ action: "group_removed", resource_type: "question_group", resource_id: groupIds[0] })
    })
  }, 120_000)

  it("group add and update write their audit rows", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { sectionIds, groupIds } = await idsOf(pool, versionId)
      const added = await addGroup(pool, { versionId, revision: 1, sectionId: sectionIds[0], actor: ACTOR })

      await updateGroup(pool, { versionId, groupId: groupIds[0], revision: 2, stimulus: null, actor: ACTOR })

      expect((await audits(pool)).map((a) => [a.action, a.resource_id])).toEqual([["group_added", added.id], ["group_updated", groupIds[0]]])
    })
  }, 120_000)
})

describe("an edit with nothing to change", () => {
  it("is a no-op: no revision bump, no audit row, the current revision comes back", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { sectionIds } = await idsOf(pool, versionId)

      expect(await patchDraftSettings(pool, { versionId, revision: 1, actor: ACTOR })).toEqual({ revision: 1 })
      expect(await updateSection(pool, { versionId, sectionId: sectionIds[0], revision: 1, changes: {}, actor: ACTOR })).toEqual({ revision: 1 })
      expect(await updateSection(pool, { versionId, sectionId: sectionIds[0], revision: 1, changes: { title: undefined }, actor: ACTOR })).toEqual({ revision: 1 })
      expect(await revisionOf(pool, versionId)).toBe(1)
      expect(await audits(pool)).toEqual([])
    })
  }, 120_000)

  it("still refuses a stale revision and a foreign section", async () => {
    await withDatabase(async (pool) => {
      const mine = await importDraft(pool)
      const other = await importDraft(pool)
      const theirs = await idsOf(pool, other.versionId)

      await expect(patchDraftSettings(pool, { versionId: mine.versionId, revision: 5, actor: ACTOR })).rejects.toBeInstanceOf(DraftChangedError)
      await expect(updateSection(pool, { versionId: mine.versionId, sectionId: theirs.sectionIds[0], revision: 1, changes: {}, actor: ACTOR })).rejects.toBeInstanceOf(DraftNodeNotFoundError)
    })
  }, 120_000)
})

describe("commitChange", () => {
  it("lets no caller override the versionId or revision it records", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const revision = await commitChange(pool, versionId, ACTOR, {
        action: "draft_updated", resourceType: "test_version", resourceId: versionId, metadata: { versionId: "x", revision: 99 },
      })

      expect((await audits(pool))[0].metadata).toMatchObject({ versionId, revision })
      expect(revision).toBe(2)
    })
  }, 120_000)
})

const rectQuestion = (label: string, extra: Record<string, unknown> = {}) => ({
  prompt: "What is the area of this rectangle?",
  type: "single_choice" as const,
  points: 1,
  choices: [{ label, isCorrect: true }, { label: "13 cm²", isCorrect: false }],
  figure: { kind: "rect", w: 8, h: 5 },
  ...extra,
})

describe("adding and removing questions", () => {
  it("appends to the group with a generated key, keeping ordinals global and dense", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importTestDocument(pool, twoSections())
      const { groupIds } = await idsOf(pool, versionId)
      const added = await addQuestion(pool, { versionId, revision: 1, groupId: groupIds[0], question: { prompt: "New?", type: "single_choice", points: 2, tags: ["t"], choices: [{ label: "y", isCorrect: true }, { label: "n", isCorrect: false }] }, actor: ACTOR })

      expect(added.questionKey).toMatch(/^q-[0-9a-f]{12}$/)
      expect(added.revision).toBe(2)

      const rows = await pool.query<{ question_key: string; ordinal: number }>(`SELECT question_key, ordinal FROM question WHERE test_version_id = $1 ORDER BY ordinal`, [versionId])
      expect(rows.rows.map((r) => r.question_key)).toEqual(["a", "b", added.questionKey, "c", "d"])
      expect(rows.rows.map((r) => r.ordinal)).toEqual([1, 2, 3, 4, 5])
      expect((await audits(pool)).at(-1)).toMatchObject({ action: "question_added", resource_type: "question", resource_id: added.id })
    })
  }, 120_000)

  it("refuses a duplicate key and writes nothing", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { groupIds } = await idsOf(pool, versionId)

      await expect(
        addQuestion(pool, { versionId, revision: 1, groupId: groupIds[0], question: { questionKey: "q1", prompt: "Dup?", type: "single_choice", points: 1, choices: [{ label: "y", isCorrect: true }, { label: "n", isCorrect: false }] }, actor: ACTOR }),
      ).rejects.toBeInstanceOf(QuestionKeyTakenError)
      expect(await revisionOf(pool, versionId)).toBe(1)
    })
  }, 120_000)

  it("removes a question (a locked math question too) and renumbers", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool, simpleDoc(undefined, 3))
      const { questionIds } = await idsOf(pool, versionId)

      await pool.query(`INSERT INTO question_math (question_id, canonical_spec, answer_spec, solution_blocks, verification_version, content_hash) VALUES ($1,'{}','{}','[]','v1','h')`, [questionIds[0]])
      await removeQuestion(pool, { versionId, questionId: questionIds[0], revision: 1, actor: ACTOR })

      const rows = await pool.query(`SELECT question_key, ordinal FROM question WHERE test_version_id = $1 ORDER BY ordinal`, [versionId])
      expect(rows.rows).toEqual([{ question_key: "q2", ordinal: 1 }, { question_key: "q3", ordinal: 2 }])
      expect((await pool.query(`SELECT 1 FROM question_math`)).rowCount).toBe(0)
    })
  }, 120_000)
})

describe("figures on questions", () => {
  it("adds a figure question that agrees with its answer", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { groupIds } = await idsOf(pool, versionId)
      const added = await addQuestion(pool, { versionId, revision: 1, groupId: groupIds[0], question: rectQuestion("40 cm²"), actor: ACTOR })
      const q = (await loadVersionDetail(pool, versionId))?.sections[0].groups[0].questions.find((x) => x.id === added.id)

      expect(q?.figure).toEqual({ kind: "rect", w: 8, h: 5 })
    })
  }, 120_000)

  it.each([
    ["figure_mismatch", rectQuestion("13 cm²")],
    ["invalid_figure", rectQuestion("40 cm²", { figure: { kind: "rect", w: 0, h: 5 } })],
    ["invalid_figure", rectQuestion("40 cm²", { figure: "rect" })],
  ])("refuses %s on add, writing nothing", async (rule, question) => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { groupIds } = await idsOf(pool, versionId)
      const attempt = addQuestion(pool, { versionId, revision: 1, groupId: groupIds[0], question, actor: ACTOR })

      await expect(attempt).rejects.toBeInstanceOf(DraftRuleError)
      await expect(attempt).rejects.toMatchObject({ violations: [{ rule }] })
      expect((await pool.query(`SELECT 1 FROM question WHERE test_version_id = $1`, [versionId])).rowCount).toBe(2)
      expect(await revisionOf(pool, versionId)).toBe(1)
    })
  }, 120_000)

  it("an edit that breaks the figure is refused: prompt change or flipping the correct choice", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { groupIds } = await idsOf(pool, versionId)
      const { id } = await addQuestion(pool, { versionId, revision: 1, groupId: groupIds[0], question: rectQuestion("40 cm²"), actor: ACTOR })

      await expect(patchDraftQuestion(pool, { versionId, questionId: id, patch: { revision: 2, prompt: "What is the perimeter of this rectangle?" }, actor: ACTOR })).rejects.toBeInstanceOf(DraftRuleError)

      const { choices } = (await loadVersionDetail(pool, versionId))!.sections[0].groups[0].questions.find((x) => x.id === id)!
      await expect(
        patchDraftQuestion(pool, { versionId, questionId: id, patch: { revision: 2, choices: choices.map((c) => ({ id: c.id, label: c.label, isCorrect: !c.isCorrect })) }, actor: ACTOR }),
      ).rejects.toMatchObject({ violations: [{ rule: "figure_mismatch" }] })
      expect(await revisionOf(pool, versionId)).toBe(2)

      await patchDraftQuestion(pool, { versionId, questionId: id, patch: { revision: 2, figure: null }, actor: ACTOR })
      expect((await loadVersionDetail(pool, versionId))!.sections[0].groups[0].questions.find((x) => x.id === id)?.figure).toBeNull()
    })
  }, 120_000)
})

describe("updating a question", () => {
  async function one(pool: pg.Pool) {
    const { versionId } = await importDraft(pool)
    const { questionIds } = await idsOf(pool, versionId)
    const detail = await loadVersionDetail(pool, versionId)

    return { versionId, questionId: questionIds[0], choices: detail!.sections[0].groups[0].questions[0].choices }
  }

  it("replaces the whole choice list: ids kept, new ones added, left-out ones deleted, order as sent", async () => {
    await withDatabase(async (pool) => {
      const f = await one(pool)
      const out = await patchDraftQuestion(pool, {
        versionId: f.versionId, questionId: f.questionId, actor: ACTOR,
        patch: { revision: 1, choices: [{ label: "Maybe", isCorrect: false }, { id: f.choices[1].id, label: "No!", isCorrect: false }, { label: "Sure", isCorrect: true }] },
      })

      expect(out.revision).toBe(2)
      expect(out.choices.map((c) => [c.label, c.isCorrect])).toEqual([["Maybe", false], ["No!", false], ["Sure", true]])
      expect(out.choices[1].id).toBe(f.choices[1].id)
      expect(out.choices.map((c) => c.id)).not.toContain(f.choices[0].id)
      expect((await audits(pool)).at(-1)).toMatchObject({ action: "draft_question_updated", metadata: { versionId: f.versionId, revision: 2, clientId: ACTOR.clientId } })
    })
  }, 120_000)

  it("refuses a choice id from another question without changing anything", async () => {
    await withDatabase(async (pool) => {
      const f = await one(pool)
      const foreign = await pool.query<{ id: string }>(`SELECT c.id FROM choice c JOIN question q ON q.id = c.question_id WHERE q.id <> $1 LIMIT 1`, [f.questionId])

      await expect(
        patchDraftQuestion(pool, { versionId: f.versionId, questionId: f.questionId, actor: ACTOR, patch: { revision: 1, prompt: "Nope?", choices: [{ id: foreign.rows[0].id, label: "x", isCorrect: true }, { label: "y", isCorrect: false }] } }),
      ).rejects.toBeInstanceOf(InvalidDraftChoicesError)
      expect(await revisionOf(pool, f.versionId)).toBe(1)
    })
  }, 120_000)

  it("changes type, points, tags and prompt blocks; empty blocks clear them", async () => {
    await withDatabase(async (pool) => {
      const f = await one(pool)

      await patchDraftQuestion(pool, {
        versionId: f.versionId, questionId: f.questionId, actor: ACTOR,
        patch: { revision: 1, type: "multi_choice", points: 3, tags: ["x", "y"], promptBlocks: [{ kind: "text", value: "Add " }, { kind: "math", tex: "1+1", display: false }] },
      })

      const [q] = (await loadVersionDetail(pool, f.versionId))!.sections[0].groups[0].questions
      expect(q).toMatchObject({ type: "multi_choice", points: 3, tags: ["x", "y"], prompt: "Add 1+1" })
      expect(q.promptBlocks).toHaveLength(2)

      await patchDraftQuestion(pool, { versionId: f.versionId, questionId: f.questionId, actor: ACTOR, patch: { revision: 2, prompt: "Plain?", promptBlocks: [] } })
      expect((await loadVersionDetail(pool, f.versionId))!.sections[0].groups[0].questions[0]).toMatchObject({ prompt: "Plain?", promptBlocks: null })
    })
  }, 120_000)

  it("a question with a verified solution cannot be edited (it can still be moved and removed, see the tests above and in Task 11)", async () => {
    await withDatabase(async (pool) => {
      const f = await one(pool)

      await pool.query(`INSERT INTO question_math (question_id, canonical_spec, answer_spec, solution_blocks, verification_version, content_hash) VALUES ($1,'{}','{}','[]','v1','h')`, [f.questionId])
      await expect(
        patchDraftQuestion(pool, { versionId: f.versionId, questionId: f.questionId, actor: ACTOR, patch: { revision: 1, prompt: "Changed?" } }),
      ).rejects.toBeInstanceOf(MathQuestionLockedError)
      expect(await revisionOf(pool, f.versionId)).toBe(1)
    })
  }, 120_000)

  it("an edit that changes nothing is a no-op: no bump, no audit", async () => {
    await withDatabase(async (pool) => {
      const f = await one(pool)
      const out = await patchDraftQuestion(pool, {
        versionId: f.versionId, questionId: f.questionId, actor: ACTOR,
        patch: { revision: 1, prompt: "Question 1?", points: 1, type: "single_choice", tags: ["tag-a"], choices: f.choices.map((c) => ({ id: c.id, label: c.label, isCorrect: c.isCorrect })) },
      })

      expect(out.revision).toBe(1)
      expect(await revisionOf(pool, f.versionId)).toBe(1)
      expect(await audits(pool)).toEqual([])
    })
  }, 120_000)

  it("the interim revision-less save still bumps the revision and writes no audit row without an actor", async () => {
    await withDatabase(async (pool) => {
      const f = await one(pool)
      const out = await patchDraftQuestion(pool, { versionId: f.versionId, questionId: f.questionId, patch: { prompt: "Interim?" } })

      expect(out.revision).toBe(2)
      expect(await revisionOf(pool, f.versionId)).toBe(2)
      expect(await audits(pool)).toEqual([])
    })
  }, 120_000)

  it("a stale revision loses with the current one; a failing audit rolls the edit back", async () => {
    await withDatabase(async (pool) => {
      const f = await one(pool)

      await expect(
        patchDraftQuestion(pool, { versionId: f.versionId, questionId: f.questionId, actor: ACTOR, patch: { revision: 9, prompt: "Late?" } }),
      ).rejects.toMatchObject({ revision: 1 })

      await pool.query(`ALTER TABLE admin_audit_log ADD CONSTRAINT refuse_edit CHECK (action <> 'draft_question_updated') NOT VALID`)
      await expect(
        patchDraftQuestion(pool, { versionId: f.versionId, questionId: f.questionId, actor: ACTOR, patch: { revision: 1, prompt: "Rolled back?" } }),
      ).rejects.toThrow(/refuse_edit/)
      expect((await pool.query<{ prompt: string }>(`SELECT prompt FROM question WHERE id = $1`, [f.questionId])).rows[0].prompt).toBe("Question 1?")
      expect(await revisionOf(pool, f.versionId)).toBe(1)
    })
  }, 120_000)
})

describe("stale revisions and unknown targets on question writes", () => {
  it("add and remove lose to a newer revision and write nothing", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importDraft(pool)
      const { groupIds, questionIds } = await idsOf(pool, versionId)
      const question = { prompt: "Late?", type: "single_choice" as const, points: 1, choices: [{ label: "y", isCorrect: true }, { label: "n", isCorrect: false }] }

      await expect(addQuestion(pool, { versionId, revision: 9, groupId: groupIds[0], question, actor: ACTOR })).rejects.toMatchObject({ revision: 1 })
      await expect(removeQuestion(pool, { versionId, questionId: questionIds[0], revision: 9, actor: ACTOR })).rejects.toBeInstanceOf(DraftChangedError)
      expect((await pool.query(`SELECT 1 FROM question WHERE test_version_id = $1`, [versionId])).rowCount).toBe(2)
      expect(await revisionOf(pool, versionId)).toBe(1)
    })
  }, 120_000)

  it("add to a group of another version and remove of a foreign question are not found", async () => {
    await withDatabase(async (pool) => {
      const a = await importDraft(pool)
      const b = await importDraft(pool)
      const idsA = await idsOf(pool, a.versionId)
      const idsB = await idsOf(pool, b.versionId)
      const question = { prompt: "Where?", type: "single_choice" as const, points: 1, choices: [{ label: "y", isCorrect: true }, { label: "n", isCorrect: false }] }

      await expect(addQuestion(pool, { versionId: a.versionId, revision: 1, groupId: idsB.groupIds[0], question, actor: ACTOR })).rejects.toBeInstanceOf(DraftNodeNotFoundError)
      await expect(removeQuestion(pool, { versionId: a.versionId, questionId: idsB.questionIds[0], revision: 1, actor: ACTOR })).rejects.toBeInstanceOf(DraftQuestionNotFoundError)
      expect(await revisionOf(pool, a.versionId)).toBe(1)
      expect(idsA.questionIds).toHaveLength(2)
    })
  }, 120_000)
})

describe("reorder", () => {
  async function two(pool: pg.Pool) {
    const { versionId } = await importTestDocument(pool, twoSections())
    const ids = await idsOf(pool, versionId)
    const keys = async () => (await pool.query<{ question_key: string }>(`SELECT question_key FROM question WHERE test_version_id = $1 ORDER BY ordinal`, [versionId])).rows.map((r) => r.question_key)

    return { versionId, ...ids, keys }
  }

  it("reorders sections, and question ordinals follow", async () => {
    await withDatabase(async (pool) => {
      const f = await two(pool)

      await reorderDraft(pool, { versionId: f.versionId, revision: 1, order: { sections: [f.sectionIds[1], f.sectionIds[0]] }, actor: ACTOR })

      expect(await f.keys()).toEqual(["c", "d", "a", "b"])
      expect((await loadVersionDetail(pool, f.versionId))?.sections.map((s) => s.title)).toEqual(["Two", "One"])
      expect((await audits(pool)).at(-1)).toMatchObject({ action: "draft_reordered", metadata: { revision: 2 } })
    })
  }, 120_000)

  it("reorders groups inside a section", async () => {
    await withDatabase(async (pool) => {
      const { versionId } = await importTestDocument(pool, testDocumentSchema.parse({
        title: "G", slug: "g-order", durationSeconds: 60,
        sections: [{
          title: "S", type: "reading", durationSeconds: 60, navigation: "free", allowAnswerChange: true, playback: null,
          groups: ["a", "b"].map((k) => ({ questions: [{ questionKey: k, prompt: `${k}?`, type: "single_choice", points: 1, choices: [{ label: "y", isCorrect: true }, { label: "n", isCorrect: false }] }] })),
        }],
      }))
      const { sectionIds, groupIds } = await idsOf(pool, versionId)

      await reorderDraft(pool, { versionId, revision: 1, order: { groups: { [sectionIds[0]]: [groupIds[1], groupIds[0]] } }, actor: ACTOR })

      expect((await pool.query<{ question_key: string }>(`SELECT question_key FROM question WHERE test_version_id = $1 ORDER BY ordinal`, [versionId])).rows.map((r) => r.question_key)).toEqual(["b", "a"])
      expect(await revisionOf(pool, versionId)).toBe(2)
    })
  }, 120_000)

  it("reorders questions inside a group and moves one to another group, locked math included", async () => {
    await withDatabase(async (pool) => {
      const f = await two(pool)

      await pool.query(`INSERT INTO question_math (question_id, canonical_spec, answer_spec, solution_blocks, verification_version, content_hash) VALUES ($1,'{}','{}','[]','v1','h')`, [f.questionIds[0]])
      await reorderDraft(pool, {
        versionId: f.versionId, revision: 1, actor: ACTOR,
        order: { questions: { [f.groupIds[0]]: [f.questionIds[1]], [f.groupIds[1]]: [f.questionIds[0], f.questionIds[3], f.questionIds[2]] } },
      })

      expect(await f.keys()).toEqual(["b", "a", "d", "c"])
      const detail = await loadVersionDetail(pool, f.versionId)

      expect(detail?.sections[1].groups[0].questions.map((q) => [q.questionKey, q.locked])).toEqual([["a", true], ["d", false], ["c", false]])
      expect((await pool.query<{ ordinal: number }>(`SELECT ordinal FROM question WHERE test_version_id = $1 ORDER BY ordinal`, [f.versionId])).rows.map((r) => r.ordinal)).toEqual([1, 2, 3, 4])
    })
  }, 120_000)

  it("an order that changes nothing writes nothing, and a stale revision is refused", async () => {
    await withDatabase(async (pool) => {
      const f = await two(pool)
      const same = { sections: f.sectionIds, questions: { [f.groupIds[0]]: [f.questionIds[0], f.questionIds[1]] } }

      expect(await reorderDraft(pool, { versionId: f.versionId, revision: 1, order: same, actor: ACTOR })).toEqual({ revision: 1 })
      expect(await revisionOf(pool, f.versionId)).toBe(1)
      expect(await audits(pool)).toEqual([])
      await expect(reorderDraft(pool, { versionId: f.versionId, revision: 9, order: { sections: [f.sectionIds[1], f.sectionIds[0]] }, actor: ACTOR })).rejects.toMatchObject({ revision: 1 })
      expect(await f.keys()).toEqual(["a", "b", "c", "d"])
    })
  }, 120_000)

  interface Fx { sectionIds: string[]; groupIds: string[]; questionIds: string[] }

  it.each([
    ["a question in two groups, none left behind", (f: Fx) => ({ questions: { [f.groupIds[0]]: [f.questionIds[0], f.questionIds[1]], [f.groupIds[1]]: [f.questionIds[0], f.questionIds[2], f.questionIds[3]] } })],
    ["a section left out", (f: Fx) => ({ sections: [f.sectionIds[0]] })],
    ["a section twice", (f: Fx) => ({ sections: [f.sectionIds[0], f.sectionIds[0]] })],
    ["an unknown id", (f: Fx) => ({ sections: [f.sectionIds[0], "00000000-0000-4000-8000-000000000000"] })],
    ["a group moved to another section", (f: Fx) => ({ groups: { [f.sectionIds[0]]: [f.groupIds[1]] } })],
    ["a question named twice", (f: Fx) => ({ questions: { [f.groupIds[0]]: [f.questionIds[0], f.questionIds[0]] } })],
    ["a question left behind", (f: Fx) => ({ questions: { [f.groupIds[0]]: [f.questionIds[0]] } })],
    ["a group of another version", () => ({ questions: { "00000000-0000-4000-8000-000000000000": [] } })],
  ])("refuses %s and writes nothing", async (_name, order) => {
    await withDatabase(async (pool) => {
      const f = await two(pool)

      await expect(reorderDraft(pool, { versionId: f.versionId, revision: 1, order: order(f), actor: ACTOR })).rejects.toBeInstanceOf(InvalidOrderError)
      expect(await f.keys()).toEqual(["a", "b", "c", "d"])
      expect(await revisionOf(pool, f.versionId)).toBe(1)
    })
  }, 120_000)
})
