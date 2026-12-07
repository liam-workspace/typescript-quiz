import { cleanup, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { IDS, questionOf, versionDetail } from "../test/fixtures.js"
import { OutlineTree } from "./OutlineTree.js"

afterEach(cleanup)

const props = () => ({ detail: versionDetail(), selected: null, onSelect: vi.fn(), onMove: vi.fn(), onAdd: vi.fn(), hrefFor: (node: string) => `#${node}` })

describe("OutlineTree", () => {
  it("lists sections, groups and numbered questions, and marks the selected one", () => {
    render(<OutlineTree {...props()} selected={{ kind: "q", id: IDS.q2 }} />)

    expect(screen.getByRole("link", { name: /Geometry · 10 min/ })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Questions without material/ })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /1\. What is the area of this rectangle\?/ })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /2\. Which picture shows a triangle\?/ })).toHaveAttribute("aria-current", "true")
    expect(screen.getByRole("link", { name: "Quiz title and level" })).toHaveAttribute("href", "#settings")
  })

  it("marks a locked question and names the group's material", () => {
    const d = versionDetail()

    d.sections[0].groups[0].questions[0] = questionOf({ locked: true })
    d.sections[0].groups[0].stimulus = { id: "st", type: "passage", title: "The Garden", bodyText: "x", mediaFilename: null, mediaKind: null, imageSvg: null, maxPlays: null, allowPause: null, allowSeek: null }
    render(<OutlineTree {...props()} detail={d} />)

    expect(screen.getByRole("link", { name: /The Garden/ })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /1\./ }).querySelector("svg")).not.toBeNull()
  })

  it("move buttons are disabled at the ends and report the move; the add rows report their parent", async () => {
    const p = props()

    render(<OutlineTree {...p} />)

    expect(screen.getByRole("button", { name: /Move 1\. What is the area.* up/ })).toBeDisabled()
    expect(screen.getByRole("button", { name: /Move 2\. Which picture.* down/ })).toBeDisabled()
    await userEvent.click(screen.getByRole("button", { name: /Move 1\. What is the area.* down/ }))
    expect(p.onMove).toHaveBeenCalledWith("q", IDS.q1, 1)

    await userEvent.click(screen.getByRole("button", { name: "Add question" }))
    expect(p.onAdd).toHaveBeenCalledWith("q", IDS.group)
    await userEvent.click(screen.getByRole("button", { name: "Add question group" }))
    expect(p.onAdd).toHaveBeenCalledWith("g", IDS.section)
    await userEvent.click(screen.getByRole("button", { name: "Add section" }))
    expect(p.onAdd).toHaveBeenCalledWith("s", "")
    expect(within(screen.getByRole("navigation", { name: "Draft outline" })).getAllByRole("link").length).toBeGreaterThan(3)
  })
})
