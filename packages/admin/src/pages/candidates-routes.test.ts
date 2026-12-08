import { describe, expect, it } from "vitest"
import tree from "../route.gen.ts?raw"

describe("math routes", () => {
  it.each([
    "/_shell/candidates/",
    "/_shell/candidates/new",
    "/_shell/candidates/review",
    "/_shell/candidates/import",
    "/_shell/candidates/$candidateId",
  ])("%s is in the generated route tree", (id) => {
    expect(tree).toContain(id)
  })

  it("keeps the retired learner-app admin routes out of the admin tree", () => {
    expect(tree).not.toContain("/admin/candidates")
  })
})
