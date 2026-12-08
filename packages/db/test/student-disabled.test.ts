import { describe, expect, it } from "vitest"
import { findStudentBySubject, isStudentDisabled, upsertStudentBySubject } from "../src/repositories/student.repository.js"
import { withDatabase } from "./helpers/database.js"

const ID = { subjectClaim: "sub-kid", email: "kid@example.test", displayName: "Kid" }

describe("a paused learner", () => {
  it("is active by default, unknown subjects are not disabled, sign-in cannot clear a pause", async () => {
    await withDatabase(async (pool) => {
      const { student } = await upsertStudentBySubject(pool, ID)
      expect(student.disabledAt).toBeNull()
      expect(await isStudentDisabled(pool, "sub-kid")).toBe(false)
      expect(await isStudentDisabled(pool, "nobody")).toBe(false)
      await pool.query(`UPDATE student SET disabled_at = now() WHERE id = $1`, [student.id])
      expect(await isStudentDisabled(pool, "sub-kid")).toBe(true)
      // The provisioning upsert runs at every sign-in: it must keep the pause.
      const again = await upsertStudentBySubject(pool, { ...ID, email: "new@example.test" })
      expect(again.created).toBe(false)
      expect(again.student.disabledAt).not.toBeNull()
      expect((await findStudentBySubject(pool, "sub-kid"))?.disabledAt).not.toBeNull()
    })
  }, 120_000)
})
