import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "../lib/api-client.js"
import type { AdminLearnerDetail, LearnersApi } from "../lib/learners-api.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { answer, visit } from "../test/visit.js"
import { LearnerScreen } from "./_shell.learners.$learnerId.js"

vi.mock("../lib/admin-access.js", () => ({
  requireAdminAccess: vi.fn(() => Promise.resolve()),
  resetAdminAccess: vi.fn(),
}))

const ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const mia = (over: Partial<AdminLearnerDetail> = {}): AdminLearnerDetail => ({
  id: ID,
  displayName: "Mia Tran",
  email: "mia@example.com",
  level: "primary-step-1",
  disabled: false,
  attemptCount: 1,
  lastAttemptAt: "2026-11-25T10:00:00.000Z",
  createdAt: "2026-10-01T10:00:00.000Z",
  disabledAt: null,
  isSelf: false,
  assignments: [
    {
      testId: "q1",
      testTitle: "Practice Test 3",
      dueDate: "2026-12-03",
      state: "not_started",
      assignedAt: "2026-11-20T10:00:00.000Z",
    },
  ],
  attempts: [
    {
      attemptId: "a1",
      testId: "q3",
      testTitle: "Words and Grammar 1",
      learnerId: ID,
      score: 1,
      maxScore: 2,
      completedAt: "2026-11-25T10:00:00.000Z",
    },
  ],
  ...over,
})
const quiz = (id: string, title: string) => ({
  id,
  title,
  status: "published",
  currentVersionId: "v",
  updatedAt: "2026-11-01T10:00:00.000Z",
})
const quizzes = [quiz("q1", "Practice Test 3"), quiz("q2", "Fractions")]
const refusal = () =>
  new ApiError(
    {
      type: "cannot_disable_self",
      title: "You cannot pause your own profile.",
      status: 409,
    },
    409,
  )

function fakeApi(over: Partial<LearnersApi> = {}) {
  return {
    get: vi.fn().mockResolvedValue(mia()),
    update: vi
      .fn()
      .mockImplementation((_id: string, patch: object) =>
        Promise.resolve(mia(patch as Partial<AdminLearnerDetail>)),
      ),
    assign: vi.fn().mockResolvedValue({ created: true }),
    unassign: vi.fn().mockResolvedValue({ removed: true }),
    publishedQuizzes: vi.fn().mockResolvedValue(quizzes),
    ...over,
  } as unknown as LearnersApi & {
    get: ReturnType<typeof vi.fn>
    update: ReturnType<typeof vi.fn>
    assign: ReturnType<typeof vi.fn>
    unassign: ReturnType<typeof vi.fn>
  }
}

const show = (api: LearnersApi, online = true) =>
  renderWithRouter(<LearnerScreen learnerId={ID} api={api} online={online} />)

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("LearnerScreen: reading", () => {
  it("shows who they are, their status, assigned quizzes and attempts", async () => {
    show(fakeApi())

    expect(
      await screen.findByRole("heading", { name: "Mia Tran" }),
    ).toBeInTheDocument()
    expect(screen.getByText("mia@example.com")).toBeInTheDocument()
    expect(screen.getAllByText("Active").length).toBeGreaterThan(0)
    expect(
      screen.getByRole("link", { name: "Practice Test 3" }),
    ).toHaveAttribute("href", "/quizzes/q1/access")
    expect(screen.getByLabelText("Due")).toHaveValue("2026-12-03")
    expect(
      screen.getByRole("link", { name: /Words and Grammar 1/ }),
    ).toHaveAttribute("href", "/results/attempts/a1")
    expect(
      screen.getByRole("link", { name: "See all results" }),
    ).toHaveAttribute("href", `/results?learnerId=${ID}`)
    expect(
      screen.getByRole("link", { name: /sign-in console/i }),
    ).toHaveAttribute("href", expect.stringContaining("/admin/users"))
  })

  it("says so for a learner that is not there, and offers a retry when loading fails", async () => {
    show(
      fakeApi({
        get: vi
          .fn()
          .mockRejectedValue(
            new ApiError(
              { type: "learner_not_found", title: "x", status: 404 },
              404,
            ),
          ),
      }),
    )
    expect(
      await screen.findByText("That learner isn't here"),
    ).toBeInTheDocument()
    cleanup()

    const get = vi
      .fn()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(mia())

    show(fakeApi({ get }))
    await userEvent.click(
      await screen.findByRole("button", { name: "Try again" }),
    )
    expect(
      await screen.findByRole("heading", { name: "Mia Tran" }),
    ).toBeInTheDocument()
  })

  it("says that is not a learner for an id that is not an id, without a retry", async () => {
    vi.stubGlobal("fetch", vi.fn())
    renderWithRouter(<LearnerScreen learnerId="not-an-id" />)

    expect(
      await screen.findByText("That learner isn't here"),
    ).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })

  it("says so for a learner with no attempts", async () => {
    show(
      fakeApi({
        get: vi.fn().mockResolvedValue(mia({ attempts: [], attemptCount: 0 })),
      }),
    )
    expect(await screen.findByText("No attempts yet")).toBeInTheDocument()
  })

  it("is reachable from an attempt's page", async () => {
    answer({
      "/api/admin/results/attempts/a9": {
        attemptId: "a9",
        testId: "t1",
        testTitle: "Fractions",
        learnerId: ID,
        learnerName: "Mia Tran",
        score: 1,
        maxScore: 2,
        completedAt: "2026-11-25T10:00:00.000Z",
        answers: [],
      },
    })
    visit("/results/attempts/a9")

    expect(
      await screen.findByRole("link", { name: "Learner" }),
    ).toHaveAttribute("href", `/learners/${ID}`)
  })
})

describe("LearnerScreen: access", () => {
  it("pauses only after a confirmation, then shows Paused and Resume access", async () => {
    const api = fakeApi()

    show(api)
    await userEvent.click(
      await screen.findByRole("button", { name: "Pause access" }),
    )
    expect(
      await screen.findByRole("alertdialog", { name: "Pause Mia Tran?" }),
    ).toHaveTextContent(
      "They are stopped at their next action. Nothing is deleted.",
    )
    expect(api.update).not.toHaveBeenCalled()
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Pause access",
      }),
    )
    await waitFor(() =>
      expect(api.update).toHaveBeenCalledWith(ID, { disabled: true }),
    )
    expect(
      await screen.findByRole("button", { name: "Resume access" }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Paused\. They cannot open or start anything/),
    ).toBeInTheDocument()
  })

  it("resumes at once, without a question", async () => {
    const api = fakeApi({
      get: vi
        .fn()
        .mockResolvedValue(
          mia({ disabled: true, disabledAt: "2026-11-30T10:00:00.000Z" }),
        ),
    })

    show(api)
    await userEvent.click(
      await screen.findByRole("button", { name: "Resume access" }),
    )
    await waitFor(() =>
      expect(api.update).toHaveBeenCalledWith(ID, { disabled: false }),
    )
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(
      await screen.findByRole("button", { name: "Pause access" }),
    ).toBeInTheDocument()
  })

  it("will not offer to pause the admin's own profile", async () => {
    const api = fakeApi({
      get: vi.fn().mockResolvedValue(mia({ isSelf: true })),
    })

    show(api)

    const button = await screen.findByRole("button", { name: "Pause access" })

    expect(button).toBeDisabled()
    expect(button).toHaveAccessibleDescription(
      "You cannot pause your own profile.",
    )
    await userEvent.click(button)
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(api.update).not.toHaveBeenCalled()
  })

  it("shows the API's refusal and reloads when the pause is refused", async () => {
    const api = fakeApi({ update: vi.fn().mockRejectedValue(refusal()) })

    show(api)
    await userEvent.click(
      await screen.findByRole("button", { name: "Pause access" }),
    )
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Pause access",
      }),
    )
    expect(
      await screen.findByText("You cannot pause your own profile."),
    ).toBeInTheDocument()
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
  })

  it("changes nothing while offline", async () => {
    const api = fakeApi()

    show(api, false)
    await userEvent.click(
      await screen.findByRole("button", { name: "Pause access" }),
    )
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(api.update).not.toHaveBeenCalled()
  })
})

describe("LearnerScreen: profile and assignments", () => {
  it("changes nothing while offline, whichever control is used", async () => {
    const api = fakeApi()

    show(api, false)
    await userEvent.clear(await screen.findByLabelText("Due"))
    await userEvent.click(screen.getByRole("button", { name: "Save profile" }))
    expect(api.assign).not.toHaveBeenCalled()
    expect(api.update).not.toHaveBeenCalled()
  })

  it("saves a name and a level, and refuses a blank name before sending", async () => {
    const api = fakeApi()

    show(api)

    const name = await screen.findByLabelText("Name")

    await userEvent.clear(name)
    await userEvent.click(screen.getByRole("button", { name: "Save profile" }))
    expect(screen.getByText("Enter a name.")).toBeInTheDocument()
    expect(name).toHaveAttribute("aria-invalid", "true")
    expect(api.update).not.toHaveBeenCalled()
    await userEvent.type(name, "Mia T")
    await userEvent.selectOptions(
      screen.getByLabelText("Level"),
      "primary-step-2",
    )
    await userEvent.click(screen.getByRole("button", { name: "Save profile" }))
    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(1))
    // Only the profile fields: never `disabled`.
    expect(api.update).toHaveBeenCalledWith(ID, {
      displayName: "Mia T",
      level: "primary-step-2",
    })
  })

  it("moves a due date, and clears it with null", async () => {
    const api = fakeApi()

    show(api)

    const due = await screen.findByLabelText("Due")

    await userEvent.clear(due)
    await waitFor(() => expect(api.assign).toHaveBeenCalledWith("q1", ID, null))
  })

  it("offers no due date before today", async () => {
    show(fakeApi())
    expect(await screen.findByLabelText("Due")).toHaveAttribute(
      "min",
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    )
  })

  it("unassigns after a confirmation that names the quiz", async () => {
    const api = fakeApi()

    show(api)
    await userEvent.click(
      await screen.findByRole("button", { name: "Unassign Practice Test 3" }),
    )
    expect(
      await screen.findByRole("alertdialog", {
        name: "Unassign Practice Test 3?",
      }),
    ).toBeInTheDocument()
    expect(api.unassign).not.toHaveBeenCalled()
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "Unassign",
      }),
    )
    await waitFor(() => expect(api.unassign).toHaveBeenCalledWith("q1", ID))
  })

  it("assigns the quizzes that are chosen, with an optional date, and offers only unassigned ones", async () => {
    const api = fakeApi()

    show(api)
    await userEvent.click(await screen.findByRole("button", { name: "Assign" }))

    const dialog = await screen.findByRole("dialog", { name: "Assign quizzes" })

    expect(
      await within(dialog).findByRole("checkbox", { name: /Fractions/ }),
    ).toBeInTheDocument()
    expect(
      within(dialog).queryByRole("checkbox", { name: /Practice Test 3/ }),
    ).toBeNull()
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Assign" }),
    )
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Choose at least one.",
    )
    expect(api.assign).not.toHaveBeenCalled()
    await userEvent.click(
      within(dialog).getByRole("checkbox", { name: /Fractions/ }),
    )
    fireEvent.change(within(dialog).getByLabelText("Due date (optional)"), {
      target: { value: "2026-12-20" },
    })
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Assign" }),
    )
    await waitFor(() =>
      expect(api.assign).toHaveBeenCalledWith("q2", ID, "2026-12-20"),
    )
  })

  it("keeps the sheet open and says why when an assignment fails", async () => {
    const api = fakeApi({
      assign: vi.fn().mockRejectedValue(
        new ApiError(
          {
            type: "quiz_not_found",
            title: "That quiz is gone.",
            status: 409,
          },
          409,
        ),
      ),
    })

    show(api)
    await userEvent.click(await screen.findByRole("button", { name: "Assign" }))

    const dialog = await screen.findByRole("dialog", { name: "Assign quizzes" })

    await userEvent.click(
      await within(dialog).findByRole("checkbox", { name: /Fractions/ }),
    )
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Assign" }),
    )
    expect(
      (await screen.findAllByText("That quiz is gone.")).length,
    ).toBeGreaterThan(0)
    expect(
      screen.getByRole("dialog", { name: "Assign quizzes" }),
    ).toBeInTheDocument()
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2))
  })
})
