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
