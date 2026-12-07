import { cleanup, render, screen, waitFor } from "@testing-library/react"
import {
  RouterProvider,
  createMemoryHistory,
  createRoute,
  createRouter,
} from "@tanstack/react-router"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import "../i18n.js"
import { accessHold } from "../lib/access-hold.js"
import { tokenStore } from "../lib/tokenStore.js"
import { Route as rootRoute } from "./__root.js"

vi.mock("../lib/held-work.js", () => ({
  hasHeldWork: vi.fn().mockResolvedValue(true),
  retryAccess: vi.fn(),
  resumeHeldWork: vi.fn(),
}))

function build(entry: string) {
  const app = createRoute({
    getParentRoute: () => rootRoute,
    path: "/library",
    component: () => <div>library content</div>,
  })
  const signIn = createRoute({
    getParentRoute: () => rootRoute,
    path: "/sign-in",
    component: () => <div>sign-in screen</div>,
  })

  return createRouter({
    routeTree: rootRoute.addChildren([app, signIn]),
    history: createMemoryHistory({ initialEntries: [entry] }),
  })
}

describe("the root route while access is on hold", () => {
  beforeEach(() => tokenStore.set("access_token", "token"))
  afterEach(() => {
    cleanup()
    accessHold.release()
    tokenStore.clear()
  })

  it("shows the library when nothing is held", async () => {
    render(<RouterProvider router={build("/library")} />)

    expect(await screen.findByText("library content")).toBeInTheDocument()
  })

  it("replaces every screen with the paused screen, with the held-answers note, and lets the app back when released", async () => {
    accessHold.hold("student_disabled")
    render(<RouterProvider router={build("/library")} />)

    expect(
      await screen.findByRole("heading", { name: "Your practice is paused" }),
    ).toBeInTheDocument()
    expect(screen.queryByText("library content")).toBeNull()
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Your practice is paused" }),
    )
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "saved on this device",
      ),
    )
    accessHold.release()
    expect(await screen.findByText("library content")).toBeInTheDocument()
  })

  it("never covers the sign-in screen: that is the way out", async () => {
    accessHold.hold("role_not_granted")
    render(<RouterProvider router={build("/sign-in")} />)

    expect(await screen.findByText("sign-in screen")).toBeInTheDocument()
  })
})
