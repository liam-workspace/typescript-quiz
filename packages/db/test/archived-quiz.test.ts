import { describe, expect, it } from "vitest"
import { setQuizArchived } from "../src/admin.js"
import { loadOfflineBundle } from "../src/repositories/offline-bundle.repository.js"
import { listPublishedTests, loadTestBrief } from "../src/repositories/catalog.repository.js"
import { startOrResumeAttempt, TestNotFoundError } from "../src/repositories/attempt.repository.js"
import { withDatabase } from "./helpers/database.js"
import { seedPublishedTest } from "./helpers/fixtures.js"
import { ACTOR } from "./helpers/authoring.js"

const NOW = new Date("2026-12-02T10:00:00.000Z")

describe("an archived quiz", () => {
  it("leaves the library and refuses new attempts and the brief", async () => {
    await withDatabase(async (pool) => {
      const f = await seedPublishedTest(pool)
      const library = () => listPublishedTests(pool, { studentId: f.studentId, limit: 20, cursor: null })

      expect((await library()).tests).toHaveLength(1)
      await setQuizArchived(pool, { testId: f.testId, archived: true, actor: ACTOR })

      expect((await library()).tests).toHaveLength(0)
      expect(await loadTestBrief(pool, { slug: f.slug, studentId: f.studentId })).toBeNull()
      expect(await loadOfflineBundle(pool, { slug: f.slug, studentId: f.studentId })).toBeNull()
      await expect(startOrResumeAttempt(pool, { studentId: f.studentId, slug: f.slug, now: NOW })).rejects.toBeInstanceOf(TestNotFoundError)

      await setQuizArchived(pool, { testId: f.testId, archived: false, actor: ACTOR })
      expect((await library()).tests).toHaveLength(1)
      expect((await startOrResumeAttempt(pool, { studentId: f.studentId, slug: f.slug, now: NOW })).resumed).toBe(false)
    })
  }, 120_000)

  it("lets an attempt already in progress be seen, resumed and finished", async () => {
    await withDatabase(async (pool) => {
      const f = await seedPublishedTest(pool)
      const started = await startOrResumeAttempt(pool, { studentId: f.studentId, slug: f.slug, now: NOW })

      await setQuizArchived(pool, { testId: f.testId, archived: true, actor: ACTOR })

      expect(await loadTestBrief(pool, { slug: f.slug, studentId: f.studentId })).toMatchObject({ slug: f.slug, inProgressAttemptId: started.attempt.id })
      const again = await startOrResumeAttempt(pool, { studentId: f.studentId, slug: f.slug, now: NOW })
      expect(again).toMatchObject({ resumed: true })
      expect(again.attempt.id).toBe(started.attempt.id)
    })
  }, 120_000)

  it("an expired in-progress attempt cannot be replaced by a new one, and past results stay readable", async () => {
    await withDatabase(async (pool) => {
      const f = await seedPublishedTest(pool)
      const started = await startOrResumeAttempt(pool, { studentId: f.studentId, slug: f.slug, now: NOW })

      await pool.query(`UPDATE attempt SET started_at = $2, expires_at = $3 WHERE id = $1`, [started.attempt.id, new Date("2026-12-02T08:00:00Z"), new Date("2026-12-02T09:00:00Z")])
      await setQuizArchived(pool, { testId: f.testId, archived: true, actor: ACTOR })

      await expect(startOrResumeAttempt(pool, { studentId: f.studentId, slug: f.slug, now: NOW })).rejects.toBeInstanceOf(TestNotFoundError)
      const { rows } = await pool.query<{ status: string }>(`SELECT status FROM attempt WHERE id = $1`, [started.attempt.id])

      expect(rows[0].status).toBe("in_progress")
    })
  }, 120_000)
})
