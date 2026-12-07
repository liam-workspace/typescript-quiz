import { describe, expect, it } from "vitest"
import { listPublishedTests, loadTestBrief } from "../src/repositories/catalog.repository.js"
import { loadOfflineBundle } from "../src/repositories/offline-bundle.repository.js"
import { addHiddenQuiz, addStudent, assignRow, setVisibility } from "./helpers/access.js"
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
