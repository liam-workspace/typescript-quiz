import { cleanup, render, screen, within } from "@testing-library/react"
import { isRedirect } from "@tanstack/react-router"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import i18n from "../i18n.js"
import { ApiError } from "../lib/api-client.js"
import type { ReviewPayload } from "../lib/api-types.js"
import {
  ReviewRouteError,
  ReviewScreen,
  loadReview,
  reviewSearchSchema,
} from "./attempts.$attemptId.review.js"

const reviewPayload: ReviewPayload = {
  attemptId: "attempt-1",
  items: [
    {
      questionId: "question-7",
      ordinal: 7,
      sectionId: "section-listening",
      sectionType: "listening",
      prompt: "What does the boy want to do?",
      outcome: "correct",
      stimulus: {
        id: "stimulus-7",
        type: "audio",
        title: "A conversation",
        mediaUrl: "/media/audio/l07.mp3?exp=1787932800&sig=signed-review-url",
        replayable: true,
      },
      choices: [
        {
          id: "choice-7-a",
          label: "Visit his friend",
          isCorrect: false,
          selected: false,
        },
        {
          id: "choice-7-b",
          label: "Read a book",
          isCorrect: true,
          selected: true,
        },
        {
          id: "choice-7-c",
          label: "Play football",
          isCorrect: false,
          selected: false,
        },
      ],
    },
    {
      questionId: "question-12",
      ordinal: 12,
      sectionId: "section-reading",
      sectionType: "reading",
      prompt: "Where are the children going?",
      outcome: "unanswered",
      stimulus: {
        id: "stimulus-12",
        type: "passage",
        title: "A day out",
        bodyText: "The children packed their books and walked into town.",
        replayable: true,
      },
      choices: [
        {
          id: "choice-12-a",
          label: "To the park",
          isCorrect: false,
          selected: false,
        },
        {
          id: "choice-12-b",
          label: "To the library",
          isCorrect: true,
          selected: false,
        },
        {
          id: "choice-12-c",
          label: "To the shop",
          isCorrect: false,
          selected: false,
        },
      ],
    },
    {
      questionId: "question-27",
      ordinal: 27,
      sectionId: "section-reading",
      sectionType: "reading",
      prompt: "Why did Mia take an umbrella?",
      outcome: "incorrect",
      choices: [
        {
          id: "choice-27-a",
          label: "It was sunny",
          isCorrect: false,
          selected: true,
        },
        {
          id: "choice-27-b",
          label: "It might rain",
          isCorrect: true,
          selected: false,
        },
      ],
    },
  ],
}

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type":
        status >= 400 ? "application/problem+json" : "application/json",
    },
  })
}

function mixedReview(mediaKind: "audio" | "image"): ReviewPayload {
  return {
    attemptId: "attempt-1",
    items: [
      {
        questionId: "question-9",
        ordinal: 9,
        sectionId: "section-listening",
        sectionType: "listening",
        prompt: "What is happening?",
        outcome: "correct",
        stimulus: {
          id: "stimulus-9",
          type: "mixed",
          title: "At the park",
          bodyText: "Look and listen.",
          mediaUrl: "/media/mixed/m01.bin?exp=1787932800&sig=signed-review-url",
          mediaKind,
          replayable: true,
        },
        choices: [
          {
            id: "choice-9-a",
            label: "A game",
            isCorrect: true,
            selected: true,
          },
          {
            id: "choice-9-b",
            label: "A meal",
            isCorrect: false,
            selected: false,
          },
        ],
      },
    ],
  }
}

describe("attempt review page", () => {
  afterEach(async () => {
    cleanup()
    vi.unstubAllGlobals()
    window.history.replaceState(null, "", "/")
    await i18n.changeLanguage("en")
  })

  // The screen used to derive this chip from a section's POSITION in the
  // item list -- first section seen means listening, anything else means
  // reading. That holds for a two-section test in the expected order and
  // nothing else, and the section-type enum has four values. Here the
  // FIRST item is a reading question, so a position guess says "Listening"
  // and the carried value says "Reading".
  it("labels the section from the type the server sends, not from item order", async () => {
    const user = userEvent.setup()

    render(
      <ReviewScreen
        review={{
          attemptId: "attempt-1",
          items: [
            {
              ...reviewPayload.items[1],
              sectionId: "section-reading",
              sectionType: "reading",
            },
          ],
        }}
      />,
    )

    await user.click(screen.getByRole("button", { name: "Jump to a question" }))

    const navigator = screen.getByRole("dialog", { name: "Jump to a question" })
    expect(
      within(navigator).getByRole("heading", { level: 3, name: "Reading" }),
    ).toBeInTheDocument()
    expect(
      within(navigator).queryByRole("heading", {
        level: 3,
        name: "Listening",
      }),
    ).not.toBeInTheDocument()
  })

  it("renders the worked math solution only when review supplies it", () => {
    const review = structuredClone(reviewPayload)
    const [item] = review.items
    item.sectionType = "math"
    item.promptBlocks = [{ kind: "math", tex: "2+3", display: true }]
    item.choices[0].labelBlocks = [{ kind: "math", tex: "5", display: false }]
    const { container, rerender } = render(<ReviewScreen review={review} />)
    expect(container.querySelectorAll("math")).toHaveLength(2)
    // By text, not role: jsdom cannot compute accessible names for headings
    // whose subtree holds MathML (the prompt h1 does here).
    expect(screen.queryByText("Worked solution")).not.toBeInTheDocument()
    item.solutionBlocks = [{ kind: "math", tex: "2+3=5", display: true }]
    rerender(<ReviewScreen review={review} />)
    expect(container.querySelectorAll("math")).toHaveLength(3)
    expect(screen.getByText("Worked solution").tagName).toBe("H2")
  })

  it("uses a neutral section for a legacy review response with no reliable type", async () => {
    const [{ sectionType: _sectionType, ...legacyItem }] = reviewPayload.items
    const user = userEvent.setup()

    render(
      <ReviewScreen
        review={{
          attemptId: "attempt-1",
          items: [legacyItem as ReviewPayload["items"][number]],
        }}
      />,
    )

    await user.click(screen.getByRole("button", { name: "Jump to a question" }))

    const navigator = screen.getByRole("dialog", {
      name: "Jump to a question",
    })
    expect(
      within(navigator).getByRole("heading", {
        level: 3,
        name: "Other",
      }),
    ).toBeInTheDocument()
    expect(navigator).not.toHaveTextContent(/undefined/iu)
    expect(navigator).not.toHaveTextContent(/runner\./iu)
  })

  it("uses a known sibling type for a legacy item in the same section", async () => {
    const [, , { sectionType: _sectionType, ...legacyItem }] =
      reviewPayload.items
    const user = userEvent.setup()

    render(
      <ReviewScreen
        review={{
          attemptId: "attempt-1",
          items: [
            legacyItem as ReviewPayload["items"][number],
            {
              ...reviewPayload.items[2],
              questionId: "question-28",
              ordinal: 28,
              sectionType: "grammar",
            },
          ],
        }}
      />,
    )

    await user.click(screen.getByRole("button", { name: "Jump to a question" }))
    expect(
      within(screen.getByRole("dialog")).getByRole("heading", {
        level: 3,
        name: "Grammar",
      }),
    ).toBeInTheDocument()
  })

  it.each([
    { sectionType: "vocabulary" as const, heading: "Vocabulary" },
    { sectionType: "grammar" as const, heading: "Grammar" },
  ])(
    "renders the $sectionType type from the review contract in the jump sheet",
    async ({ sectionType, heading }) => {
      const user = userEvent.setup()

      render(
        <ReviewScreen
          review={{
            attemptId: "attempt-1",
            items: [{ ...reviewPayload.items[2], sectionType }],
          }}
        />,
      )

      await user.click(
        screen.getByRole("button", { name: "Jump to a question" }),
      )
      expect(
        within(screen.getByRole("dialog")).getByRole("heading", {
          level: 3,
          name: heading,
        }),
      ).toBeInTheDocument()
    },
  )

  it("localises the question count in the app's own language", async () => {
    await i18n.changeLanguage("fr")
    render(<ReviewScreen review={reviewPayload} />)

    expect(screen.getByText("Question 1 sur 3")).toHaveClass("m-qmeta")
  })

  it("uses the mobile review shell, semantic verdicts, and navigator", async () => {
    const user = userEvent.setup()
    render(<ReviewScreen review={reviewPayload} />)

    expect(screen.getByRole("banner")).toHaveClass("m-appbar")
    expect(screen.getByRole("main")).toHaveClass("m-body")
    expect(screen.getByRole("contentinfo")).toHaveClass("m-actionbar")
    expect(screen.getByText("Question 1 of 3")).toHaveClass("m-qmeta")
    expect(screen.getByText("Correct")).toHaveAttribute(
      "data-verdict",
      "correct",
    )
    expect(screen.getByText(/your answer/i).closest("li")).toHaveClass("choice")
    expect(screen.getByText(/your answer/i).closest("li")).toHaveAttribute(
      "data-verdict",
      "correct",
    )

    const navigatorTrigger = screen.getByRole("button", {
      name: "Jump to a question",
    })
    expect(navigatorTrigger).toHaveAttribute("aria-expanded", "false")
    await user.click(navigatorTrigger)
    expect(
      screen.getByRole("dialog", { name: "Jump to a question" }),
    ).toHaveClass("bsheet")
    expect(screen.queryByRole("main")).not.toBeInTheDocument()

    await user.keyboard("{Escape}")
    expect(navigatorTrigger).toHaveFocus()

    await user.click(navigatorTrigger)
    await user.click(
      screen.getByRole("button", { name: "Close the question navigator" }),
    )
    expect(navigatorTrigger).toHaveFocus()

    expect(
      screen.getByRole("link", { name: "← Back to result" }),
    ).toHaveAttribute("href", "/attempts/attempt-1/result")
  })

  it("starts on the question named by initialOrdinal and clamps out-of-range values", () => {
    const { unmount } = render(
      <ReviewScreen review={reviewPayload} initialOrdinal={2} />,
    )

    expect(screen.getByText("Question 2 of 3")).toBeInTheDocument()
    unmount()

    render(<ReviewScreen review={reviewPayload} initialOrdinal={999} />)
    expect(screen.getByText("Question 3 of 3")).toBeInTheDocument()
  })

  it("keeps ?q= in the address bar in step with the question shown", async () => {
    const user = userEvent.setup()

    render(<ReviewScreen review={reviewPayload} />)
    expect(new URL(window.location.href).searchParams.get("q")).toBe("1")

    await user.click(screen.getByRole("button", { name: "Next" }))

    expect(new URL(window.location.href).searchParams.get("q")).toBe("2")
  })

  // Review Focus #5: whatever the address bar says, a valid question renders
  // and only a valid q is ever written back.
  it.each([
    { raw: "0", shown: "Question 1 of 3", written: "1" },
    { raw: "-4", shown: "Question 1 of 3", written: "1" },
    { raw: "abc", shown: "Question 1 of 3", written: "1" },
    { raw: "1.5", shown: "Question 1 of 3", written: "1" },
    { raw: "999", shown: "Question 3 of 3", written: "3" },
  ])(
    "renders a valid question and writes back a valid q for ?q=$raw",
    ({ raw, shown, written }) => {
      const { q } = reviewSearchSchema.parse({ q: raw })

      render(<ReviewScreen review={reviewPayload} initialOrdinal={q} />)

      expect(screen.getByText(shown)).toBeInTheDocument()
      expect(new URL(window.location.href).searchParams.get("q")).toBe(written)
    },
  )

  it("handles a single-question review: both bounds disabled, q stays 1", () => {
    render(
      <ReviewScreen
        review={{ ...reviewPayload, items: [reviewPayload.items[0]] }}
        initialOrdinal={5}
      />,
    )

    expect(screen.getByText("Question 1 of 1")).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Previous question" }),
    ).toBeDisabled()
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled()
    expect(new URL(window.location.href).searchParams.get("q")).toBe("1")
  })

  it("disables Previous on the first question and Next on the last", async () => {
    const user = userEvent.setup()

    render(<ReviewScreen review={reviewPayload} />)
    expect(
      screen.getByRole("button", { name: "Previous question" }),
    ).toBeDisabled()

    await user.click(screen.getByRole("button", { name: "Jump to a question" }))

    const dialog = screen.getByRole("dialog", { name: "Jump to a question" })

    const cells = within(dialog).getAllByRole("button", {
      name: /^Question \d+,/,
    })

    await user.click(cells[cells.length - 1])
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled()
  })

  it("renders lettered choices and an outcome chip with an icon", () => {
    render(<ReviewScreen review={reviewPayload} />)

    const chip = screen.getByText("Correct").closest(".m-chip")

    expect(chip).not.toBeNull()
    expect(chip?.querySelector("svg")).not.toBeNull()
    expect(
      within(screen.getByRole("list", { name: "Answer choices" })).getAllByRole(
        "listitem",
      )[0],
    ).toHaveTextContent(/^A/)
  })

  it("puts an icon beside the your-answer and correct-answer markers", async () => {
    const user = userEvent.setup()

    render(<ReviewScreen review={reviewPayload} />)
    await user.click(screen.getByRole("button", { name: "Jump to a question" }))
    await user.click(screen.getByRole("button", { name: /^Question 27,/ }))

    expect(
      screen.getByText("Your answer · incorrect").querySelector("svg"),
    ).not.toBeNull()
    expect(
      screen.getByText("Correct answer").querySelector("svg"),
    ).not.toBeNull()
  })

  it("moves focus to the question heading after navigating", async () => {
    const user = userEvent.setup()

    render(<ReviewScreen review={reviewPayload} />)
    expect(document.activeElement).not.toHaveAttribute("data-qtitle")

    await user.click(screen.getByRole("button", { name: "Next" }))

    expect(document.activeElement).toHaveAttribute("data-qtitle")
  })

  it("validates the q search param: junk falls back to 1", () => {
    expect(reviewSearchSchema.parse({ q: "abc" }).q).toBe(1)
    expect(reviewSearchSchema.parse({ q: "0" }).q).toBe(1)
    expect(reviewSearchSchema.parse({ q: "3" }).q).toBe(3)
    expect(reviewSearchSchema.parse({}).q).toBe(1)
  })

  it("shows a selected correct choice as the student's correct answer", () => {
    render(<ReviewScreen review={reviewPayload} />)

    expect(
      screen.getByText("What does the boy want to do?"),
    ).toBeInTheDocument()
    expect(screen.getByText("Correct")).toBeInTheDocument()
    expect(screen.getByText("Your answer · correct")).toBeInTheDocument()
    expect(
      screen.queryByText("Your answer · incorrect"),
    ).not.toBeInTheDocument()
  })

  it("shows a selected incorrect choice separately from the correct answer", async () => {
    const user = userEvent.setup()
    render(<ReviewScreen review={reviewPayload} />)

    await user.click(screen.getByRole("button", { name: "Jump to a question" }))
    await user.click(screen.getByRole("button", { name: /^Question 27,/ }))

    expect(
      screen.getByText("Why did Mia take an umbrella?"),
    ).toBeInTheDocument()
    expect(screen.getByText("Your answer · incorrect")).toBeInTheDocument()
    expect(
      screen.getByText("Your answer · incorrect").closest("li"),
    ).toHaveAttribute("data-verdict", "incorrect")
    expect(screen.getByText("Correct answer")).toBeInTheDocument()
    expect(screen.queryByText("Your answer · correct")).not.toBeInTheDocument()
  })

  it("shows every choice as unselected and a left-blank notice for an unanswered question", async () => {
    const user = userEvent.setup()
    render(<ReviewScreen review={reviewPayload} />)

    await user.click(screen.getByRole("button", { name: "Jump to a question" }))
    await user.click(screen.getByRole("button", { name: /^Question 12,/ }))

    const choices = screen.getByRole("list", { name: "Answer choices" })
    expect(within(choices).getAllByRole("listitem")).toHaveLength(3)
    expect(within(choices).queryByText(/Your answer/)).not.toBeInTheDocument()
    expect(screen.getByText("Question 12 was left blank.")).toBeInTheDocument()
    expect(screen.getByText("Correct answer")).toBeInTheDocument()
  })

  it("renders the signed replay URL for media and no replay control for a passage-only stimulus", async () => {
    const user = userEvent.setup()
    render(<ReviewScreen review={reviewPayload} />)

    expect(screen.getByLabelText("Replay audio")).toHaveAttribute(
      "src",
      "/media/audio/l07.mp3?exp=1787932800&sig=signed-review-url",
    )

    await user.click(screen.getByRole("button", { name: "Jump to a question" }))
    await user.click(screen.getByRole("button", { name: /^Question 12,/ }))

    expect(screen.queryByLabelText("Replay audio")).not.toBeInTheDocument()
    expect(screen.getByText("A day out")).toBeInTheDocument()
    expect(
      screen.getByText("The children packed their books and walked into town."),
    ).toBeInTheDocument()
  })

  // `mixed` means text PLUS media and never says which media -- only
  // `mediaKind` does. Branching on `type` alone rendered EVERY mixed
  // stimulus as an audio player, so a mixed passage-and-picture question
  // showed a child a dead audio control and no image. Both directions,
  // because either one alone passes against a hardwired branch.
  it("renders an audio control for a mixed stimulus whose mediaKind is audio", () => {
    render(<ReviewScreen review={mixedReview("audio")} />)

    expect(screen.getByLabelText("Replay audio")).toHaveAttribute(
      "src",
      "/media/mixed/m01.bin?exp=1787932800&sig=signed-review-url",
    )
    expect(screen.queryByRole("img")).not.toBeInTheDocument()
    expect(screen.getByText("Look and listen.")).toBeInTheDocument()
  })

  it("renders an image for a mixed stimulus whose mediaKind is image", () => {
    render(<ReviewScreen review={mixedReview("image")} />)

    expect(screen.getByRole("img")).toHaveAttribute(
      "src",
      "/media/mixed/m01.bin?exp=1787932800&sig=signed-review-url",
    )
    expect(screen.queryByLabelText("Replay audio")).not.toBeInTheDocument()
    expect(screen.getByText("Look and listen.")).toBeInTheDocument()
  })

  it("shows the figure under the prompt and names the section Geometry", async () => {
    const user = userEvent.setup()

    render(
      <ReviewScreen
        review={{
          attemptId: "attempt-1",
          items: [
            {
              ...reviewPayload.items[1],
              sectionId: "section-geometry",
              sectionType: "geometry",
              figure: { kind: "circle", r: 6 },
            },
          ],
        }}
      />,
    )

    expect(
      screen.getByRole("img", { name: /Circle with a radius of 6 cm/ }),
    ).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Jump to a question" }))

    expect(
      within(
        screen.getByRole("dialog", { name: "Jump to a question" }),
      ).getByRole("heading", { level: 3, name: "Geometry" }),
    ).toBeInTheDocument()
  })

  it("shows no figure for an item without one", () => {
    render(<ReviewScreen review={reviewPayload} />)

    expect(screen.queryByTestId("question-figure")).toBeNull()
  })

  it("renders a picture choice's imageSvg inline in review", () => {
    render(
      <ReviewScreen
        review={{
          attemptId: "attempt-1",
          items: [
            {
              ...reviewPayload.items[0],
              choices: [
                {
                  id: "choice-7-a",
                  label: "A",
                  isCorrect: true,
                  selected: true,
                  imageSvg: '<svg role="picture-a"><circle r="4" /></svg>',
                },
                {
                  id: "choice-7-b",
                  label: "B",
                  isCorrect: false,
                  selected: false,
                },
              ],
            },
          ],
        }}
      />,
    )

    expect(document.querySelector('svg[role="picture-a"]')).toBeInTheDocument()
    expect(document.querySelectorAll(".choice-image")).toHaveLength(1)
  })

  it.each([
    '<svg><text x="</text><svg onload=alert(1)>"</text></svg>',
    '<svg onload="alert(1)"><circle r="4" /></svg>',
    "<svg><script>alert(1)</script></svg>",
  ])(
    "never puts a stored hostile choice imageSvg into the DOM in review: %s",
    (imageSvg) => {
      render(
        <ReviewScreen
          review={{
            attemptId: "attempt-1",
            items: [
              {
                ...reviewPayload.items[0],
                choices: [
                  {
                    id: "choice-7-a",
                    label: "A",
                    isCorrect: true,
                    selected: true,
                    imageSvg,
                  },
                ],
              },
            ],
          }}
        />,
      )

      expect(document.querySelector("svg:not(.i), script")).toBeNull()
      expect(document.body.innerHTML).not.toMatch(/onload|alert\(/u)
      expect(document.querySelector("[data-svg-refused]")).not.toBeNull()
    },
  )

  it.each([
    '<svg><text x="</text><svg onload=alert(1)>"</text></svg>',
    '<svg onload="alert(1)"><circle r="4" /></svg>',
    "<svg><script>alert(1)</script></svg>",
  ])(
    "never puts a stored hostile stimulus imageSvg into the DOM in review: %s",
    (imageSvg) => {
      render(
        <ReviewScreen
          review={{
            attemptId: "attempt-1",
            items: [
              {
                ...reviewPayload.items[0],
                stimulus: {
                  id: "stimulus-word-picture",
                  type: "image",
                  imageSvg,
                  replayable: true,
                },
              },
            ],
          }}
        />,
      )

      expect(document.querySelector("svg:not(.i), script")).toBeNull()
      expect(document.body.innerHTML).not.toMatch(/onload|alert\(/u)
      expect(document.querySelector("[data-svg-refused]")).not.toBeNull()
    },
  )

  it("renders an image stimulus's imageSvg inline, and no <img> alongside it", () => {
    render(
      <ReviewScreen
        review={{
          attemptId: "attempt-1",
          items: [
            {
              ...reviewPayload.items[0],
              stimulus: {
                id: "stimulus-word-picture",
                type: "image",
                imageSvg: '<svg role="stimulus-picture"><circle r="4" /></svg>',
                replayable: true,
              },
            },
          ],
        }}
      />,
    )

    expect(
      document.querySelector('svg[role="stimulus-picture"]'),
    ).toBeInTheDocument()
    expect(screen.queryByRole("img")).not.toBeInTheDocument()
  })

  it("moves through the loaded payload without a network refetch and respects both navigation bounds", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(response(reviewPayload))
    vi.stubGlobal("fetch", fetchMock)
    const user = userEvent.setup()

    const review = await loadReview("attempt-1")
    render(<ReviewScreen review={review} />)

    const previous = screen.getByRole("button", { name: "Previous question" })
    const next = screen.getByRole("button", { name: "Next" })
    expect(previous).toBeDisabled()
    expect(next).toBeEnabled()

    await user.click(next)

    expect(
      screen.getByText("Where are the children going?"),
    ).toBeInTheDocument()
    expect(previous).toBeEnabled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/attempts/attempt-1/review")
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBeUndefined()

    await user.click(screen.getByRole("button", { name: "Jump to a question" }))
    await user.click(screen.getByRole("button", { name: /^Question 27,/ }))

    expect(next).toBeDisabled()
    await user.click(previous)
    expect(
      screen.getByText("Where are the children going?"),
    ).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("groups the jump sheet by section across the loaded payload", async () => {
    const user = userEvent.setup()
    render(<ReviewScreen review={reviewPayload} />)

    await user.click(screen.getByRole("button", { name: "Jump to a question" }))

    const navigator = screen.getByRole("dialog", { name: "Jump to a question" })
    expect(
      within(navigator).getByRole("heading", { level: 3, name: "Listening" }),
    ).toBeInTheDocument()
    expect(
      within(navigator).getByRole("heading", { level: 3, name: "Reading" }),
    ).toBeInTheDocument()
  })

  it("redirects to the runner when the attempt is still running (409)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(
        response(
          {
            type: "still_running",
            title: "Attempt still running",
            status: 409,
          },
          409,
        ),
      ),
    )

    const thrown: unknown = await loadReview("attempt-1").catch(
      (error: unknown) => error,
    )

    expect(isRedirect(thrown)).toBe(true)

    if (!isRedirect(thrown)) {
      throw new Error("Expected a TanStack Router redirect")
    }

    expect(thrown.options.href).toBe("/attempts/attempt-1/run")
  })

  it("renders the forbidden state for a 403 without inventing a 404 branch", () => {
    render(
      <ReviewRouteError
        error={
          new ApiError({
            type: "not_your_attempt",
            title: "The attempt belongs to another student.",
            status: 403,
          })
        }
      />,
    )

    expect(screen.getByRole("alert")).toHaveTextContent(
      "You can't review this attempt.",
    )
  })

  it("renders the generic error state, not the forbidden one, for a non-403", () => {
    render(<ReviewRouteError error={new Error("network down")} />)

    expect(screen.getByRole("alert")).toHaveTextContent(
      "The review could not be loaded. Please try again.",
    )
  })
})
