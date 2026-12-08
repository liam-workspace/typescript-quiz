import type pg from "pg"
import { describe, expect, it } from "vitest"
import { setQuizArchived } from "../src/admin.js"
import { loadOfflineBundle } from "../src/repositories/offline-bundle.repository.js"
import { listPublishedTests, loadTestBrief } from "../src/repositories/catalog.repository.js"
import { startOrResumeAttempt, submitAttempt, TestNotFoundError } from "../src/repositories/attempt.repository.js"
import { applyResponse } from "../src/repositories/response.repository.js"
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

      const outcome = await submitAttempt(pool, { attemptId: started.attempt.id, now: NOW, applyRemainder: async (tx, attempt) => [
          await applyResponse(tx, {
            attemptId: attempt.id,
            questionId: f.questionIds[1],
            testVersionId: attempt.testVersionId,
            clientInstanceId: "archived-device",
            seq: 1,
            selectedChoiceIds: [f.choiceIds[2]],
            answeredAt: NOW,
            timeSpentMs: 750,
            allowAnswerChange: true,
            now: NOW,
          }),
        ],
      })
      const { rows } = await pool.query<{ status: string }>(`SELECT status FROM attempt WHERE id = $1`, [started.attempt.id])

      expect(outcome.kind).toBe("submitted")
      expect(rows[0].status).toBe("submitted")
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

  it("a start racing the archive waits for it and is then refused", async () => {
    await withDatabase(async (pool) => {
      const f = await seedPublishedTest(pool)
      const archiver = await pool.connect()

      try {
        await archiver.query("BEGIN")
        await archiver.query(`UPDATE test SET archived_at = now() WHERE id = $1`, [f.testId])

        const start = startOrResumeAttempt(pool, { studentId: f.studentId, slug: f.slug, now: NOW })
        const settled = start.then(
          () => "started",
          (error: unknown) => error,
        )

        await waitForLockWait(pool)
        await archiver.query("COMMIT")

        expect(await settled).toBeInstanceOf(TestNotFoundError)
        const { rows } = await pool.query<{ n: string }>(`SELECT count(*) AS n FROM attempt WHERE student_id = $1`, [f.studentId])

        expect(rows[0].n).toBe("0")
      } finally {
        archiver.release()
      }
    })
  }, 120_000)
})

async function waitForLockWait(pool: pg.Pool): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    const { rows } = await pool.query(`SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock'`)

    if (rows.length > 0) {
      return
    }

    await new Promise<void>((resolve) => {
      setTimeout(resolve, 50)
    })
  }

  throw new Error("the start never waited on the archive lock")
}
