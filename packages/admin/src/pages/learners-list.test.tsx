import { cleanup, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { AdminLearnerPage, LearnersApi } from "../lib/learners-api.js"
import type { AdminLearnerSummary } from "../lib/api-types.js"
import { toastStore } from "../lib/toast.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { LearnersScreen } from "./_shell.learners.index.js"

const learner = (
  over: Partial<AdminLearnerSummary> = {},
): AdminLearnerSummary => ({
  id: "l1",
  displayName: "Mia Tran",
  email: "mia@example.com",
  level: "primary-step-1",
  disabled: false,
  attemptCount: 3,
  lastAttemptAt: "2026-11-25T10:00:00.000Z",
  ...over,
})
const page = (
  items: AdminLearnerSummary[],
  nextCursor: string | null = null,
): AdminLearnerPage => ({ items, nextCursor })
const api = (list: LearnersApi["list"]): LearnersApi =>
  ({ list }) as unknown as LearnersApi

afterEach(cleanup)

describe("LearnersScreen", () => {
  it("lists learners with status, level, attempts and last attempt", async () => {
    renderWithRouter(
      <LearnersScreen
        api={api(
          vi.fn().mockResolvedValue(
            page([
              learner(),
              learner({
                id: "l3",
                displayName: "Ana Tran",
                email: "ana@example.com",
                disabled: true,
                level: null,
                attemptCount: 0,
                lastAttemptAt: null,
              }),
            ]),
          ),
        )}
      />,
    )

    expect(
      await screen.findByRole("heading", { name: "Learners" }),
    ).toBeInTheDocument()
    expect(
      screen.getByText("A learner appears after their first sign-in."),
    ).toBeInTheDocument()

    const mia = await screen.findByRole("link", { name: /Mia Tran/ })

    expect(mia).toHaveAttribute("href", "/learners/l1")
    expect(mia).toHaveTextContent("Active")
    expect(mia).toHaveTextContent("Step 1")
    expect(mia).toHaveTextContent("25 Nov 2026")
    expect(screen.getByRole("link", { name: /Ana Tran/ })).toHaveTextContent(
      "Paused",
    )
    expect(screen.getByRole("link", { name: /Ana Tran/ })).toHaveTextContent(
      "None yet",
    )
  })

  it("searches by name or email, and a slow old answer never overwrites a newer one", async () => {
    let release: (value: AdminLearnerPage) => void = () => undefined
    const leo = learner({ id: "l2", displayName: "Leo Tran" })
    const list = vi.fn((query: { search: string }) =>
      query.search === "m"
        ? new Promise<AdminLearnerPage>((resolve) => {
            release = resolve
          })
        : Promise.resolve(
            page(query.search === "" ? [learner(), leo] : [leo]),
          ),
    )

    renderWithRouter(<LearnersScreen api={api(list as LearnersApi["list"])} />)
    await screen.findByRole("link", { name: /Mia Tran/ })

    const box = screen.getByRole("searchbox", { name: "Search name or email" })

    await userEvent.type(box, "m")
    await userEvent.type(box, "e")
    await screen.findByText(/Leo Tran/)
    release(page([learner()]))
    await waitFor(() => {
      expect(list).toHaveBeenCalledWith({ search: "me", cursor: null })
    })
    // The slow "m" answer arrived after "me" and was dropped.
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 20)
    })
    expect(screen.queryByRole("link", { name: /Mia Tran/ })).toBeNull()
  })

  it("shows the empty state, a retry on failure, and Load more", async () => {
    const empty = renderWithRouter(
      <LearnersScreen api={api(vi.fn().mockResolvedValue(page([])))} />,
    )

    expect(await screen.findByText("No learners found")).toBeInTheDocument()
    expect(
      screen.getByText("Learners appear here after their first sign-in."),
    ).toBeInTheDocument()
    empty.unmount()

    const list = vi
      .fn()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(page([learner()], "next"))
      .mockResolvedValueOnce(page([learner({ id: "l9", displayName: "Zed" })]))

    renderWithRouter(<LearnersScreen api={api(list)} />)
    await userEvent.click(
      await screen.findByRole("button", { name: "Try again" }),
    )
    await screen.findByRole("link", { name: /Mia Tran/ })
    await userEvent.click(
      screen.getByRole("button", { name: "Load more learners" }),
    )
    expect(await screen.findByRole("link", { name: /Zed/ })).toBeInTheDocument()
    expect(list).toHaveBeenLastCalledWith({ search: "", cursor: "next" })
    expect(
      screen.queryByRole("button", { name: "Load more learners" }),
    ).toBeNull()
  })

  it("tells an empty search apart from an empty list", async () => {
    const list = vi.fn((query: { search: string }) =>
      Promise.resolve(page(query.search === "" ? [learner()] : [])),
    )

    renderWithRouter(<LearnersScreen api={api(list as LearnersApi["list"])} />)
    await screen.findByRole("link", { name: /Mia Tran/ })
    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search name or email" }),
      "zzz",
    )
    expect(
      await screen.findByText("Try another name or email."),
    ).toBeInTheDocument()
  })

  it("explains how to invite someone and links to the sign-in console", async () => {
    renderWithRouter(
      <LearnersScreen
        api={api(vi.fn().mockResolvedValue(page([learner()])))}
      />,
    )
    await userEvent.click(await screen.findByRole("button", { name: "Invite" }))

    expect(
      await screen.findByRole("dialog", { name: "Invite a learner" }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Give them the/)).toHaveTextContent("student")
    expect(
      screen.getByRole("link", { name: /sign-in console/i }),
    ).toHaveAttribute("href", expect.stringContaining("/admin/users/new"))
  })

  it("shows the last attempt on the admin's local day, not the UTC day", async () => {
    const zone = process.env.TZ

    process.env.TZ = "Asia/Ho_Chi_Minh"

    try {
      renderWithRouter(
        <LearnersScreen
          api={api(
            vi
              .fn()
              .mockResolvedValue(
                page([learner({ lastAttemptAt: "2026-11-25T20:30:00.000Z" })]),
              ),
          )}
        />,
      )
      // 20:30 UTC on the 25th is 03:30 on the 26th in UTC+7.
      expect(
        await screen.findByRole("link", { name: /Mia Tran/ }),
      ).toHaveTextContent("26 Nov 2026")
    } finally {
      if (zone === undefined) {
        delete process.env.TZ
      } else {
        process.env.TZ = zone
      }
    }
  })

  it("copies the console address, and says so when copying fails", async () => {
    const writeText = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("denied"))

    vi.stubGlobal("navigator", { clipboard: { writeText } })

    try {
      renderWithRouter(
        <LearnersScreen
          api={api(vi.fn().mockResolvedValue(page([learner()])))}
        />,
      )
      await userEvent.click(
        await screen.findByRole("button", { name: "Invite" }),
      )
      await userEvent.click(
        await screen.findByRole("button", { name: "Copy address" }),
      )
      await waitFor(() => {
        expect(toastStore.getSnapshot()?.message).toBe("Address copied.")
      })
      expect(writeText).toHaveBeenCalledWith(
        expect.stringContaining("/admin/users/new"),
      )
      await userEvent.click(screen.getByRole("button", { name: "Copy address" }))
      await waitFor(() => {
        expect(toastStore.getSnapshot()?.message).toBe(
          "Could not copy. Select the address instead.",
        )
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
