import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const read = (relative: string): string =>
  readFileSync(new URL(relative, import.meta.url), "utf8")

const squash = (s: string): string => s.replaceAll(/\s+/gu, "")

const regexOf = (source: string): string => {
  const match = /const unsafeCommand =\s*(\/.+\/u)/u.exec(source)

  return squash(match?.[1] ?? "missing")
}

const optionsOf = (source: string): string => {
  const match = /katex\.renderToString\(tex, \{([^}]*)\}\)/u.exec(source)

  return squash(match?.[1] ?? "missing").replace(/,$/u, "")
}

const copies = {
  admin: read("./formula.ts"),
  server: read("../../../db/src/formula.ts"),
  learner: read("../../../app/src/components/MathContent.tsx"),
}

describe("formula rules stay identical to the server's", () => {
  it("pins the unsafe-command regex", () => {
    expect(regexOf(copies.server)).toContain("href")
    expect(regexOf(copies.admin)).toBe(regexOf(copies.server))
    expect(regexOf(copies.learner)).toBe(regexOf(copies.server))
  })

  it("pins the KaTeX options", () => {
    expect(optionsOf(copies.server)).toContain("trust:false")
    expect(optionsOf(copies.admin).replace("displayMode:display", "")).toBe(
      optionsOf(copies.server).replace("displayMode:display", ""),
    )
    expect(optionsOf(copies.learner).replace("displayMode:display", "")).toBe(
      optionsOf(copies.server).replace("displayMode:display", ""),
    )
  })
})
