import { describe, expect, it } from "vitest"
import { IDS, versionDetail } from "../test/fixtures.js"
import { findNode, moveInOrder, outlineLabel } from "./draft-order.js"
import { nodeText, parseNode } from "./node-ref.js"

const two = () => {
  const d = versionDetail()

  d.sections.push({
    ...d.sections[0],
    id: "00000000-0000-4000-8000-0000000000b2",
    ordinal: 2,
    title: "Second",
    groups: [],
  })

  return d
}

describe("moveInOrder", () => {
  it("moves a section, a group inside its section and a question inside its group", () => {
    const d = two()

    expect(moveInOrder(d, "s", d.sections[1].id, -1)).toEqual({
      sections: [d.sections[1].id, IDS.section],
    })
    expect(moveInOrder(d, "q", IDS.q1, 1)).toEqual({
      questions: { [IDS.group]: [IDS.q2, IDS.q1] },
    })
    expect(
      moveInOrder(
        {
          ...d,
          sections: [
            {
              ...d.sections[0],
              groups: [
                d.sections[0].groups[0],
                { ...d.sections[0].groups[0], id: "g2" },
              ],
            },
          ],
        },
        "g",
        "g2",
        -1,
      ),
    ).toEqual({ groups: { [IDS.section]: ["g2", IDS.group] } })
  })

  it("is null at either end and for an id it does not know", () => {
    const d = two()

    expect(moveInOrder(d, "s", IDS.section, -1)).toBeNull()
    expect(moveInOrder(d, "q", IDS.q2, 1)).toBeNull()
    expect(moveInOrder(d, "q", "nope", 1)).toBeNull()
  })
})

describe("node references", () => {
  it("round-trips and refuses nonsense", () => {
    expect(parseNode("settings")).toEqual({ kind: "settings" })
    expect(parseNode(`q:${IDS.q1}`)).toEqual({ kind: "q", id: IDS.q1 })
    expect(nodeText({ kind: "g", id: "x" })).toBe("g:x")
    expect(nodeText({ kind: "settings" })).toBe("settings")
    for (const bad of [undefined, "", "q:", "x:1", "q", "q:a b"]) {
      expect(parseNode(bad)).toBeNull()
    }
  })

  it("finds a node in the detail", () => {
    const d = versionDetail()

    expect(findNode(d, { kind: "q", id: IDS.q2 })).toMatchObject({
      question: { id: IDS.q2 },
      group: { id: IDS.group },
      section: { id: IDS.section },
    })
    expect(findNode(d, { kind: "s", id: IDS.section })).toMatchObject({
      section: { id: IDS.section },
    })
    expect(findNode(d, { kind: "q", id: "gone" })).toBeNull()
    expect(findNode(d, { kind: "settings" })).toEqual({})
    expect(findNode(d, { kind: "nq", id: IDS.group })).toMatchObject({
      group: { id: IDS.group },
      section: { id: IDS.section },
    })
    expect(findNode(d, { kind: "nq", id: IDS.group })?.question).toBeUndefined()
    expect(findNode(d, { kind: "nq", id: "gone" })).toBeNull()
    expect(findNode(d, { kind: "s", id: IDS.group })).toBeNull()
    expect(findNode(d, { kind: "q", id: IDS.section })).toBeNull()
    expect(findNode(d, { kind: "g", id: IDS.q1 })).toBeNull()
    expect(findNode(d, { kind: "q", id: IDS.group })).toBeNull()
  })

  it("numbers the questions across the draft and flattens whitespace in their labels", () => {
    const d = versionDetail()

    d.sections[0].groups[0].questions[0].prompt = "  What   is\nthis?  "

    expect(outlineLabel(d).get(IDS.q1)).toBe("1. What is this?")
    expect(outlineLabel(d).get(IDS.q2)).toBe(
      "2. Which picture shows a triangle?",
    )
  })
})
