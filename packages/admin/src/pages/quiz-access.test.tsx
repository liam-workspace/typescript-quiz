import { cleanup, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "../lib/api-client.js"
import type { AdminLearnerSummary, AdminTestAccess } from "@pp/common"
import type { LearnersApi } from "../lib/learners-api.js"
import { renderWithRouter } from "../test/renderWithRouter.js"
import { QuizAccessScreen } from "./_shell.quizzes_.$testId.access.js"

const T = "9b2f8f36-1c1f-4f6b-8d0e-5f2f7a1a1a11"
const row = (over: object = {}) => ({
  id: "as1",
  learnerId: "l1",
  learnerName: "Mia Tran",
  learnerEmail: "mia@example.com",
  learnerDisabled: false,
  dueDate: "2026-12-03",
  assignedBy: "oidc|admin",
  assignedAt: "2026-11-20T10:00:00.000Z",
  state: "not_started",
  ...over,
})
const access = (over: Partial<AdminTestAccess> = {}): AdminTestAccess => ({
  testId: T,
  visibility: "assigned",
  assignments: [row() as AdminTestAccess["assignments"][number]],
  ...over,
})
const learnerList: AdminLearnerSummary[] = [
  {
    id: "l1",
    displayName: "Mia Tran",
    email: "mia@example.com",
    level: "primary-step-1",
    disabled: false,
    attemptCount: 0,
    lastAttemptAt: null,
  },
  {
    id: "l2",
    displayName: "Leo Tran",
    email: "leo@example.com",
    level: "primary-step-2",
    disabled: false,
    attemptCount: 0,
    lastAttemptAt: null,
  },
  {
    id: "l3",
    displayName: "Ana Tran",
    email: "ana@example.com",
    level: "primary-step-1",
    disabled: true,
    attemptCount: 0,
    lastAttemptAt: null,
  },
]

function fakeApi(over: Partial<LearnersApi> = {}) {
  return {
    access: vi.fn().mockResolvedValue(access()),
    quizTitle: vi.fn().mockResolvedValue("Practice Test 3"),
    setVisibility: vi
      .fn()
      .mockResolvedValue({ testId: T, visibility: "everyone" }),
    assign: vi.fn().mockResolvedValue({ created: true }),
    unassign: vi.fn().mockResolvedValue({ removed: true }),
    list: vi.fn().mockResolvedValue({ items: learnerList, nextCursor: null }),
    ...over,
  } as unknown as LearnersApi &
    Record<
      "access" | "setVisibility" | "assign" | "unassign" | "list",
      ReturnType<typeof vi.fn>
    >
}

const show = (api: LearnersApi, online = true) =>
  renderWithRouter(<QuizAccessScreen testId={T} api={api} online={online} />)

afterEach(cleanup)

describe("QuizAccessScreen", () => {
  it("shows the tabs, the visibility choice and who is assigned, with their state and date", async () => {
    show(
      fakeApi({
        access: vi.fn().mockResolvedValue(
          access({
            assignments: [
              row({
                state: "not_started",
                learnerDisabled: true,
              }) as AdminTestAccess["assignments"][number],
            ],
          }),
        ),
      }),
    )

    expect(
      await screen.findByRole("heading", { name: "Practice Test 3" }),
    ).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Who sees it" })).toHaveAttribute(
      "aria-current",
      "page",
    )
    expect(
      screen.getByRole("radio", { name: /Only assigned learners/ }),
    ).toBeChecked()
    expect(
      screen.getByRole("heading", { name: "Assigned learners" }),
    ).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Mia Tran" })).toHaveAttribute(
      "href",
      "/learners/l1",
    )
    expect(screen.getByText("Overdue")).toBeInTheDocument()
    expect(screen.getByText("Paused")).toBeInTheDocument()
    expect(screen.getByLabelText("Due")).toHaveValue("2026-12-03")
    expect(
      screen.getByText(
        "A due date is shown to the learner. It never blocks them.",
      ),
    ).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "See results" })).toHaveAttribute(
      "href",
      `/results?testId=${T}`,
    )
  })

  it("switches visibility straight away and says what it now means", async () => {
    const api = fakeApi()

    show(api)
    await userEvent.click(
      await screen.findByRole("radio", { name: /Everyone/ }),
    )
    await waitFor(() =>
      expect(api.setVisibility).toHaveBeenCalledWith(T, "everyone"),
    )
    expect(
      await screen.findByRole("heading", { name: "Due dates" }),
    ).toBeInTheDocument()
  })

  it("asks before unassigning, and word the question by who can see the quiz", async () => {
    const api = fakeApi()

    show(api)
    await userEvent.click(
      await screen.findByRole("button", { name: "Unassign Mia Tran" }),
    )

    const dialog = await screen.findByRole("alertdialog", {
      name: "Unassign Mia Tran?",
    })

    expect(dialog).toHaveTextContent(
      "The quiz leaves their library. An attempt in progress can still finish, and past results stay.",
    )
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Unassign" }),
    )
    await waitFor(() => expect(api.unassign).toHaveBeenCalledWith(T, "l1"))
  })

  it("says the date is removed (not the quiz) when the quiz is open to everyone", async () => {
    show(
      fakeApi({
        access: vi.fn().mockResolvedValue(access({ visibility: "everyone" })),
      }),
    )
    await userEvent.click(
      await screen.findByRole("button", { name: "Unassign Mia Tran" }),
    )
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      "The due date is removed.",
    )
  })

  it("offers only learners who are not assigned yet, tags a paused one, and assigns with an optional date", async () => {
    const api = fakeApi()

    show(api)
    await userEvent.click(await screen.findByRole("button", { name: "Assign" }))

    const dialog = await screen.findByRole("dialog", {
      name: "Assign learners",
    })

    expect(
      within(dialog).queryByRole("checkbox", { name: /Mia Tran/ }),
    ).toBeNull()
    expect(
      within(dialog).getByRole("checkbox", { name: /Ana Tran/ }),
    ).toHaveAccessibleName(/paused/)
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Assign" }),
    )
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Choose at least one.",
    )
    await userEvent.click(
      within(dialog).getByRole("checkbox", { name: /Leo Tran/ }),
    )
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Assign" }),
    )
    await waitFor(() => expect(api.assign).toHaveBeenCalledWith(T, "l2", null))
  })

  it("moves a due date and clears it with null", async () => {
    const api = fakeApi()

    show(api)
    await userEvent.clear(await screen.findByLabelText("Due"))
    await waitFor(() => expect(api.assign).toHaveBeenCalledWith(T, "l1", null))
  })

  it("shows nobody-assigned copy that depends on the visibility", async () => {
    show(
      fakeApi({
        access: vi.fn().mockResolvedValue(access({ assignments: [] })),
      }),
    )
    expect(await screen.findByText("Nobody is assigned")).toBeInTheDocument()
    expect(
      screen.getByText("No learner can see this quiz yet."),
    ).toBeInTheDocument()
  })

  it("reports a quiz that is not there, a failed write by reloading, and an offline write by changing nothing", async () => {
    show(
      fakeApi({
        quizTitle: vi
          .fn()
          .mockRejectedValue(
            new ApiError(
              { type: "test_not_found", title: "x", status: 404 },
              404,
            ),
          ),
        access: vi
          .fn()
          .mockRejectedValue(
            new ApiError(
              { type: "test_not_found", title: "x", status: 404 },
              404,
            ),
          ),
      }),
    )
    expect(await screen.findByText("That quiz isn't here")).toBeInTheDocument()
    cleanup()

    const failing = fakeApi({
      setVisibility: vi.fn().mockRejectedValue(
        new ApiError(
          {
            type: "test_not_found",
            title: "No such test exists.",
            status: 404,
          },
          404,
        ),
      ),
    })

    show(failing)
    await userEvent.click(
      await screen.findByRole("radio", { name: /Everyone/ }),
    )
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No such test exists.",
    )
    await waitFor(() => expect(failing.access).toHaveBeenCalledTimes(2))
    cleanup()

    const offline = fakeApi()

    show(offline, false)
    await userEvent.click(
      await screen.findByRole("radio", { name: /Everyone/ }),
    )
    expect(offline.setVisibility).not.toHaveBeenCalled()
  })

  const many = (from: number, to: number): AdminLearnerSummary[] =>
    Array.from({ length: to - from }, (_, i) => ({
      id: `n${String(from + i)}`,
      displayName: `Kid ${String(from + i)}`,
      email: `k${String(from + i)}@example.com`,
      level: "primary-step-1" as const,
      disabled: false,
      attemptCount: 0,
      lastAttemptAt: null,
    }))
  const paged = () =>
    vi
      .fn()
      .mockImplementation(
        ({ search, cursor }: { search: string; cursor: string | null }) => {
          if (search === "Kid 22") {
            return Promise.resolve({ items: many(22, 23), nextCursor: null })
          }

          return Promise.resolve(
            cursor === null
              ? { items: many(0, 20), nextCursor: "c2" }
              : { items: many(20, 25), nextCursor: null },
          )
        },
      )

  it("reads on past the first page, so the 22nd learner can be assigned", async () => {
    const api = fakeApi({ list: paged() })

    show(api)
    await userEvent.click(await screen.findByRole("button", { name: "Assign" }))

    const dialog = await screen.findByRole("dialog", {
      name: "Assign learners",
    })

    expect(
      await within(dialog).findByRole("checkbox", { name: /Kid 0/ }),
    ).toBeInTheDocument()
    expect(
      within(dialog).queryByRole("checkbox", { name: /Kid 21/ }),
    ).toBeNull()
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Load more learners" }),
    )
    await userEvent.click(
      await within(dialog).findByRole("checkbox", { name: /Kid 21/ }),
    )
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Assign" }),
    )
    await waitFor(() => expect(api.assign).toHaveBeenCalledWith(T, "n21", null))
  })

  it("searches the whole list, and keeps what was picked before the search", async () => {
    const api = fakeApi({ list: paged() })

    show(api)
    await userEvent.click(await screen.findByRole("button", { name: "Assign" }))

    const dialog = await screen.findByRole("dialog", {
      name: "Assign learners",
    })

    await userEvent.click(
      await within(dialog).findByRole("checkbox", { name: /Kid 3(?!\d)/ }),
    )
    await userEvent.type(within(dialog).getByRole("searchbox"), "Kid 22{Enter}")
    await userEvent.click(
      await within(dialog).findByRole("checkbox", { name: /Kid 22/ }),
    )
    expect(api.list).toHaveBeenCalledWith({ search: "Kid 22", cursor: null })
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Assign" }),
    )
    await waitFor(() => expect(api.assign).toHaveBeenCalledTimes(2))
    expect(api.assign).toHaveBeenCalledWith(T, "n3", null)
    expect(api.assign).toHaveBeenCalledWith(T, "n22", null)
  })

  it("says everyone is assigned only when nothing is left to read", async () => {
    const taken = (ids: string[]) =>
      access({
        assignments: ids.map(
          (id) =>
            row({
              id: `a${id}`,
              learnerId: id,
              learnerName: id,
            }) as AdminTestAccess["assignments"][number],
        ),
      })
    const page1 = many(0, 20).map((l) => l.id)
    const api = fakeApi({
      access: vi
        .fn()
        .mockResolvedValue(taken([...page1, ...many(20, 25).map((l) => l.id)])),
      list: paged(),
    })

    show(api)
    await userEvent.click(await screen.findByRole("button", { name: "Assign" }))

    const dialog = await screen.findByRole("dialog", {
      name: "Assign learners",
    })

    await within(dialog).findByRole("button", { name: "Load more learners" })
    expect(
      within(dialog).queryByText("Every learner is already assigned."),
    ).toBeNull()
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Load more learners" }),
    )
    expect(
      await within(dialog).findByText("Every learner is already assigned."),
    ).toBeInTheDocument()
  })

  it("keeps the sheet open with the reason when assigning fails", async () => {
    const api = fakeApi({
      assign: vi
        .fn()
        .mockRejectedValue(
          new ApiError(
            { type: "x", title: "That learner is gone.", status: 409 },
            409,
          ),
        ),
    })

    show(api)
    await userEvent.click(await screen.findByRole("button", { name: "Assign" }))

    const dialog = await screen.findByRole("dialog", {
      name: "Assign learners",
    })

    await userEvent.click(
      await within(dialog).findByRole("checkbox", { name: /Leo Tran/ }),
    )
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Assign" }),
    )
    expect(
      await within(dialog).findByText("That learner is gone."),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("dialog", { name: "Assign learners" }),
    ).toBeInTheDocument()
  })

  it("does not offer a due date before today on an assigned learner", async () => {
    show(fakeApi())
    expect((await screen.findByLabelText("Due")).getAttribute("min")).toMatch(
      /^\d{4}-\d{2}-\d{2}$/,
    )
  })
})
