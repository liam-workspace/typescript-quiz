import { describe, expect, it } from "vitest"
import { NAV_ITEMS, topBarFor } from "./nav.js"

describe("Math navigation", () => {
  it("has one Math entry that opens the requests list", () => {
    const math = NAV_ITEMS.filter((item) => item.label === "Math")

    expect(math).toHaveLength(1)
    expect(math[0]?.to).toBe("/candidates")
  })

  it.each([
    "/candidates",
    "/candidates/new",
    "/candidates/review",
    "/candidates/import",
    "/candidates/3f2504e0-4f89-41d3-9a0c-0305e82c3301",
  ])("titles %s as Math", (path) => {
    expect(topBarFor(path).title).toBe("Math")
  })

  it("offers Back to the requests list from every math sub-screen, and none from the list", () => {
    expect(topBarFor("/candidates").back).toBeNull()
    expect(topBarFor("/candidates/review").back).toBe("/candidates")
    expect(
      topBarFor("/candidates/3f2504e0-4f89-41d3-9a0c-0305e82c3301").back,
    ).toBe("/candidates")
  })
})
