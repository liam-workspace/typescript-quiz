import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { RouteErrorView } from "../components/RouteErrorView.js"
import { ApiError } from "../lib/api-client.js"
import { isForbidden } from "../lib/load.js"
import { RoutePending } from "./-route-states.js"

const view = (over: Partial<Parameters<typeof RouteErrorView>[0]> = {}) => (
  <RouteErrorView
    forbidden={false}
    offline={false}
    onRetry={vi.fn()}
    onRecheck={vi.fn()}
    {...over}
  />
)

describe("route states", () => {
  it("shows a loading state while a page loads", () => {
    render(<RoutePending />)

    expect(
      screen.getByRole("status", { name: "Loading the page" }),
    ).toBeInTheDocument()
  })

  it("offers a retry for an ordinary failure", async () => {
    const onRetry = vi.fn()

    render(view({ onRetry }))
    await userEvent.click(screen.getByRole("button", { name: "Try again" }))

    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it("says the admin is offline instead of blaming the server", () => {
    render(view({ offline: true }))

    expect(
      screen.getByText("You're offline. Reconnect, then try again."),
    ).toBeInTheDocument()
  })

  it("explains a role removed mid-session and offers to check again, not to retry", async () => {
    const onRecheck = vi.fn()

    render(view({ forbidden: true, onRecheck }))
    expect(
      screen.getByText("This account is no longer a quiz admin"),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "Try again" }),
    ).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Check again" }))
    expect(onRecheck).toHaveBeenCalledTimes(1)
  })

  it("treats only a 403 problem as forbidden", () => {
    expect(
      isForbidden(new ApiError({ type: "x", title: "x", status: 403 }, 403)),
    ).toBe(true)
    expect(
      isForbidden(new ApiError({ type: "x", title: "x", status: 500 }, 500)),
    ).toBe(false)
    expect(isForbidden(new Error("403"))).toBe(false)
  })
})
