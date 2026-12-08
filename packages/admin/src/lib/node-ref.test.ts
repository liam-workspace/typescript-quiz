import { describe, expect, it } from "vitest"
import { nodeText, parseNode } from "./node-ref.js"

describe("node references", () => {
  it("knows an unsaved question by the group it will join", () => {
    expect(parseNode("nq:00000000-0000-4000-8000-0000000000c1")).toEqual({
      kind: "nq",
      id: "00000000-0000-4000-8000-0000000000c1",
    })
    expect(nodeText({ kind: "nq", id: "g1" })).toBe("nq:g1")
    expect(parseNode("nq:")).toBeNull()
  })

  it("still knows settings, sections, groups and questions", () => {
    expect(parseNode("settings")).toEqual({ kind: "settings" })
    expect(parseNode("q:abc")).toEqual({ kind: "q", id: "abc" })
    expect(parseNode("x:abc")).toBeNull()
  })
})
