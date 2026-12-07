import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import "../i18n.js"
import { AccessHoldScreen } from "./AccessHoldScreen.js"

const base = {
  busy: false,
  failed: false,
  heldNote: false,
  onRetry: vi.fn(),
  onSignOut: vi.fn(),
}

describe("AccessHoldScreen", () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it("says the practice is paused, with the prototype wording, and offers Try again and Sign out", async () => {
    render(<AccessHoldScreen {...base} reason="student_disabled" heldNote />)

    expect(
      screen.getByRole("heading", { name: "Your practice is paused" }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "A parent has paused this account. Ask them to turn it back on.",
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your answers are saved on this device.",
    )
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }))
    expect(base.onRetry).toHaveBeenCalledOnce()
    expect(base.onSignOut).toHaveBeenCalledOnce()
  })

  it("keeps the existing no-access wording for role_not_granted", () => {
    render(<AccessHoldScreen {...base} reason="role_not_granted" />)

    expect(
      screen.getByRole("heading", {
        name: "This account does not have access to Quiz yet.",
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Use a different account" }),
    ).toBeInTheDocument()
    expect(screen.queryByRole("status")).toBeNull()
  })

  it("shows an alert after a failed retry and disables Try again while it runs", () => {
    render(<AccessHoldScreen {...base} reason="student_disabled" failed busy />)

    expect(screen.getByRole("alert", { name: "" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Try again" })).toBeDisabled()
  })
})
