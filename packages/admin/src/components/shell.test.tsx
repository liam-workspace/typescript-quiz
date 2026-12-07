import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"
import { NAV_ITEMS, topBarFor } from "../lib/nav.js"
import { usePageTitleFocus } from "../lib/use-page-title-focus.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { AdminShell, type AdminShellProps } from "./AdminShell.js"
import { OfflineBanner } from "./OfflineBanner.js"
import { Sheet } from "./Sheet.js"
import { ToastHost } from "./ToastHost.js"

const shell = (over: Partial<AdminShellProps> = {}): AdminShellProps => ({
  items: NAV_ITEMS,
  userName: "Sam Tran",
  title: "Overview",
  onBack: null,
  onOpenAccount: vi.fn(),
  onOpenMore: vi.fn(),
  moreActive: false,
  children: <p>Body</p>,
  ...over,
})

describe("topBarFor", () => {
  it.each([
    ["/", "Overview", null],
    ["/quizzes/abc", "Quizzes", "/quizzes"],
    ["/results/attempts/a1", "Results", "/results"],
    ["/results/summary", "Results", null],
    ["/quizzes", "Quizzes", null],
    ["/candidates", "Math", null],
    ["/questions", "Questions", null],
    ["/media", "Media", null],
    ["/unknown", "Admin", null],
  ])("%s has title %s and back %s", (path, title, back) => {
    expect(topBarFor(path)).toEqual({ title, back })
  })
})

describe("AdminShell", () => {
  it("renders the side rail and the phone tabs, marking the current page", () => {
    renderWithRouter(<AdminShell {...shell()} />, "/")

    expect(screen.getAllByRole("navigation", { name: "Admin" })).toHaveLength(2)
    for (const link of screen.getAllByRole("link", { name: "Overview" })) {
      expect(link).toHaveAttribute("aria-current", "page")
    }
    expect(screen.getByText("Body")).toBeInTheDocument()
  })

  it("offers Back only for a child page, and opens the account and More sheets", async () => {
    const onBack = vi.fn()
    const onOpenAccount = vi.fn()
    const onOpenMore = vi.fn()
    const view = renderWithRouter(<AdminShell {...shell()} />)

    expect(
      screen.queryByRole("button", { name: "Back" }),
    ).not.toBeInTheDocument()
    view.unmount()
    renderWithRouter(
      <AdminShell {...shell({ onBack, onOpenAccount, onOpenMore })} />,
    )
    await userEvent.click(screen.getByRole("button", { name: "Back" }))
    await userEvent.click(screen.getByRole("button", { name: "More" }))
    await userEvent.click(
      screen.getAllByRole("button", { name: /Account|Sam/u })[0],
    )

    expect(
      [onBack, onOpenMore, onOpenAccount].map((f) => f.mock.calls.length),
    ).toEqual([1, 1, 1])
  })
})

function SheetHarness() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true)
        }}
      >
        Account
      </button>
      <Sheet open={open} onOpenChange={setOpen} title="Account">
        <p>Sam Tran</p>
      </Sheet>
    </>
  )
}

describe("Sheet", () => {
  it("is a named modal dialog and returns focus to its opener on Escape", async () => {
    const user = userEvent.setup()

    render(<SheetHarness />)
    const opener = screen.getByRole("button", { name: "Account" })

    await user.click(opener)
    expect(
      await screen.findByRole("dialog", { name: "Account" }),
    ).toBeInTheDocument()
    await user.keyboard("{Escape}")

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    await waitFor(() => {
      expect(opener).toHaveFocus()
    })
  })
})

describe("live regions and focus", () => {
  it("keeps the offline and toast regions mounted and fills them when needed", () => {
    const offline = render(<OfflineBanner online />)

    expect(screen.getByRole("status")).toBeEmptyDOMElement()
    offline.rerender(<OfflineBanner online={false} />)
    expect(screen.getByRole("status")).toHaveTextContent(
      "You're offline. Changes cannot be saved until you reconnect.",
    )
    offline.unmount()

    const toast = render(<ToastHost toast={null} />)

    expect(screen.getByRole("status")).toBeEmptyDOMElement()
    toast.rerender(
      <ToastHost toast={{ id: 1, message: "Saved.", icon: "check" }} />,
    )
    expect(screen.getByRole("status")).toHaveTextContent("Saved.")
  })

  it("leaves focus alone on first load, then moves it to the new page title", () => {
    function Page({ path }: { readonly path: string }) {
      usePageTitleFocus(path)

      return (
        <h1 tabIndex={-1} data-title>
          {path}
        </h1>
      )
    }
    const view = render(<Page path="/a" />)

    expect(document.body).toHaveFocus()
    view.rerender(<Page path="/b" />)
    expect(document.querySelector("[data-title]")).toHaveFocus()
  })
})
