import { describe, expect, it } from "vitest"
import i18n from "./i18n.js"

describe("i18n shim", () => {
  it("returns the default value and fills its placeholders", () => {
    expect(i18n.isInitialized).toBe(true)
    expect(i18n.language).toBe("en")
    expect(
      i18n.t("admin.candidates.unnamed", {
        defaultValue: "Candidate {{id}}",
        id: "<7>",
      }),
    ).toBe("Candidate <7>")
  })

  it("does not invent text for a key with no default", () => {
    expect(i18n.t("admin.nothing.here")).toBe("admin.nothing.here")
  })
})
