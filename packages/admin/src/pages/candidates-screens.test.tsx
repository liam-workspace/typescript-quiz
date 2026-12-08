import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import "../i18n.js"
import { ApiError } from "../lib/api-client.js"
import type {
  MathCandidateDetail,
  MathCandidateSummary,
  MathGenerationRequest,
  MathImportInput,
  MathRequestInput,
  MathReviewDecision,
} from "../lib/math-types.js"
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useParams,
} from "@tanstack/react-router"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { ImportScreen, IMPORT_LIST_LIMIT } from "./_shell.candidates.import.js"
import { NewRequestScreen } from "./_shell.candidates.new.js"
import { RequestsScreen } from "./_shell.candidates.index.js"
import * as api from "../lib/math-candidates-api.js"
import * as toast from "../lib/toast.js"
import {
  CandidatePage,
  CandidateScreen,
  decideAndAdvance,
} from "./_shell.candidates.$candidateId.js"
import {
  ReviewQueueScreen,
  reviewSearchSchema,
} from "./_shell.candidates.review.js"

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

const text = (value: string) => ({ kind: "text" as const, value })
const passed = (
  id: "answer" | "choices" | "wording" | "formulas" | "figure",
  label: string,
  ok = true,
) => ({ id, label, passed: ok })
const detail = (
  over: Partial<MathCandidateDetail> = {},
): MathCandidateDetail => ({
  id: "c1",
  requestId: "r1",
  status: "in_review",
  promptBlocks: [
    text(
      "Two angles of this triangle are 50° and 60°. What is the third angle?",
    ),
  ],
  choices: [
    { label: "70°", labelBlocks: [text("70°")], isCorrect: true },
    { label: "80°", labelBlocks: [text("80°")], isCorrect: false },
  ],
  solutionBlocks: [text("The three angles of a triangle add up to 180°.")],
  contentHash: "9f2c4a1e5b7d8c3a",
  validation: { valid: true, errors: [], source: "math" },
  reviewReason: null,
  reviewerSubject: "oidc|a",
  reviewedAt: null,
  testVersionId: null,
  createdAt: "2026-12-02T08:00:00Z",
  family: "triangle_third_angle",
  figure: { kind: "triangle", a: 50, b: 60 },
  canonicalSpec: null,
  provenance: {
    templateId: null,
    provider: "local",
    model: "template-v1",
    promptTemplateVersion: "1",
    seed: "s",
  },
  checks: [
    passed("answer", "Answer recomputed"),
    passed("choices", "Exactly one correct choice"),
    passed("wording", "Wording matches the pattern"),
    passed("formulas", "Formulas can be shown"),
    passed("figure", "Figure matches the numbers"),
  ],
  ...over,
})

describe("ReviewQueueScreen", () => {
  it("offers the three views, lists the page and pages on", () => {
    renderWithRouter(
      <ReviewQueueScreen
        page={{ items: [detail()], nextCursor: "c0" }}
        status="in_review"
        requestId={undefined}
      />,
      "/candidates/review",
    )

    expect(screen.getByRole("link", { name: "To review" })).toHaveAttribute(
      "aria-current",
      "true",
    )
    expect(screen.getByRole("link", { name: "Approved" })).not.toHaveAttribute(
      "aria-current",
    )
    expect(screen.getByRole("link", { name: "More" })).toHaveAttribute(
      "href",
      expect.stringContaining("cursor=c0"),
    )
  })

  it("explains an empty queue and an empty other view", () => {
    const view = renderWithRouter(
      <ReviewQueueScreen
        page={{ items: [], nextCursor: null }}
        status="in_review"
        requestId={undefined}
      />,
      "/candidates/review",
    )

    expect(screen.getByText("Nothing in this list")).toBeInTheDocument()
    expect(
      screen.getByText("New questions appear here when a request is ready."),
    ).toBeInTheDocument()
    view.unmount()
    renderWithRouter(
      <ReviewQueueScreen
        page={{ items: [], nextCursor: null }}
        status="rejected"
        requestId={undefined}
      />,
      "/candidates/review",
    )
    expect(
      screen.queryByText("New questions appear here when a request is ready."),
    ).not.toBeInTheDocument()
  })
})

describe("review queue address", () => {
  it("falls back when status, requestId or cursor is malformed", () => {
    expect(
      reviewSearchSchema.parse({
        status: "bogus",
        requestId: "nope",
        cursor: 7,
      }),
    ).toEqual({ status: "in_review" })
  })
})

describe("CandidateScreen", () => {
  it("shows the learner view with the figure, all five checks and Approve enabled", () => {
    renderWithRouter(
      <CandidateScreen candidate={detail()} decide={vi.fn()} />,
      "/candidates/c1",
    )

    expect(screen.getByText("To review")).toBeInTheDocument()
    expect(screen.getByRole("img")).toBeInTheDocument()
    expect(screen.getAllByText("Passed")).toHaveLength(5)
    expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled()
    expect(screen.getByText("Where it came from")).toBeInTheDocument()
  })

  it("blocks approval when only one check failed", () => {
    renderWithRouter(
      <CandidateScreen
        candidate={detail({
          checks: [
            passed("answer", "Answer recomputed"),
            passed("figure", "Figure matches the numbers", false),
          ],
        })}
        decide={vi.fn()}
      />,
      "/candidates/c1",
    )

    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled()
  })

  it("blocks approval when the validation failed but every check passed", () => {
    renderWithRouter(
      <CandidateScreen
        candidate={detail({
          validation: { valid: false, errors: ["x"], source: "math" },
        })}
        decide={vi.fn()}
      />,
      "/candidates/c1",
    )

    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled()
  })

  it("blocks approval and says why when a check failed", () => {
    renderWithRouter(
      <CandidateScreen
        candidate={detail({
          checks: [
            passed("answer", "Answer recomputed", false),
            passed("figure", "Figure matches the numbers", false),
          ],
          validation: {
            valid: false,
            errors: [
              "The angles in the question text do not match the figure.",
            ],
            source: "presentation",
          },
        })}
        decide={vi.fn()}
      />,
      "/candidates/c1",
    )

    expect(screen.getAllByText("Failed")).toHaveLength(2)
    expect(
      screen.getByText(
        "The angles in the question text do not match the figure.",
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled()
    expect(
      screen.getByText("A failed check blocks approval."),
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Ask again" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Reject" })).toBeEnabled()
  })

  it("sends one decision when two clicks land before a re-render", () => {
    const decide = vi.fn(
      () =>
        new Promise<void>(() => {
          // Never settles: the decision stays in flight.
        }),
    )

    renderWithRouter(
      <CandidateScreen candidate={detail()} decide={decide} />,
      "/candidates/c1",
    )

    const button = screen.getByRole("button", { name: "Ask again" })

    // Both clicks run in one batch, so the disabled button cannot stop the second.
    act(() => {
      button.click()
      button.click()
    })

    expect(decide).toHaveBeenCalledTimes(1)
  })

  it("sends one decision for a double click, with the note", async () => {
    let finish: () => void = vi.fn()
    const decide = vi.fn(
      (_d: MathReviewDecision, _r: string) =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )

    renderWithRouter(
      <CandidateScreen candidate={detail()} decide={decide} />,
      "/candidates/c1",
    )
    await userEvent.type(screen.getByLabelText("Note (optional)"), "Too easy")
    await userEvent.dblClick(screen.getByRole("button", { name: "Ask again" }))

    expect(decide).toHaveBeenCalledTimes(1)
    expect(decide).toHaveBeenCalledWith("regeneration_requested", "Too easy")
    expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled()
    await act(() => Promise.resolve().then(finish))
  })

  it("shows a plain message after a conflict and lets the admin try again", async () => {
    const decide = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError(
          { type: "invalid_candidate_transition", title: "x", status: 409 },
          409,
        ),
      )
      .mockResolvedValue(undefined)

    renderWithRouter(
      <CandidateScreen candidate={detail()} decide={decide} />,
      "/candidates/c1",
    )
    await userEvent.click(screen.getByRole("button", { name: "Approve" }))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This question was already decided. Reload the list.",
    )
    expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled()
    await userEvent.click(screen.getByRole("button", { name: "Approve" }))
    await waitFor(() => {
      expect(decide).toHaveBeenCalledTimes(2)
    })
  })

  it("offers no actions once decided, and says when and why", () => {
    renderWithRouter(
      <CandidateScreen
        candidate={detail({
          status: "regeneration_requested",
          reviewedAt: "2026-12-03T09:00:00Z",
          reviewReason: "Too easy",
        })}
        decide={vi.fn()}
      />,
      "/candidates/c1",
    )

    expect(screen.getByText("Asked again")).toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "Approve" }),
    ).not.toBeInTheDocument()
    expect(screen.getByText(/Decided \d+ Dec 2026/u)).toBeInTheDocument()
    expect(screen.getByText(/Too easy/u)).toBeInTheDocument()
  })

  it("says an approved question is already in a draft quiz", () => {
    renderWithRouter(
      <CandidateScreen
        candidate={detail({
          status: "approved",
          testVersionId: "v1",
          reviewedAt: "2026-12-03T09:00:00Z",
        })}
        decide={vi.fn()}
      />,
      "/candidates/c1",
    )

    expect(screen.getByText("In a quiz")).toBeInTheDocument()
    expect(screen.getByText(/in a draft quiz/iu)).toBeInTheDocument()
  })
})

describe("decided date", () => {
  it("shows the admin's own calendar day for an instant near UTC midnight", () => {
    const zone = process.env.TZ

    process.env.TZ = "Asia/Ho_Chi_Minh"

    try {
      // 20:00 UTC on 3 Dec is 03:00 on 4 Dec in Ho Chi Minh City.
      renderWithRouter(
        <CandidateScreen
          candidate={detail({
            status: "rejected",
            reviewedAt: "2026-12-03T20:00:00Z",
          })}
          decide={vi.fn()}
        />,
        "/candidates/c1",
      )

      expect(screen.getByText(/Decided 4 Dec 2026/u)).toBeInTheDocument()
    } finally {
      if (zone === undefined) {
        delete process.env.TZ
      } else {
        process.env.TZ = zone
      }
    }
  })
})

describe("Reject button", () => {
  it("is styled as destructive", () => {
    renderWithRouter(
      <CandidateScreen candidate={detail()} decide={vi.fn()} />,
      "/candidates/c1",
    )

    expect(screen.getByRole("button", { name: "Reject" })).toHaveClass("danger")
  })
})

describe("decideAndAdvance", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("sends the note, then opens the next question waiting for review", async () => {
    const review = vi
      .spyOn(api, "reviewMathCandidate")
      .mockResolvedValue(detail())

    vi.spyOn(api, "listMathCandidatePage").mockResolvedValue({
      items: [detail({ id: "c2" })],
      nextCursor: null,
    })

    const toasted = vi.spyOn(toast, "showToast").mockReturnValue(undefined)
    const navigate = vi.fn().mockResolvedValue(undefined)

    await decideAndAdvance("c1", navigate)("approved", "Good")

    expect(review).toHaveBeenCalledWith("c1", "approved", "Good")
    expect(toasted).toHaveBeenCalledWith("Approved. Showing the next one.")
    expect(navigate).toHaveBeenCalledWith({
      to: "/candidates/$candidateId",
      params: { candidateId: "c2" },
    })
  })

  it("returns to the queue when none is left, sending no empty note", async () => {
    const review = vi
      .spyOn(api, "reviewMathCandidate")
      .mockResolvedValue(detail())

    vi.spyOn(api, "listMathCandidatePage").mockResolvedValue({
      items: [],
      nextCursor: null,
    })
    vi.spyOn(toast, "showToast").mockReturnValue(undefined)

    const navigate = vi.fn().mockResolvedValue(undefined)

    await decideAndAdvance("c1", navigate)("rejected", "")

    expect(review).toHaveBeenCalledWith("c1", "rejected", undefined)
    expect(navigate).toHaveBeenCalledWith({
      to: "/candidates/review",
      search: { status: "in_review" },
    })
  })

  it("does not report a failed decision when only the next-question lookup fails", async () => {
    vi.spyOn(api, "reviewMathCandidate").mockResolvedValue(detail())
    vi.spyOn(api, "listMathCandidatePage").mockRejectedValue(new Error("x"))
    vi.spyOn(toast, "showToast").mockReturnValue(undefined)

    const navigate = vi.fn().mockResolvedValue(undefined)

    await expect(
      decideAndAdvance("c1", navigate)("approved", ""),
    ).resolves.toBeUndefined()
    expect(navigate).toHaveBeenCalledWith({
      to: "/candidates/review",
      search: { status: "in_review" },
    })
  })
})

const approved = (id: string, w: number): MathCandidateSummary => ({
  id,
  requestId: "r1",
  status: "approved",
  promptBlocks: [text("What is the area of this rectangle?")],
  choices: [],
  solutionBlocks: [],
  contentHash: "h",
  validation: { valid: true, errors: [], source: "math" },
  reviewReason: null,
  reviewerSubject: null,
  reviewedAt: null,
  testVersionId: null,
  createdAt: "2026-12-02T08:00:00Z",
  family: "rectangle_area",
  figure: { kind: "rect", w, h: 4 },
})

describe("ImportScreen", () => {
  it("invites the admin to approve first when nothing is ready", () => {
    renderWithRouter(
      <ImportScreen page={{ items: [], nextCursor: null }} submit={vi.fn()} />,
      "/candidates/import",
    )

    expect(screen.getByText("No approved questions")).toBeInTheDocument()
    expect(
      screen.getByRole("link", { name: "Review questions" }),
    ).toHaveAttribute("href", expect.stringContaining("/candidates/review"))
  })

  it("sends nothing for an empty selection, a blank title or a zero time limit", async () => {
    const submit = vi.fn()

    renderWithRouter(
      <ImportScreen
        page={{ items: [approved("c1", 9)], nextCursor: null }}
        submit={submit}
      />,
      "/candidates/import",
    )
    await userEvent.click(screen.getByRole("checkbox"))
    await userEvent.click(
      screen.getByRole("button", { name: "Create draft quiz" }),
    )
    expect(
      screen.getByText("Choose at least one question."),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole("checkbox"))
    await userEvent.clear(screen.getByLabelText("Quiz title"))
    await userEvent.click(
      screen.getByRole("button", { name: "Create draft quiz" }),
    )
    expect(screen.getByText("Enter a quiz title.")).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText("Quiz title"), "Shapes")
    await userEvent.clear(screen.getByLabelText("Time limit (minutes)"))
    await userEvent.type(screen.getByLabelText("Time limit (minutes)"), "0")
    await userEvent.click(
      screen.getByRole("button", { name: "Create draft quiz" }),
    )
    expect(
      screen.getByText("The time limit must be at least 1 minute."),
    ).toBeInTheDocument()
    expect(submit).not.toHaveBeenCalled()
  })

  it("sends the import with a derived slug and minutes as seconds", async () => {
    const submit = vi.fn((_input: MathImportInput) => Promise.resolve())

    renderWithRouter(
      <ImportScreen
        page={{
          items: [approved("c1", 9), approved("c2", 6)],
          nextCursor: null,
        }}
        submit={submit}
      />,
      "/candidates/import",
    )
    await userEvent.click(
      screen.getByRole("button", { name: "Create draft quiz" }),
    )

    expect(submit).toHaveBeenCalledWith({
      candidateIds: ["c1", "c2"],
      title: "Shape Practice",
      slug: "shape-practice",
      durationSeconds: 600,
      level: "primary-step-1",
    })
  })

  it("explains a taken title and keeps the form usable", async () => {
    const submit = vi.fn().mockRejectedValueOnce(
      new ApiError(
        {
          type: "quiz_exists",
          title: "A quiz with this title already exists.",
          status: 409,
        },
        409,
      ),
    )

    renderWithRouter(
      <ImportScreen
        page={{ items: [approved("c1", 9)], nextCursor: null }}
        submit={submit}
      />,
      "/candidates/import",
    )
    await userEvent.click(
      screen.getByRole("button", { name: "Create draft quiz" }),
    )

    expect(
      await screen.findByText("A quiz with this title already exists."),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Create draft quiz" }),
    ).toBeEnabled()
  })

  it("sends once for a double click", async () => {
    let finish: (() => void) | undefined
    const submit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )

    renderWithRouter(
      <ImportScreen
        page={{ items: [approved("c1", 9)], nextCursor: null }}
        submit={submit}
      />,
      "/candidates/import",
    )
    await userEvent.dblClick(
      screen.getByRole("button", { name: "Create draft quiz" }),
    )

    expect(submit).toHaveBeenCalledTimes(1)
    act(() => {
      finish?.()
    })
  })

  it("sends once when the form is submitted twice before it re-renders", () => {
    const submit = vi.fn(
      () =>
        new Promise<void>(() => {
          /* Never settles. */
        }),
    )

    renderWithRouter(
      <ImportScreen
        page={{ items: [approved("c1", 9)], nextCursor: null }}
        submit={submit}
      />,
      "/candidates/import",
    )
    const form = screen
      .getByRole("button", { name: "Create draft quiz" })
      .closest("form")

    if (!form) {
      throw new Error("no form")
    }

    fireEvent.submit(form)
    fireEvent.submit(form)

    expect(submit).toHaveBeenCalledTimes(1)
  })

  it("shows at most the first 100 approved questions even if the reply holds more", () => {
    const many = Array.from({ length: IMPORT_LIST_LIMIT + 5 }, (_, i) =>
      approved(`c${i}`, 3),
    )

    renderWithRouter(
      <ImportScreen
        page={{ items: many, nextCursor: null }}
        submit={vi.fn()}
      />,
      "/candidates/import",
    )

    expect(screen.getAllByRole("checkbox")).toHaveLength(IMPORT_LIST_LIMIT)
  })
})

describe("moving to the next question", () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("unlocks the buttons and clears the note on the next candidate", async () => {
    vi.spyOn(api, "reviewMathCandidate").mockResolvedValue(detail())
    vi.spyOn(api, "listMathCandidatePage").mockResolvedValue({
      items: [detail({ id: "c2" })],
      nextCursor: null,
    })
    vi.spyOn(toast, "showToast").mockReturnValue(undefined)

    const root = createRootRoute()
    const pages: Record<string, MathCandidateDetail> = {
      c1: detail({ id: "c1" }),
      c2: detail({ id: "c2" }),
    }
    // One route for every id, like the app: the router reuses its component.
    const route = createRoute({
      getParentRoute: () => root,
      path: "/candidates/$candidateId",
      component: function Host() {
        const { candidateId } = useParams({ strict: false })

        return <CandidatePage candidate={pages[candidateId!]} />
      },
    })
    const router = createRouter({
      routeTree: root.addChildren([route]),
      history: createMemoryHistory({ initialEntries: ["/candidates/c1"] }),
    })

    render(<RouterProvider router={router} />)

    await userEvent.type(await screen.findByRole("textbox"), "Looks fine")
    await userEvent.click(screen.getByRole("button", { name: "Approve" }))

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/candidates/c2")
    })

    for (const name of ["Approve", "Ask again", "Reject"]) {
      expect(screen.getByRole("button", { name })).toBeEnabled()
    }

    expect(screen.getByRole("textbox")).toHaveValue("")
  })
})
