import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { IDS, questionOf, versionDetail } from "../test/fixtures.js"
import { OutlineTree } from "./OutlineTree.js"

afterEach(cleanup)

const props = () => ({
  detail: versionDetail(),
  selected: null,
  onSelect: vi.fn(),
  onMove: vi.fn(),
  onAdd: vi.fn(),
  hrefFor: (node: string) => `#${node}`,
})

describe("OutlineTree", () => {
  it("lists sections, groups and numbered questions, and marks the selected one", () => {
    render(<OutlineTree {...props()} selected={{ kind: "q", id: IDS.q2 }} />)

    expect(
      screen.getByRole("link", { name: /Geometry · 10 min/ }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("link", { name: /Questions without material/ }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("link", {
        name: /1\. What is the area of this rectangle\?/,
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("link", {
        name: /2\. Which picture shows a triangle\?/,
      }),
    ).toHaveAttribute("aria-current", "true")
    expect(
      screen.getByRole("link", { name: "Quiz title and level" }),
    ).toHaveAttribute("href", "#settings")
  })

  it("marks a locked question and names the group's material", () => {
    const d = versionDetail()

    d.sections[0].groups[0].questions[0] = questionOf({ locked: true })
    d.sections[0].groups[0].stimulus = {
      id: "st",
      type: "passage",
      title: "The Garden",
      bodyText: "x",
      mediaFilename: null,
      mediaKind: null,
      imageSvg: null,
      maxPlays: null,
      allowPause: null,
      allowSeek: null,
    }
    render(<OutlineTree {...props()} detail={d} />)

    expect(screen.getByRole("link", { name: /The Garden/ })).toBeInTheDocument()
    expect(
      screen.getByRole("link", { name: /1\./ }).querySelector("svg"),
    ).not.toBeNull()
  })

  it("move buttons are disabled at the ends and report the move; the add rows report their parent", async () => {
    const p = props()

    render(<OutlineTree {...p} />)

    expect(
      screen.getByRole("button", { name: /Move 1\. What is the area.* up/ }),
    ).toBeDisabled()
    expect(
      screen.getByRole("button", { name: /Move 2\. Which picture.* down/ }),
    ).toBeDisabled()
    await userEvent.click(
      screen.getByRole("button", { name: /Move 1\. What is the area.* down/ }),
    )
    expect(p.onMove).toHaveBeenCalledWith("q", IDS.q1, 1)

    await userEvent.click(screen.getByRole("button", { name: "Add question" }))
    expect(p.onAdd).toHaveBeenCalledWith("q", IDS.group)
    await userEvent.click(
      screen.getByRole("button", { name: "Add question group" }),
    )
    expect(p.onAdd).toHaveBeenCalledWith("g", IDS.section)
    await userEvent.click(screen.getByRole("button", { name: "Add section" }))
    expect(p.onAdd).toHaveBeenCalledWith("s", "")
    expect(
      within(
        screen.getByRole("navigation", { name: "Draft outline" }),
      ).getAllByRole("link").length,
    ).toBeGreaterThan(3)
  })

  it("marks only the selected node, and the settings link when that is selected", () => {
    const { rerender } = render(
      <OutlineTree {...props()} selected={{ kind: "q", id: IDS.q2 }} />,
    )

    expect(
      screen.getByRole("link", { name: /1\. What is the area/ }),
    ).not.toHaveAttribute("aria-current")
    expect(
      screen.getByRole("link", { name: "Quiz title and level" }),
    ).not.toHaveAttribute("aria-current")
    rerender(<OutlineTree {...props()} selected={{ kind: "settings" }} />)
    expect(
      screen.getByRole("link", { name: "Quiz title and level" }),
    ).toHaveAttribute("aria-current", "true")
  })

  it("selecting a link reports the node and keeps the browser from following the href", () => {
    const p = props()

    render(<OutlineTree {...p} />)

    expect(
      fireEvent.click(screen.getByRole("link", { name: /2\. Which picture/ })),
    ).toBe(false)
    expect(p.onSelect).toHaveBeenCalledWith({ kind: "q", id: IDS.q2 })
    expect(
      fireEvent.click(
        screen.getByRole("link", { name: "Quiz title and level" }),
      ),
    ).toBe(false)
    expect(p.onSelect).toHaveBeenLastCalledWith({ kind: "settings" })
  })

  it("moving up reports -1 and a locked question shows a different icon from an open one", async () => {
    const p = props()
    const d = versionDetail()

    d.sections[0].groups[0].questions[0] = questionOf({ locked: true })
    render(<OutlineTree {...p} detail={d} />)

    await userEvent.click(
      screen.getByRole("button", { name: /Move 2\. Which picture.* up/ }),
    )
    expect(p.onMove).toHaveBeenCalledWith("q", IDS.q2, -1)
    expect(
      screen.getByRole("link", { name: /1\./ }).querySelector("svg")?.innerHTML,
    ).not.toBe(
      screen.getByRole("link", { name: /2\./ }).querySelector("svg")?.innerHTML,
    )
  })

  it("gives each kind of material and each section type its own icon", () => {
    const d = versionDetail()
    const [base] = d.sections
    const stim = (type: string) =>
      ({
        id: type,
        type,
        title: type,
        bodyText: null,
        mediaFilename: null,
        mediaKind: null,
        imageSvg: null,
        maxPlays: null,
        allowPause: null,
        allowSeek: null,
      }) as never

    d.sections = [
      {
        ...base,
        groups: [
          {
            ...base.groups[0],
            id: "g-a",
            stimulus: stim("audio"),
            questions: [],
          },
          {
            ...base.groups[0],
            id: "g-i",
            stimulus: stim("image"),
            questions: [],
          },
          { ...base.groups[0], id: "g-n", stimulus: null, questions: [] },
        ],
      },
      { ...base, id: "s-g", title: "grammar", type: "grammar", groups: [] },
      {
        ...base,
        id: "s-w",
        title: "weird",
        type: "weird" as never,
        groups: [],
      },
    ]
    render(<OutlineTree {...props()} detail={d} />)
    const icon = (name: RegExp) =>
      screen.getByRole("link", { name }).querySelector("svg")?.innerHTML

    expect(icon(/audio/)).not.toBe(icon(/image/))
    expect(icon(/image/)).not.toBe(icon(/Questions without material/))
    expect(icon(/audio/)).not.toBe(icon(/Questions without material/))
    expect(icon(/^Geometry/)).not.toBe(icon(/weird/))
    expect(icon(/weird/)).toBe(icon(/grammar/))
  })
})
