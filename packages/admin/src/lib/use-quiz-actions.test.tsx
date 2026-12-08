import { act, renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "./api-client.js"
import * as quizApi from "./quiz-api.js"
import {
  actionQuizOf,
  useQuizActions,
  type ActionQuiz,
} from "./use-quiz-actions.js"

const navigate = vi.fn()
const invalidate = vi.fn()
const toast = vi.fn()

vi.mock("./quiz-api.js", () => ({
  reviseQuiz: vi.fn(),
  setArchived: vi.fn(),
  deleteDraft: vi.fn(),
  deleteQuiz: vi.fn(),
}))
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useNavigate: () => navigate,
  useRouter: () => ({ invalidate }),
}))
vi.mock("./toast.js", () => ({
  showToast: (...args: unknown[]) => {
    toast(...args)
  },
}))

const quiz: ActionQuiz = {
  id: "t1",
  title: "Shapes",
  archived: false,
  hasDraft: true,
  published: true,
  draftVersion: 2,
  draftRevision: 3,
  publishedVersion: 1,
}
const problem = (p: object) =>
  Object.assign(Object.create(ApiError.prototype) as ApiError, { problem: p })

describe("useQuizActions", () => {
  beforeEach(() => {
    navigate.mockClear()
    invalidate.mockClear()
    toast.mockClear()
    vi.mocked(quizApi.reviseQuiz).mockReset().mockResolvedValue({
      testId: "t1",
      versionId: "v2",
      version: 2,
      revision: 1,
    })
    vi.mocked(quizApi.deleteDraft).mockReset().mockResolvedValue({
      testId: "t1",
      deletedVersion: 2,
      releasedCandidates: 0,
    })
    vi.mocked(quizApi.deleteQuiz)
      .mockReset()
      .mockResolvedValue({ testId: "t1", releasedCandidates: 0 })
    vi.mocked(quizApi.setArchived)
      .mockReset()
      .mockResolvedValue({ testId: "t1", archived: true, archivedAt: "x" })
  })

  it("asks first, does nothing until confirmed, and cancel forgets it", () => {
    const { result } = renderHook(() => useQuizActions(quiz))

    act(() => result.current.ask("deleteQuiz"))
    expect(result.current.pending).toBe("deleteQuiz")
    expect(quizApi.deleteQuiz).not.toHaveBeenCalled()
    act(() => result.current.cancel())
    expect(result.current.pending).toBeNull()
  })

  it("confirm with nothing asked does nothing", async () => {
    const { result } = renderHook(() => useQuizActions(quiz))

    await act(() => result.current.confirm())
    expect(quizApi.reviseQuiz).not.toHaveBeenCalled()
    expect(quizApi.deleteQuiz).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
  })

  it("revise creates the draft and opens the editor", async () => {
    const { result } = renderHook(() =>
      useQuizActions({ ...quiz, hasDraft: false }),
    )

    act(() => result.current.ask("revise"))
    await act(() => result.current.confirm())

    expect(quizApi.reviseQuiz).toHaveBeenCalledWith("t1")
    expect(toast).toHaveBeenCalledWith(
      "Draft v2 created from v1. Worked solutions were copied.",
    )
    expect(navigate).toHaveBeenCalledWith({
      to: "/quizzes/$testId/edit",
      params: { testId: "t1" },
      search: {},
    })
    expect(result.current.pending).toBeNull()
  })

  it("revise says which published version the draft came from, not just the one before it", async () => {
    vi.mocked(quizApi.reviseQuiz).mockResolvedValue({
      testId: "t1",
      versionId: "v4",
      version: 4,
      revision: 1,
    })
    const { result } = renderHook(() =>
      useQuizActions({ ...quiz, publishedVersion: 2 }),
    )

    act(() => result.current.ask("revise"))
    await act(() => result.current.confirm())

    expect(toast).toHaveBeenCalledWith(
      "Draft v4 created from v2. Worked solutions were copied.",
    )
  })

  it("revise of a quiz with no known published version counts back from the new one", async () => {
    vi.mocked(quizApi.reviseQuiz).mockResolvedValue({
      testId: "t1",
      versionId: "v4",
      version: 4,
      revision: 1,
    })
    const { result } = renderHook(() =>
      useQuizActions({ ...quiz, publishedVersion: null }),
    )

    act(() => result.current.ask("revise"))
    await act(() => result.current.confirm())

    expect(toast).toHaveBeenCalledWith(
      "Draft v4 created from v3. Worked solutions were copied.",
    )
  })

  it("delete draft sends the revision it knows, refreshes, and returns to the quiz page", async () => {
    const { result } = renderHook(() => useQuizActions(quiz))

    act(() => result.current.ask("deleteDraft"))
    await act(() => result.current.confirm())

    expect(quizApi.deleteDraft).toHaveBeenCalledWith("t1", 3)
    expect(toast).toHaveBeenLastCalledWith("Draft deleted.", "trash")
    expect(invalidate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenLastCalledWith({
      to: "/quizzes/$testId",
      params: { testId: "t1" },
    })
  })

  it("delete quiz goes to the list", async () => {
    const { result } = renderHook(() => useQuizActions(quiz))

    act(() => result.current.ask("deleteQuiz"))
    await act(() => result.current.confirm())

    expect(quizApi.deleteQuiz).toHaveBeenCalledWith("t1")
    expect(toast).toHaveBeenLastCalledWith("Quiz deleted.", "trash")
    expect(navigate).toHaveBeenLastCalledWith({ to: "/quizzes" })
  })

  it("archive and unarchive say so and refresh the page", async () => {
    const { result } = renderHook(() => useQuizActions(quiz))

    act(() => result.current.ask("archive"))
    await act(() => result.current.confirm())
    expect(quizApi.setArchived).toHaveBeenLastCalledWith("t1", true)
    expect(toast).toHaveBeenLastCalledWith("Archived.", "archive")

    act(() => result.current.ask("unarchive"))
    await act(() => result.current.confirm())
    expect(quizApi.setArchived).toHaveBeenLastCalledWith("t1", false)
    expect(toast).toHaveBeenLastCalledWith("Back in the library.", "check")
    expect(invalidate).toHaveBeenCalledTimes(2)
    expect(navigate).not.toHaveBeenCalled()
  })

  it("a refusal from the server is said in its words, and the dialog closes", async () => {
    vi.mocked(quizApi.deleteQuiz).mockRejectedValue(
      problem({
        type: "quiz_published",
        title: "A published quiz keeps its results. Archive it instead.",
        status: 409,
      }),
    )
    const { result } = renderHook(() => useQuizActions(quiz))

    act(() => result.current.ask("deleteQuiz"))
    await act(() => result.current.confirm())

    expect(toast).toHaveBeenLastCalledWith(
      "A published quiz keeps its results. Archive it instead.",
      "alert",
    )
    expect(result.current.pending).toBeNull()
    expect(result.current.busy).toBe(false)
    expect(navigate).not.toHaveBeenCalled()
  })

  it("a busy server (503) is shown as the server's try-again line", async () => {
    vi.mocked(quizApi.setArchived).mockRejectedValue(
      problem({
        type: "busy_try_again",
        title: "The server was busy with this resource. Try again.",
        status: 503,
      }),
    )
    const { result } = renderHook(() => useQuizActions(quiz))

    act(() => result.current.ask("archive"))
    await act(() => result.current.confirm())

    expect(toast).toHaveBeenLastCalledWith(
      "The server was busy with this resource. Try again.",
      "alert",
    )
  })

  it("revise on a quiz that already has a draft offers that draft instead of an error", async () => {
    vi.mocked(quizApi.reviseQuiz).mockRejectedValue(
      problem({
        type: "draft_exists",
        title: "This quiz already has a draft. Edit or delete it first.",
        status: 409,
      }),
    )
    const { result } = renderHook(() =>
      useQuizActions({ ...quiz, hasDraft: false }),
    )

    act(() => result.current.ask("revise"))
    await act(() => result.current.confirm())

    expect(result.current.draftExists).toBe(true)
    expect(toast).not.toHaveBeenCalled()
    expect(invalidate).toHaveBeenCalledTimes(1)
    expect(navigate).not.toHaveBeenCalled()

    act(() => result.current.ask("revise"))
    expect(result.current.draftExists).toBe(false)
  })

  it("a second confirm while one is running is ignored", async () => {
    let finish: (value: {
      testId: string
      releasedCandidates: number
    }) => void = () => undefined

    vi.mocked(quizApi.deleteQuiz).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    const { result } = renderHook(() => useQuizActions(quiz))

    act(() => result.current.ask("deleteQuiz"))
    let first: Promise<void> = Promise.resolve()

    act(() => {
      first = result.current.confirm()
    })
    await act(() => result.current.confirm())
    expect(quizApi.deleteQuiz).toHaveBeenCalledTimes(1)
    expect(result.current.busy).toBe(true)
    await act(async () => {
      finish({ testId: "t1", releasedCandidates: 0 })
      await first
    })
    expect(result.current.busy).toBe(false)
  })
})

describe("actionQuizOf", () => {
  const detail = {
    id: "t1",
    title: "Shapes",
    status: "published",
    currentVersionId: "v1",
    updatedAt: "x",
    publishedVersion: 1,
    draftVersionId: "v2",
    draftVersion: 2,
    draftRevision: 3,
    archived: false,
  } as never

  it("reads the draft and published facts from the quiz", () => {
    expect(actionQuizOf(detail)).toEqual(quiz)
  })

  it("a quiz with no draft, never published, and archived by status", () => {
    expect(
      actionQuizOf({
        ...(detail as object),
        status: "archived",
        archived: undefined,
        publishedVersion: null,
        draftVersionId: null,
        draftVersion: null,
        draftRevision: null,
      } as never),
    ).toEqual({
      ...quiz,
      archived: true,
      hasDraft: false,
      published: false,
      publishedVersion: null,
      draftVersion: null,
      draftRevision: null,
    })
  })

  it("older replies without the phase 2 fields read as no draft and not published", () => {
    expect(
      actionQuizOf({
        id: "t1",
        title: "Shapes",
        status: "draft",
        currentVersionId: null,
        updatedAt: "x",
      } as never),
    ).toEqual({
      id: "t1",
      title: "Shapes",
      archived: false,
      hasDraft: false,
      published: false,
      draftVersion: null,
      draftRevision: null,
      publishedVersion: null,
    })
  })

  it("a draft id without a revision is not offered for deletion", () => {
    expect(
      actionQuizOf({ ...(detail as object), draftRevision: null } as never)
        .hasDraft,
    ).toBe(false)
  })
})
