import { randomUUID } from "node:crypto"
import { describe, expect, it } from "vitest"
import { listAttemptHistory } from "../src/repositories/attempt-result.repository.js"
import { createOfflineAttempt } from "../src/repositories/offline-journal.repository.js"
import { startOrResumeAttempt, TestNotFoundError } from "../src/repositories/attempt.repository.js"
import { listPublishedTests, loadTestBrief } from "../src/repositories/catalog.repository.js"
import { loadOfflineBundle } from "../src/repositories/offline-bundle.repository.js"
import { addHiddenQuiz, addStudent, assignRow, finishAttempt, setVisibility } from "./helpers/access.js"
import { withDatabase } from "./helpers/database.js"
import { seedPublishedTest } from "./helpers/fixtures.js"

const page = { limit: 20, cursor: null }

describe("who sees a quiz: library list, brief, offline bundle", () => {
  it("shows an open quiz to everyone; an assignment on it only adds the due date", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const other = await addStudent(pool, "Other")
      await assignRow(pool, fx.testId, fx.studentId, "2026-12-03")
      const mine = await listPublishedTests(pool, { studentId: fx.studentId, ...page })
      const theirs = await listPublishedTests(pool, { studentId: other, ...page })
      expect(mine.tests[0]).toMatchObject({ assigned: true, dueDate: "2026-12-03" })
      expect(theirs.tests[0]).toMatchObject({ assigned: false, dueDate: null })
      expect(await loadTestBrief(pool, { slug: fx.slug, studentId: other })).not.toBeNull()
    })
  }, 120_000)

  it("hides an 'assigned' quiz from an unassigned learner in all three places, not from the assigned one", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const other = await addStudent(pool, "Other")
      await setVisibility(pool, fx.testId, "assigned")
      await assignRow(pool, fx.testId, fx.studentId)
      const seen = async (studentId: string) => ({
        list: (await listPublishedTests(pool, { studentId, ...page })).tests.length,
        brief: (await loadTestBrief(pool, { slug: fx.slug, studentId })) !== null,
        bundle: (await loadOfflineBundle(pool, { slug: fx.slug, studentId })) !== null,
      })
      expect(await seen(fx.studentId)).toEqual({ list: 1, brief: true, bundle: true })
      expect(await seen(other)).toEqual({ list: 0, brief: false, bundle: false })
    })
  }, 120_000)

  it("keeps a hidden quiz in the library while the learner is inside an attempt", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      await pool.query(`INSERT INTO attempt (student_id, test_version_id, status) VALUES ($1, $2, 'in_progress')`, [fx.studentId, fx.versionId])
      await setVisibility(pool, fx.testId, "assigned")
      const { tests } = await listPublishedTests(pool, { studentId: fx.studentId, ...page })
      expect(tests).toHaveLength(1)
      expect(tests[0].inProgressAttemptId).not.toBeNull()
      expect(await loadTestBrief(pool, { slug: fx.slug, studentId: fx.studentId })).not.toBeNull()
    })
  }, 120_000)

  it("an assignment unhides only its own quiz", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const quizB = await addHiddenQuiz(pool, "quiz-b")
      await setVisibility(pool, fx.testId, "assigned")
      await assignRow(pool, fx.testId, fx.studentId)
      const { tests } = await listPublishedTests(pool, { studentId: fx.studentId, ...page })
      expect(tests.map((t) => t.slug)).toEqual([fx.slug])
      expect(await loadTestBrief(pool, { slug: fx.slug, studentId: fx.studentId })).not.toBeNull()
      expect(await loadOfflineBundle(pool, { slug: fx.slug, studentId: fx.studentId })).not.toBeNull()
      expect(await loadTestBrief(pool, { slug: "quiz-b", studentId: fx.studentId })).toBeNull()
      expect(await loadOfflineBundle(pool, { slug: "quiz-b", studentId: fx.studentId })).toBeNull()
      expect(quizB.testId).not.toBe(fx.testId)
    })
  }, 120_000)

  it("a live attempt unhides only that learner's own quiz", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const other = await addStudent(pool, "Other")
      await addHiddenQuiz(pool, "quiz-b")
      await setVisibility(pool, fx.testId, "assigned")
      await pool.query(`INSERT INTO attempt (student_id, test_version_id, status) VALUES ($1, $2, 'in_progress')`, [fx.studentId, fx.versionId])
      const mine = await listPublishedTests(pool, { studentId: fx.studentId, ...page })
      const theirs = await listPublishedTests(pool, { studentId: other, ...page })
      expect(mine.tests.map((t) => t.slug)).toEqual([fx.slug])
      expect(theirs.tests).toHaveLength(0)
      expect(await loadTestBrief(pool, { slug: fx.slug, studentId: other })).toBeNull()
      expect(await loadTestBrief(pool, { slug: "quiz-b", studentId: fx.studentId })).toBeNull()
    })
  }, 120_000)
})

describe("starting and resuming under a hidden quiz", () => {
  const start = (pool: import("pg").Pool, studentId: string, slug: string) =>
    startOrResumeAttempt(pool, { studentId, slug, now: new Date() })
  const attempts = async (pool: import("pg").Pool) => (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM attempt`)).rows[0].n

  it("refuses a new attempt on a hidden quiz, allows it once assigned", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      await setVisibility(pool, fx.testId, "assigned")
      await expect(start(pool, fx.studentId, fx.slug)).rejects.toBeInstanceOf(TestNotFoundError)
      expect(await attempts(pool)).toBe(0)
      await assignRow(pool, fx.testId, fx.studentId)
      expect((await start(pool, fx.studentId, fx.slug)).resumed).toBe(false)
    })
  }, 120_000)

  it("pins the learner and the quiz: another learner's or another quiz's assignment does not unlock", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const other = await addStudent(pool, "Other")
      const quizB = await addHiddenQuiz(pool, "quiz-b")
      await setVisibility(pool, fx.testId, "assigned")
      await assignRow(pool, fx.testId, other)
      await assignRow(pool, quizB.testId, fx.studentId)
      await expect(start(pool, fx.studentId, fx.slug)).rejects.toBeInstanceOf(TestNotFoundError)
      await expect(start(pool, other, "quiz-b")).rejects.toBeInstanceOf(TestNotFoundError)
      expect((await start(pool, other, fx.slug)).resumed).toBe(false)
      expect((await start(pool, fx.studentId, "quiz-b")).resumed).toBe(false)
    })
  }, 120_000)

  it("refuses an archived quiz even when it is visible, and an unknown slug", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const quizB = await addHiddenQuiz(pool, "quiz-b")
      await assignRow(pool, quizB.testId, fx.studentId)
      await pool.query(`UPDATE test SET archived_at = now() WHERE id = $1`, [quizB.testId])
      await expect(start(pool, fx.studentId, "quiz-b")).rejects.toBeInstanceOf(TestNotFoundError)
      await expect(start(pool, fx.studentId, "nope")).rejects.toBeInstanceOf(TestNotFoundError)
      expect((await start(pool, fx.studentId, fx.slug)).resumed).toBe(false)
    })
  }, 120_000)

  it("RESUMES a live attempt after the quiz is hidden and the learner unassigned", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const first = await start(pool, fx.studentId, fx.slug)
      await setVisibility(pool, fx.testId, "assigned")
      const again = await start(pool, fx.studentId, fx.slug)
      expect(again.resumed).toBe(true)
      expect(again.attempt.id).toBe(first.attempt.id)
    })
  }, 120_000)

  it("does not replace a timed-out attempt by a new one on a hidden quiz", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const stale = randomUUID()
      await pool.query(
        `INSERT INTO attempt (id, student_id, test_version_id, status, started_at, expires_at)
         VALUES ($1, $2, $3, 'in_progress', now() - interval '2 hours', now() - interval '1 hour')`,
        [stale, fx.studentId, fx.versionId],
      )
      await setVisibility(pool, fx.testId, "assigned")
      await expect(start(pool, fx.studentId, fx.slug)).rejects.toBeInstanceOf(TestNotFoundError)
      expect((await pool.query<{ status: string }>(`SELECT status FROM attempt WHERE id = $1`, [stale])).rows[0].status).toBe("in_progress")
      expect(await attempts(pool)).toBe(1)
    })
  }, 120_000)
})

describe("an offline sync cannot adopt an attempt on a quiz the learner cannot see", () => {
  // eslint-disable-next-line max-params -- Test shorthand.
  const adopt = (pool: import("pg").Pool, studentId: string, versionId: string, slug: string) =>
    createOfflineAttempt(pool, { attemptId: randomUUID(), studentId, testVersionId: versionId, slug, now: new Date() })

  it("refuses a guessed hidden version, adopts for the assigned learner and the open quiz", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const other = await addStudent(pool, "Other")
      const quizB = await addHiddenQuiz(pool, "quiz-b")
      await assignRow(pool, quizB.testId, other)
      await assignRow(pool, fx.testId, other)
      expect(await adopt(pool, fx.studentId, quizB.versionId, "quiz-b")).toEqual({ kind: "version_unavailable" })
      expect((await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM attempt`)).rows[0].n).toBe(0)
      expect(await adopt(pool, other, quizB.versionId, "quiz-b")).toEqual({ kind: "created" })
      expect(await adopt(pool, fx.studentId, fx.versionId, fx.slug)).toEqual({ kind: "created" })
    })
  }, 120_000)

  it("refuses a hidden quiz that another learner's assignment does not unlock, and a timed-out attempt is not replaced", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const other = await addStudent(pool, "Other")
      await setVisibility(pool, fx.testId, "assigned")
      await assignRow(pool, fx.testId, other)
      const stale = randomUUID()
      await pool.query(
        `INSERT INTO attempt (id, student_id, test_version_id, status, started_at, expires_at)
         VALUES ($1, $2, $3, 'in_progress', now() - interval '2 hours', now() - interval '1 hour')`,
        [stale, fx.studentId, fx.versionId],
      )
      expect(await adopt(pool, fx.studentId, fx.versionId, fx.slug)).toEqual({ kind: "version_unavailable" })
      expect((await pool.query<{ status: string }>(`SELECT status FROM attempt WHERE id = $1`, [stale])).rows[0].status).toBe("in_progress")
    })
  }, 120_000)

  it("an existing attempt keeps its answers: re-syncing it after the quiz is hidden is still 'exists'", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const attemptId = randomUUID()
      const input = { attemptId, studentId: fx.studentId, testVersionId: fx.versionId, slug: fx.slug, now: new Date() }
      expect(await createOfflineAttempt(pool, input)).toEqual({ kind: "created" })
      await setVisibility(pool, fx.testId, "assigned")
      expect(await createOfflineAttempt(pool, input)).toEqual({ kind: "exists" })
    })
  }, 120_000)

  it("adopts for a learner issued the bundle while visible, then unassigned; a guessed id stays refused", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const other = await addStudent(pool, "Other")
      const quizB = await addHiddenQuiz(pool, "quiz-b")
      await assignRow(pool, quizB.testId, fx.studentId)
      await assignRow(pool, quizB.testId, other)
      expect(await loadOfflineBundle(pool, { slug: "quiz-b", studentId: fx.studentId })).not.toBeNull()
      await pool.query(`DELETE FROM test_assignment WHERE test_id = $1`, [quizB.testId])
      await assignRow(pool, quizB.testId, other)
      expect(await adopt(pool, fx.studentId, quizB.versionId, "quiz-b")).toEqual({ kind: "created" })
      // `other` was never issued a bundle, so it cannot ride on fx's record.
      await pool.query(`DELETE FROM test_assignment WHERE student_id = $1`, [other])
      expect(await adopt(pool, other, quizB.versionId, "quiz-b")).toEqual({ kind: "version_unavailable" })
    })
  }, 120_000)

  it("serves and records no bundle for a hidden quiz, even mid-attempt; one record per learner and version", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const other = await addStudent(pool, "Other")
      const quizB = await addHiddenQuiz(pool, "quiz-b")
      const issues = async () => (await pool.query<{ student_id: string, test_version_id: string }>(`SELECT student_id, test_version_id FROM offline_bundle_issue`)).rows
      expect(await loadOfflineBundle(pool, { slug: "quiz-b", studentId: fx.studentId })).toBeNull()
      expect(await issues()).toEqual([])
      await setVisibility(pool, fx.testId, "assigned")
      await pool.query(`INSERT INTO attempt (student_id, test_version_id, status) VALUES ($1, $2, 'in_progress')`, [fx.studentId, fx.versionId])
      await loadOfflineBundle(pool, { slug: fx.slug, studentId: fx.studentId })
      expect(await issues()).toEqual([])
      await setVisibility(pool, fx.testId, "everyone")
      await loadOfflineBundle(pool, { slug: fx.slug, studentId: fx.studentId })
      await loadOfflineBundle(pool, { slug: fx.slug, studentId: fx.studentId })
      expect(await issues()).toEqual([{ student_id: fx.studentId, test_version_id: fx.versionId }])
      expect(other).not.toBe(fx.studentId)
      expect(quizB.versionId).not.toBe(fx.versionId)
    })
  }, 120_000)

  it("refuses a new attempt on an archived quiz, even when visible or issued", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const quizB = await addHiddenQuiz(pool, "quiz-b")
      await assignRow(pool, quizB.testId, fx.studentId)
      await loadOfflineBundle(pool, { slug: "quiz-b", studentId: fx.studentId })
      await pool.query(`UPDATE test SET archived_at = now() WHERE id = $1`, [quizB.testId])
      expect(await adopt(pool, fx.studentId, quizB.versionId, "quiz-b")).toEqual({ kind: "version_unavailable" })
      expect(await adopt(pool, fx.studentId, fx.versionId, fx.slug)).toEqual({ kind: "created" })
    })
  }, 120_000)

  it("keeps past results after the quiz is hidden and the learner unassigned", async () => {
    await withDatabase(async (pool) => {
      const fx = await seedPublishedTest(pool)
      const other = await addStudent(pool, "Other")
      await finishAttempt(pool, fx.studentId, fx.versionId)
      await setVisibility(pool, fx.testId, "assigned")
      const mine = await listAttemptHistory(pool, { studentId: fx.studentId, status: "finished", limit: 20, cursor: null })
      const theirs = await listAttemptHistory(pool, { studentId: other, status: "finished", limit: 20, cursor: null })
      expect(mine.attempts).toHaveLength(1)
      expect(theirs.attempts).toHaveLength(0)
    })
  }, 120_000)
})
