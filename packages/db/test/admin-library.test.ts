import { describe, expect, it } from "vitest"
import {
  listAdminMedia,
  listAdminQuestions,
  listAdminTests,
  loadAdminMedia,
  loadAdminTestDetail,
  recordMediaAsset,
  recordMediaAssetOrExisting,
  reviseQuiz,
  setQuizArchived,
} from "../src/admin.js"
import { InvalidCursorError } from "../src/repositories/catalog.repository.js"
import { withDatabase } from "./helpers/database.js"
import { ACTOR, audits, importDraft, publish, simpleDoc } from "./helpers/authoring.js"

describe("quiz list and detail", () => {
  it("carries slug, level, versions, question count and the draft's revision", async () => {
    await withDatabase(async (pool) => {
      const { testId, slug } = await importDraft(pool, simpleDoc("lib-quiz", 3))

      await publish(pool, testId)
      const revised = await reviseQuiz(pool, { testId, actor: ACTOR })
      const page = await listAdminTests(pool, { limit: 20, cursor: null })

      expect(page.items).toEqual([
        expect.objectContaining({
          id: testId, slug, status: "draft", archived: false, level: "primary-step-1",
          publishedVersion: 1, draftVersionId: revised.versionId, draftVersion: 2, draftRevision: 1,
          questionCount: 3, durationSeconds: 60,
        }),
      ])

      const detail = await loadAdminTestDetail(pool, testId)

      expect(detail?.revision).toBe(1)
      expect(detail?.versions).toEqual([
        { versionId: revised.versionId, version: 2, publishedAt: null, revision: 1, attemptCount: 0 },
        expect.objectContaining({ version: 1, revision: 1, attemptCount: 0 }),
      ])
      expect(detail?.versions?.[1].publishedAt).toEqual(expect.any(String))
    })
  }, 120_000)

  it("an archived quiz reads as archived and is found by that filter only", async () => {
    await withDatabase(async (pool) => {
      const { testId } = await importDraft(pool)

      await publish(pool, testId)
      await setQuizArchived(pool, { testId, archived: true, actor: ACTOR })

      const all = await listAdminTests(pool, { limit: 20, cursor: null })
      const archived = await listAdminTests(pool, { limit: 20, cursor: null, status: "archived" })
      const published = await listAdminTests(pool, { limit: 20, cursor: null, status: "published" })

      expect(all.items[0]).toMatchObject({ status: "archived", archived: true })
      expect(archived.items).toHaveLength(1)
      expect(published.items).toHaveLength(0)
    })
  }, 120_000)
})

describe("media library", () => {
  const asset = (n: number, kind: "audio" | "image" = "audio", originalName: string | null = null) => ({
    kind, filename: `file-${n}.${kind === "audio" ? "mp3" : "png"}`,
    mimeType: kind === "audio" ? "audio/mpeg" : "image/png", byteSize: n, checksum: `sum-${n}`, originalName,
  })

  it("lists newest first with a cursor, filters by kind, searches both names and counts use", async () => {
    await withDatabase(async (pool) => {
      await recordMediaAsset(pool, asset(1, "audio", "Library Book.mp3"))
      await recordMediaAsset(pool, asset(2, "image", "garden.png"))
      const third = await recordMediaAsset(pool, asset(3, "audio"))

      const first = await listAdminMedia(pool, { limit: 2, cursor: null })
      expect(first.items.map((i) => i.filename)).toEqual(["file-3.mp3", "file-2.png"])
      expect(first.nextCursor).not.toBeNull()

      const rest = await listAdminMedia(pool, { limit: 2, cursor: first.nextCursor })
      expect(rest.items.map((i) => i.filename)).toEqual(["file-1.mp3"])
      expect(rest.nextCursor).toBeNull()

      expect((await listAdminMedia(pool, { limit: 20, cursor: null, kind: "image" })).items.map((i) => i.filename)).toEqual(["file-2.png"])
      expect((await listAdminMedia(pool, { limit: 20, cursor: null, search: "library" })).items.map((i) => i.originalName)).toEqual(["Library Book.mp3"])
      expect((await listAdminMedia(pool, { limit: 20, cursor: null, search: "file-3" })).items).toHaveLength(1)

      const { versionId } = await importDraft(pool)
      await pool.query(
        `INSERT INTO stimulus (test_version_id, type, media_asset_id) VALUES ($1, 'audio', $2), ($1, 'audio', $2)`,
        [versionId, third.id],
      )
      expect((await loadAdminMedia(pool, third.id))?.usedBy).toBe(2)
      expect(await loadAdminMedia(pool, "00000000-0000-4000-8000-000000000000")).toBeNull()
    })
  }, 120_000)

  it("recordMediaAssetOrExisting creates once, then returns the existing row", async () => {
    await withDatabase(async (pool) => {
      const first = await recordMediaAssetOrExisting(pool, asset(7), ACTOR)
      const again = await recordMediaAssetOrExisting(pool, { ...asset(7), originalName: "other.mp3" }, ACTOR)

      expect(first.created).toBe(true)
      expect(again).toMatchObject({ created: false, row: { id: first.row.id } })
      expect((await pool.query(`SELECT 1 FROM media_asset`)).rowCount).toBe(1)
      expect((await audits(pool)).map((a) => a.action)).toEqual(["media_uploaded"])
    })
  }, 120_000)

  it("a bad cursor is the existing InvalidCursorError", async () => {
    await withDatabase(async (pool) => {
      await expect(listAdminMedia(pool, { limit: 5, cursor: "not-a-cursor" })).rejects.toBeInstanceOf(InvalidCursorError)
    })
  }, 120_000)
})

describe("question search carries where a question lives", () => {
  it("names the quiz, section, version and whether the latest version is a draft", async () => {
    await withDatabase(async (pool) => {
      const { testId, versionId } = await importDraft(pool, simpleDoc("qs-quiz", 2))

      await publish(pool, testId)
      const revised = await reviseQuiz(pool, { testId, actor: ACTOR })
      const page = await listAdminQuestions(pool, { limit: 20, cursor: null, testId })

      expect(page.items).toHaveLength(2)
      expect(page.items[0]).toMatchObject({ testId, testTitle: "Authoring quiz", versionId: revised.versionId, draft: true, sectionTitle: "Reading", sectionType: "reading" })
      expect(page.items.every((i) => i.versionId !== versionId)).toBe(true)
    })
  }, 120_000)

  it("searches the prompt and keeps a published quiz's versionId", async () => {
    await withDatabase(async (pool) => {
      const { testId, versionId } = await importDraft(pool, simpleDoc("qs-two", 2))

      await publish(pool, testId)

      const found = await listAdminQuestions(pool, { limit: 20, cursor: null, search: "Question 2" })

      expect(found.items).toHaveLength(1)
      expect(found.items[0]).toMatchObject({ versionId, draft: false })
    })
  }, 120_000)
})
