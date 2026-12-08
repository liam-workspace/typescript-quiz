import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import {
  readAndClearPostSignInRedirect,
  savePostSignInRedirect,
} from "../lib/storage.js"
import {
  loadCallback,
  loadCallbackOnce,
  resetCallbackExchangesForTests,
} from "./auth.callback.js"
import { NotAdminScreen } from "./not-admin.js"
import { SignInScreen } from "./sign-in.js"

describe("SignInScreen", () => {
  it("offers one button, busies it while starting, and announces a failure", async () => {
    const onSignIn = vi.fn()
    const view = render(<SignInScreen onSignIn={onSignIn} starting={false} />)

    expect(
      screen.getByRole("heading", { name: "Primary Practice Admin" }),
    ).toBeInTheDocument()
    expect(screen.getByText(/needs the quiz admin role/u)).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }))
    expect(onSignIn).toHaveBeenCalledTimes(1)

    view.rerender(<SignInScreen onSignIn={onSignIn} starting />)
    expect(screen.getByRole("button")).toBeDisabled()
    expect(screen.getByRole("button")).toHaveAttribute("aria-busy", "true")

    view.rerender(<SignInScreen onSignIn={onSignIn} starting={false} failed />)
    expect(screen.getByRole("alert")).toHaveTextContent(/could not reach/iu)
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled()
  })
})

describe("NotAdminScreen", () => {
  it("says the account is not a quiz admin and offers another account", async () => {
    const onUseOther = vi.fn()

    render(<NotAdminScreen onUseOther={onUseOther} />)

    expect(
      screen.getByRole("heading", { name: "This account is not a quiz admin" }),
    ).toBeInTheDocument()
    expect(screen.getByText(/up to 8 hours/u)).toBeInTheDocument()
    await userEvent.click(
      screen.getByRole("button", { name: "Use a different account" }),
    )
    expect(onUseOther).toHaveBeenCalledTimes(1)
  })
})

describe("loadCallback", () => {
  it("fails without a code, exchanges a code, and returns where the admin came from", async () => {
    const completeSignIn = vi.fn(() => Promise.resolve())

    await expect(loadCallback(undefined)).rejects.toThrow(
      /no authorization code/u,
    )
    await expect(
      loadCallback("abc", {
        completeSignIn,
        readAndClearPostSignInRedirect: () => "/results?testId=t1",
      }),
    ).resolves.toBe("/results?testId=t1")
    expect(completeSignIn).toHaveBeenCalledWith("abc")
    await expect(
      loadCallback("abc", {
        completeSignIn,
        readAndClearPostSignInRedirect: () => null,
      }),
    ).resolves.toBe("/")
  })

  it("never follows a remembered address that leaves this site", () => {
    savePostSignInRedirect("//evil.example/steal")

    expect(readAndClearPostSignInRedirect()).toBeNull()
  })
})

describe("loadCallbackOnce", () => {
  it("runs the code exchange once however often the loader runs", async () => {
    resetCallbackExchangesForTests()
    const completeSignIn = vi.fn(() => Promise.resolve())
    const readRedirect = vi
      .fn<() => string | null>()
      .mockReturnValueOnce("/results")
      .mockReturnValue(null)
    const deps = {
      completeSignIn,
      readAndClearPostSignInRedirect: readRedirect,
    }

    const results = await Promise.all([
      loadCallbackOnce("abc", deps),
      loadCallbackOnce("abc", deps),
    ])

    await expect(loadCallbackOnce("abc", deps)).resolves.toBe("/results")
    expect(results).toEqual(["/results", "/results"])
    expect(completeSignIn).toHaveBeenCalledTimes(1)
    await expect(loadCallbackOnce(undefined, deps)).rejects.toThrow(
      /no authorization code/u,
    )
  })
})
