import type { ApiTokenSummary } from "@pp/common"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { TokensApi } from "../lib/api-tokens.js"
import { toastStore } from "../lib/toast.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { TokensScreen } from "./_shell.tokens.js"

const TOKEN = "qzt_only-shown-once"
const row = (over: Partial<ApiTokenSummary> = {}): ApiTokenSummary => ({
  id: "t1",
  name: "Laptop",
  createdAt: "2026-11-01T10:00:00.000Z",
  expiresAt: "2099-01-30T10:00:00.000Z",
  lastUsedAt: null,
  revokedAt: null,
  ...over,
})
const fakeApi = (
  items: ApiTokenSummary[],
  over: Partial<TokensApi> = {},
): TokensApi => ({
  list: vi.fn().mockResolvedValue({ items }),
  create: vi
    .fn()
    .mockResolvedValue({ ...row({ id: "t2", name: "Claude" }), token: TOKEN }),
  revoke: vi.fn().mockResolvedValue(undefined),
  ...over,
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("TokensScreen", () => {
  it("lists tokens with their status, and offers revoke only for live ones", async () => {
    renderWithRouter(
      <TokensScreen
        api={fakeApi([
          row(),
          row({ id: "t3", name: "Old", expiresAt: "2020-01-01T00:00:00.000Z" }),
          row({
            id: "t4",
            name: "Gone",
            revokedAt: "2026-11-02T10:00:00.000Z",
          }),
        ])}
      />,
    )

    const [live, expired, revoked] = await screen.findAllByRole("listitem")

    expect(live).toHaveTextContent("Laptop")
    expect(live).toHaveTextContent("Active")
    expect(live).toHaveTextContent("Never used")
    expect(expired).toHaveTextContent("Expired")
    expect(revoked).toHaveTextContent("Revoked")
    expect(screen.getAllByRole("button", { name: /^Revoke/ })).toHaveLength(1)
  })

  it("creates a token, shows it once, copies it, and forgets it on Done", async () => {
    const api = fakeApi([])
    const writeText = vi.fn().mockResolvedValue(undefined)
    const user = userEvent.setup()

    renderWithRouter(<TokensScreen api={api} />)
    expect(await screen.findByText("No API tokens yet")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "New token" }))
    const sheet = await screen.findByRole("dialog", { name: "New API token" })
    await user.type(
      within(sheet).getByRole("textbox", { name: "Name" }),
      " Claude ",
    )
    await user.click(
      within(sheet).getByRole("button", { name: "Create token" }),
    )

    expect(api.create).toHaveBeenCalledWith({
      name: "Claude",
      expiresInDays: 90,
    })
    expect(await screen.findByText(TOKEN)).toBeInTheDocument()
    expect(screen.getByText(/will not be shown again/)).toBeInTheDocument()

    vi.stubGlobal("navigator", { clipboard: { writeText } })
    await user.click(screen.getByRole("button", { name: "Copy token" }))
    expect(writeText).toHaveBeenCalledWith(TOKEN)
    await waitFor(() => {
      expect(toastStore.getSnapshot()?.message).toBe("Token copied.")
    })

    await user.click(screen.getByRole("button", { name: "Done" }))
    expect(screen.queryByText(TOKEN)).toBeNull()
    expect(api.list).toHaveBeenCalledTimes(2)
  })

  it("asks for a name before creating, and keeps the form open when creating fails", async () => {
    const api = fakeApi([], {
      create: vi.fn().mockRejectedValue(new Error("down")),
    })

    renderWithRouter(<TokensScreen api={api} />)
    await userEvent.click(
      await screen.findByRole("button", { name: "New token" }),
    )
    await userEvent.click(screen.getByRole("button", { name: "Create token" }))
    expect(screen.getByText("Give the token a name.")).toBeInTheDocument()
    expect(api.create).not.toHaveBeenCalled()

    await userEvent.type(screen.getByRole("textbox", { name: "Name" }), "x")
    await userEvent.click(screen.getByRole("button", { name: "Create token" }))
    expect(
      await screen.findByText("Could not create the token. Try again."),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("dialog", { name: "New API token" }),
    ).toBeInTheDocument()
  })

  it("revokes only after confirming", async () => {
    const api = fakeApi([row()])

    renderWithRouter(<TokensScreen api={api} />)
    await userEvent.click(
      await screen.findByRole("button", { name: "Revoke Laptop" }),
    )
    expect(api.revoke).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole("button", { name: "Revoke token" }))

    expect(api.revoke).toHaveBeenCalledWith("t1")
    await waitFor(() => {
      expect(api.list).toHaveBeenCalledTimes(2)
    })
  })

  it("offers a retry when the list cannot be loaded", async () => {
    const list = vi
      .fn()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValue({ items: [row()] })

    renderWithRouter(<TokensScreen api={fakeApi([], { list })} />)
    await userEvent.click(
      await screen.findByRole("button", { name: "Try again" }),
    )
    expect(await screen.findByRole("listitem")).toHaveTextContent("Laptop")
  })
})
