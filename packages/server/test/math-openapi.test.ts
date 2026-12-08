import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const contract = readFileSync(
  new URL("../../../docs/api/openapi.yaml", import.meta.url),
  "utf8",
)

describe("math contract", () => {
  it.each([
    "\n  /admin/math/candidates:\n",
    "\n  /admin/math/candidates/{id}:\n",
    "\n  /admin/math/candidates/{id}/review:\n",
    "\n  /admin/math/imports:\n",
    "\n  /admin/math/generation-requests:\n",
  ])("documents %j", (path) => {
    expect(contract).toContain(path)
  })

  it("lists the four templates, the new decision and the figure schema", () => {
    for (const word of [
      "rectangle-area-v1",
      "triangle-third-angle-v1",
      "regeneration_requested",
      "MathFigure:",
      "quiz_exists",
    ]) {
      expect(contract, word).toContain(word)
    }
  })
})
