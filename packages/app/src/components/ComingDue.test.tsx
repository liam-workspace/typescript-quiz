import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import "../i18n.js"
import type { TestCard } from "../lib/api-types.js"
import { ComingDue } from "./ComingDue.js"

const card = (id: string, title: string, dueDate: string): TestCard => ({
  id,
  slug: id,
  title,
  level: "primary-step-1",
  durationSeconds: 600,
  sections: [],
  inProgressAttemptId: null,
  attemptCount: 0,
  bestAttempt: null,
  testVersionId: "v1",
  mediaBytes: 0,
  assigned: true,
  dueDate,
})

describe("ComingDue", () => {
  afterEach(cleanup)

  it("renders nothing when nothing is due", () => {
    const { container } = render(
      <ComingDue tests={[]} today="2026-12-02" locale="en" />,
    )

    expect(container).toBeEmptyDOMElement()
  })

  it("lists each quiz with a warn chip, and a bad chip when it is overdue", () => {
    render(
      <ComingDue
        tests={[
          card("a", "Practice 3", "2026-12-03"),
          card("b", "Fractions", "2026-11-28"),
        ]}
        today="2026-12-02"
        locale="en"
      />,
    )

    expect(
      screen.getByRole("heading", { name: "Coming due" }),
    ).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /Practice 3/ })).toHaveAttribute(
      "href",
      "#test-a",
    )
    expect(
      screen
        .getByText("Practice 3")
        .closest("a")
        ?.querySelector('[data-tone="warn"]'),
    ).not.toBeNull()
    expect(
      screen
        .getByText("Fractions")
        .closest("a")
        ?.querySelector('[data-tone="bad"]'),
    ).not.toBeNull()
  })
})
