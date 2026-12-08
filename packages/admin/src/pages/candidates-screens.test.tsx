import { act, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import "../i18n.js"
import { ApiError } from "../lib/api-client.js"
import type {
  MathGenerationRequest,
  MathRequestInput,
} from "../lib/math-types.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { NewRequestScreen } from "./_shell.candidates.new.js"
import { RequestsScreen } from "./_shell.candidates.index.js"

const request = (
  over: Partial<MathGenerationRequest> = {},
): MathGenerationRequest => ({
  id: "r1",
  templateId: null,
  parameters: {
    templateCode: "rectangle-area-v1",
    count: 2,
    curriculumBrief: { level: "primary-step-1" },
  },
  provider: "local",
  model: "template-v1",
  promptTemplateVersion: "1",
  seed: "s",
  createdAt: "2026-12-02T08:00:00Z",
  status: "completed",
  candidateCount: 2,
  validCount: 2,
  inReviewCount: 2,
  ...over,
})

afterEach(() => {
  vi.useRealTimers()
})

describe("NewRequestScreen", () => {
  it("refuses a bad count before sending, then sends the request", async () => {
    const send = vi.fn((_input: MathRequestInput) => Promise.resolve())

    renderWithRouter(<NewRequestScreen send={send} />, "/candidates/new")
    await userEvent.clear(screen.getByLabelText("How many (1 to 20)"))
    await userEvent.type(screen.getByLabelText("How many (1 to 20)"), "21")
    await userEvent.click(screen.getByRole("button", { name: "Generate" }))

    expect(
      screen.getByText("Choose a number from 1 to 20."),
    ).toBeInTheDocument()
    expect(send).not.toHaveBeenCalled()

    await userEvent.clear(screen.getByLabelText("How many (1 to 20)"))
    await userEvent.type(screen.getByLabelText("How many (1 to 20)"), "3")
    await userEvent.selectOptions(
      screen.getByLabelText("Pattern"),
      "triangle-third-angle-v1",
    )
    await userEvent.click(screen.getByRole("button", { name: "Generate" }))

    expect(send).toHaveBeenCalledWith({
      templateCode: "triangle-third-angle-v1",
      count: 3,
      level: "primary-step-1",
      objectiveTags: ["angles"],
      solutionPolicy: "after_test",
    })
  })

  it("shows the server's problem and lets the admin try again", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError(
          {
            type: "invalid_math_request",
            title: "The math request failed validation.",
            status: 400,
          },
          400,
        ),
      )
      .mockResolvedValue(undefined)

    renderWithRouter(<NewRequestScreen send={send} />, "/candidates/new")
    await userEvent.click(screen.getByRole("button", { name: "Generate" }))

    expect(
      await screen.findByText("The math request failed validation."),
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Generate" })).toBeEnabled()
    await userEvent.click(screen.getByRole("button", { name: "Generate" }))
    expect(send).toHaveBeenCalledTimes(2)
  })

  it("sends once when the button is pressed twice while sending", async () => {
    let finish: (() => void) | undefined
    const send = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )

    renderWithRouter(<NewRequestScreen send={send} />, "/candidates/new")
    await userEvent.dblClick(screen.getByRole("button", { name: "Generate" }))

    expect(send).toHaveBeenCalledTimes(1)
    await act(async () => {
      finish?.()
      await Promise.resolve()
    })
  })
})

describe("NewRequestScreen (second submit while sending)", () => {
  it("ignores a second submit that bypasses the disabled button", async () => {
    let finish: (() => void) | undefined
    const send = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )

    renderWithRouter(<NewRequestScreen send={send} />, "/candidates/new")
    const form = screen
      .getByRole("button", { name: "Generate" })
      .closest("form")!

    await act(async () => {
      form.requestSubmit()
      form.requestSubmit()
      await Promise.resolve()
    })

    expect(send).toHaveBeenCalledTimes(1)
    await act(async () => {
      finish?.()
      await Promise.resolve()
    })
  })
})

describe("RequestsScreen", () => {
  it("lists requests, or invites the first one", () => {
    const view = renderWithRouter(
      <RequestsScreen
        page={{ items: [request()], nextCursor: "r0" }}
        cursor={undefined}
        refresh={vi.fn()}
      />,
      "/candidates",
    )

    expect(screen.getByText("Area of a rectangle")).toBeInTheDocument()
    expect(
      screen.getByRole("link", { name: "Older requests" }),
    ).toHaveAttribute("href", expect.stringContaining("cursor=r0"))
    view.unmount()
    renderWithRouter(
      <RequestsScreen
        page={{ items: [], nextCursor: null }}
        cursor={undefined}
        refresh={vi.fn()}
      />,
      "/candidates",
    )
    expect(screen.getByText("No requests yet")).toBeInTheDocument()
    expect(
      screen.getByText("Ask for a first set of questions."),
    ).toBeInTheDocument()
  })

  it("refreshes with a growing pause while a request is generating, and stops when none is", () => {
    vi.useFakeTimers()
    const refresh = vi.fn()
    const view = renderWithRouter(
      <RequestsScreen
        page={{
          items: [
            request({ status: "queued", validCount: 0, candidateCount: 0 }),
          ],
          nextCursor: null,
        }}
        cursor={undefined}
        refresh={refresh}
      />,
      "/candidates",
    )

    act(() => {
      vi.advanceTimersByTime(3100)
    })
    expect(refresh).toHaveBeenCalledTimes(1)
    view.unmount()
    refresh.mockClear()
    renderWithRouter(
      <RequestsScreen
        page={{ items: [request()], nextCursor: null }}
        cursor={undefined}
        refresh={refresh}
      />,
      "/candidates",
    )
    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    expect(refresh).not.toHaveBeenCalled()
  })

  it("says it is still working after ten minutes and refreshes again on request", async () => {
    vi.useFakeTimers()
    const refresh = vi.fn(() => Promise.resolve())

    renderWithRouter(
      <RequestsScreen
        page={{
          items: [
            request({ status: "queued", validCount: 0, candidateCount: 0 }),
          ],
          nextCursor: null,
        }}
        cursor={undefined}
        refresh={refresh}
      />,
      "/candidates",
    )
    await act(() => vi.advanceTimersByTimeAsync(11 * 60_000))

    expect(
      screen.getByText("Still working. Refresh to check again."),
    ).toBeInTheDocument()
    const calls = refresh.mock.calls.length

    await act(() => {
      screen.getByRole("button", { name: "Refresh" }).click()

      return Promise.resolve()
    })
    expect(refresh).toHaveBeenCalledTimes(calls + 1)
    expect(
      screen.queryByText("Still working. Refresh to check again."),
    ).toBeNull()
  })
})
