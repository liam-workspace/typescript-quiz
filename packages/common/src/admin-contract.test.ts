import { describe, expect, it } from "vitest"
import { adminAssignmentSchema, adminLearnerPatchSchema, adminVisibilitySchema } from "./admin-contract.js"

describe("learner patch", () => {
  it("accepts a name, a level, null to clear the level, and disabled", () => {
    expect(adminLearnerPatchSchema.parse({ displayName: "  Mia  " })).toEqual({ displayName: "Mia" })
    expect(adminLearnerPatchSchema.parse({ level: null })).toEqual({ level: null })
    expect(adminLearnerPatchSchema.parse({ level: "primary-step-2", disabled: true })).toEqual({ level: "primary-step-2", disabled: true })
  })

  it.each([[{}], [{ displayName: "   " }], [{ displayName: "a\0b" }], [{ displayName: "x".repeat(201) }], [{ displayName: "bad\ud800" }], [{ level: "step-3" }], [{ disabled: "yes" }], [{ email: "x@example.test" }]])("refuses %j", (body) => {
    expect(adminLearnerPatchSchema.safeParse(body).success).toBe(false)
  })
})

describe("visibility and assignment bodies", () => {
  it("takes only everyone or assigned; a missing due date is none; an unknown key is refused", () => {
    expect(adminVisibilitySchema.parse({ visibility: "assigned" })).toEqual({ visibility: "assigned" })
    expect(adminVisibilitySchema.safeParse({ visibility: "all" }).success).toBe(false)
    expect(adminAssignmentSchema.parse({})).toEqual({ dueDate: null })
    expect(adminAssignmentSchema.parse({ dueDate: "2026-12-03" })).toEqual({ dueDate: "2026-12-03" })
    expect(adminAssignmentSchema.safeParse({ dueDate: null, learnerId: "x" }).success).toBe(false)
  })

  it.each(["2026-02-30", "2026-12-03T10:00:00Z", "03/12/2026", "0001-01-01", "9999-12-31", "", 20261203])("refuses the due date %j", (dueDate) => {
    expect(adminAssignmentSchema.safeParse({ dueDate }).success).toBe(false)
  })
})
