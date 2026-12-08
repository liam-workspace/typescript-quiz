import { act, cleanup, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it } from "vitest"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { useUnsavedPrompt } from "./use-unsaved-prompt.js"

afterEach(cleanup)

function Probe({ dirty }: { readonly dirty: boolean }) {
  const prompt = useUnsavedPrompt(dirty)

  return (
    <div>
      <p data-testid="state">{prompt.blocked ? "blocked" : "free"}</p>
      <button onClick={prompt.stay}>stay</button>
      <button onClick={prompt.leave}>leave</button>
    </div>
  )
}

describe("useUnsavedPrompt", () => {
  it("lets navigation through while nothing is unsaved", async () => {
    const { router } = renderWithRouter(<Probe dirty={false} />, "/quizzes")

    await act(() => router.navigate({ to: "/learners" }))
    await act(() => router.load())

    expect(router.state.location.pathname).toBe("/learners")
  })

  it("holds in-app navigation while dirty, and stay keeps the page", async () => {
    const { router } = renderWithRouter(<Probe dirty />, "/quizzes")

    await act(() => router.navigate({ to: "/learners" }))
    expect(screen.getByTestId("state")).toHaveTextContent("blocked")
    expect(router.state.location.pathname).toBe("/quizzes")

    await userEvent.click(screen.getByText("stay"))
    await act(() => router.load())
    expect(screen.getByTestId("state")).toHaveTextContent("free")
    expect(router.state.location.pathname).toBe("/quizzes")
  })

  it("leave lets the held navigation go ahead", async () => {
    const { router } = renderWithRouter(<Probe dirty />, "/quizzes")

    await act(() => router.navigate({ to: "/learners" }))
    await userEvent.click(screen.getByText("leave"))
    await act(() => router.load())

    expect(router.state.location.pathname).toBe("/learners")
  })
})
