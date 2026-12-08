import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { PublishPanel } from "./PublishPanel.js"
import { VersionsList } from "./VersionsList.js"
import { ViolationList } from "./ViolationList.js"

afterEach(cleanup)

const test = {
  title: "Shapes",
  draftVersion: 3,
  draftRevision: 7,
  questionCount: 4,
  durationSeconds: 600,
}
const violations = [
  {
    rule: "figure_mismatch",
    detail:
      "Question 1: The marked answer does not match the figure. It should be 40 cm².",
    questionId: "q1",
  },
  { rule: "no_sections", detail: "The quiz has no sections" },
]

describe("ViolationList", () => {
  it("links a violation to the thing it names, and leaves the rest as text", () => {
    render(
      <ViolationList
        violations={violations}
        hrefFor={(v) => (v.questionId ? `?node=q:${v.questionId}` : null)}
      />,
    )

    expect(
      screen.getByRole("link", { name: /It should be 40 cm²/ }),
    ).toHaveAttribute("href", "?node=q:q1")
    expect(screen.getByText("The quiz has no sections").closest("a")).toBeNull()
  })
})

describe("PublishPanel", () => {
  it("blocked: lists the problems and cannot publish", () => {
    render(
      <PublishPanel
        test={test}
        violations={violations}
        state="blocked"
        onPublish={vi.fn()}
        onCancel={vi.fn()}
        hrefFor={() => null}
      />,
    )

    expect(
      screen.getByText("Fix 2 problems before publishing."),
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled()
  })

  it("blocked by one problem says so in the singular", () => {
    render(
      <PublishPanel
        test={test}
        violations={violations.slice(1)}
        state="blocked"
        onPublish={vi.fn()}
        onCancel={vi.fn()}
        hrefFor={() => null}
      />,
    )

    expect(
      screen.getByText("Fix 1 problem before publishing."),
    ).toBeInTheDocument()
  })

  it("ready: says which revision was checked and publishes that version", async () => {
    const onPublish = vi.fn()

    render(
      <PublishPanel
        test={test}
        violations={[]}
        state="ready"
        onPublish={onPublish}
        onCancel={vi.fn()}
        hrefFor={() => null}
      />,
    )

    expect(
      screen.getByText("No problems found in revision 7."),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "A published version cannot be changed. Attempts already started keep the old version.",
      ),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Publish v3" }))
    expect(onPublish).toHaveBeenCalled()
  })

  it("ready: Cancel closes without publishing", async () => {
    const onPublish = vi.fn()
    const onCancel = vi.fn()

    render(
      <PublishPanel
        test={test}
        violations={[]}
        state="ready"
        onPublish={onPublish}
        onCancel={onCancel}
        hrefFor={() => null}
      />,
    )

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }))
    expect(onCancel).toHaveBeenCalled()
    expect(onPublish).not.toHaveBeenCalled()
  })

  it("conflict: says the draft changed and offers to reload", async () => {
    const onReload = vi.fn()

    render(
      <PublishPanel
        test={test}
        violations={[]}
        state="conflict"
        onPublish={vi.fn()}
        onCancel={vi.fn()}
        onReload={onReload}
        hrefFor={() => null}
      />,
    )

    expect(screen.getByRole("alert")).toHaveTextContent("This draft changed")
    expect(screen.queryByRole("button", { name: /^Publish v/ })).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Reload draft" }))
    expect(onReload).toHaveBeenCalled()
  })

  it("checking: nothing can be published yet", () => {
    render(
      <PublishPanel
        test={test}
        violations={[]}
        state="checking"
        onPublish={vi.fn()}
        onCancel={vi.fn()}
        hrefFor={() => null}
      />,
    )

    expect(screen.getByText("Checking the draft…")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /^Publish/ })).toBeNull()
  })
})

describe("VersionsList", () => {
  it("newest first, with the draft, the live version and replaced ones", () => {
    render(
      <VersionsList
        versions={[
          {
            versionId: "v3",
            version: 3,
            publishedAt: null,
            revision: 7,
            attemptCount: 0,
          },
          {
            versionId: "v2",
            version: 2,
            publishedAt: "2026-11-12T00:00:00Z",
            revision: 1,
            attemptCount: 5,
          },
          {
            versionId: "v1",
            version: 1,
            publishedAt: "2026-10-01T00:00:00Z",
            revision: 1,
            attemptCount: 2,
          },
        ]}
        currentVersionId="v2"
      />,
    )

    expect(screen.getByText("Draft · revision 7")).toBeInTheDocument()
    expect(
      screen.getByText("5 attempts · cannot be changed"),
    ).toBeInTheDocument()
    expect(screen.getByText("Live")).toBeInTheDocument()
    expect(screen.getByText("Replaced")).toBeInTheDocument()
  })
})
