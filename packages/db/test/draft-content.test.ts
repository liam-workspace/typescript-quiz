import type pg from "pg"
import { describe, expect, it } from "vitest"
import { testDocumentSchema } from "@pp/common"
import {
  DraftChangedError,
  DraftNodeNotFoundError,
  DraftRuleError,
  MediaNotFoundError,
  PublishedVersionMutationError,
  addGroup,
  addSection,
  commitChange,
  exportTestDocument,
  importTestDocument,
  patchDraftSettings,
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
