import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// Vitest returns an empty string for `?raw` CSS imports, so read the files.
const read = (name: string) =>
  readFileSync(new URL(name, import.meta.url), "utf8")
const indexCss = read("./index.css")
const prototypeCss = read("./prototype.css")

describe("admin styles", () => {
  it("keeps the shell geometry of the approved prototype", () => {
    for (const rule of [
      ".ashell {",
      ".atabs {",
      ".side {",
      "(min-width: 768px)",
      "(min-width: 1200px)",
      "(min-width: 1380px)",
      "--deep: #0a3d44",
    ]) {
      expect(prototypeCss).toContain(rule)
    }
    expect(prototypeCss).not.toContain("#proto")
  })

  it("loads the fonts, then the ported sheets, then the admin additions", () => {
    const order = [
      "nunito",
      "ibm-plex-mono/500",
      "./prototype.css",
      "./legacy.css",
    ].map((part) => indexCss.indexOf(part))

    expect(order).not.toContain(-1)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })
})
