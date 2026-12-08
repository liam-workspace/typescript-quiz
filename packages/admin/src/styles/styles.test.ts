import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// Vitest returns an empty string for `?raw` CSS imports, so read the files.
const read = (name: string) =>
  readFileSync(new URL(name, import.meta.url), "utf8")
const indexCss = read("./index.css")
const prototypeCss = read("./prototype.css")
const legacyCss = read("./legacy.css")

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

  it("layers Tailwind's theme and utilities around the prototype, without its reset", () => {
    expect(
      indexCss.startsWith("@layer theme, base, components, utilities;"),
    ).toBe(true)
    expect(indexCss).toContain('@import "tailwindcss/theme.css" layer(theme);')
    expect(indexCss).toContain(
      '@import "tailwindcss/utilities.css" layer(utilities);',
    )
    expect(indexCss).toContain('@import "./prototype.css" layer(components);')
    expect(indexCss).toContain('@import "./legacy.css" layer(components);')
    // Tailwind's reset would restyle every prototype element.
    expect(indexCss).not.toMatch(/@import\s+["']tailwindcss["']/u)
    expect(indexCss).not.toContain("preflight")
  })

  it("keeps the two display guards outside every layer", () => {
    const afterImports = indexCss.slice(indexCss.lastIndexOf("@import"))

    expect(afterImports).toMatch(/\n\.btn\.block \{\s*display: flex;/u)
    expect(afterImports).toMatch(/\n\.item\.table \{\s*display: grid;/u)
  })

  it("carries the learner-app classes the moved screens use", () => {
    for (const rule of [
      ".device-card {",
      ".device-button {",
      ".screen-title {",
      ".choice {",
      ".choice-stack {",
    ]) {
      expect(legacyCss).toContain(rule)
    }
  })
})
