import { describe, expect, it } from "vitest"
import {
  blocksText,
  formatInlineMath,
  inlineToPayload,
  parseInlineMath,
} from "../src/index.js"

describe("parseInlineMath", () => {
  it("splits text and formulas", () => {
    expect(parseInlineMath("What is $\\frac{1}{4}$ of 8?")).toEqual({
      ok: true,
      blocks: [
        { kind: "text", value: "What is " },
        { kind: "math", tex: "\\frac{1}{4}", display: false },
        { kind: "text", value: " of 8?" },
      ],
    })
  })

  it("keeps plain text as one block and nothing as none", () => {
    expect(parseInlineMath("Plain")).toEqual({ ok: true, blocks: [{ kind: "text", value: "Plain" }] })
    expect(parseInlineMath("")).toEqual({ ok: true, blocks: [] })
  })

  it.each([
    ["Costs 5$", "A formula is missing its closing $ sign."],
    ["Empty $$ formula", "A formula between $ signs is empty."],
    ["Blank $  $ formula", "A formula between $ signs is empty."],
  ])("refuses %j", (source, message) => {
    expect(parseInlineMath(source)).toEqual({ ok: false, message })
  })
})

describe("payload and display helpers", () => {
  it("sends blocks only when a formula is present", () => {
    expect(inlineToPayload("  Plain  ")).toEqual({ ok: true, text: "Plain", blocks: null })
    expect(inlineToPayload("Add $1+1$")).toEqual({
      ok: true,
      text: "Add 1+1",
      blocks: [
        { kind: "text", value: "Add " },
        { kind: "math", tex: "1+1", display: false },
      ],
    })
    expect(inlineToPayload("Bad $x").ok).toBe(false)
  })

  it("round-trips through the editor text", () => {
    const blocks = [
      { kind: "text" as const, value: "Add " },
      { kind: "math" as const, tex: "1+1", display: false },
    ]

    expect(formatInlineMath(blocks, "Add 1+1")).toBe("Add $1+1$")
    expect(formatInlineMath(null, "Just text")).toBe("Just text")
    expect(blocksText(blocks)).toBe("Add 1+1")
  })
})
