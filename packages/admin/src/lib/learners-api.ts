import type {
  AdminAssignmentState,
  AdminLearnerDetail,
  AdminLearnerLevel,
  AdminLearnerPage,
  AdminLearnerPatch,
  AdminTestAccess,
  AdminTestSummary,
  AdminTestVisibility,
} from "@pp/common"
import { ApiError, apiFetch } from "./api-client.js"

export type {
  AdminAssignmentState,
  AdminLearnerDetail,
  AdminLearnerLevel,
  AdminLearnerPage,
  AdminLearnerPatch,
  AdminTestAccess,
  AdminTestVisibility,
}

export interface LearnersApi {
  list: (query: {
    search: string
    cursor: string | null
  }) => Promise<AdminLearnerPage>
  get: (id: string) => Promise<AdminLearnerDetail>
  update: (id: string, patch: AdminLearnerPatch) => Promise<AdminLearnerDetail>
  access: (testId: string) => Promise<AdminTestAccess>
  setVisibility: (
    testId: string,
    visibility: AdminTestVisibility,
  ) => Promise<{ testId: string; visibility: AdminTestVisibility }>
  // `null` is an assignment with no due date.
  assign: (
    testId: string,
    learnerId: string,
    dueDate: string | null,
  ) => Promise<{ created: boolean }>
  unassign: (testId: string, learnerId: string) => Promise<unknown>
  publishedQuizzes: () => Promise<AdminTestSummary[]>
  // Rejects with the API's 404 for a quiz that is not there.
  quizTitle: (testId: string) => Promise<string>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// An id from the address bar or a row never reaches a path unless it is a UUID.
// Anything else is a 404, like the server's answer for an id nobody has.
function id(value: string): string {
  if (!UUID.test(value)) {
    throw new ApiError(
      { type: "not_found", title: "Not found", status: 404 },
      404,
      "Not an id",
    )
  }

  return value
}

// A bad id becomes a rejected promise, never a throw at the call site.
function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return run()
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error("Failed"))
  }
}

function json(method: string, body?: unknown): RequestInit {
  return body === undefined
    ? { method }
    : { method, body: JSON.stringify(body) }
}

export const learnersApi: LearnersApi = {
  list({ search, cursor }) {
    const query = new URLSearchParams({ limit: "20" })

    if (search.trim() !== "") {
      query.set("search", search.trim())
    }

    if (cursor !== null) {
      query.set("cursor", cursor)
    }

    return apiFetch<AdminLearnerPage>(`/admin/learners?${query.toString()}`)
  },
  get: (learnerId) =>
    guarded(() =>
      apiFetch<AdminLearnerDetail>(`/admin/learners/${id(learnerId)}`),
    ),
  update: (learnerId, patch) =>
    guarded(() =>
      apiFetch<AdminLearnerDetail>(
        `/admin/learners/${id(learnerId)}`,
        json("PATCH", patch),
      ),
    ),
  access: (testId) =>
    guarded(() =>
      apiFetch<AdminTestAccess>(`/admin/tests/${id(testId)}/assignments`),
    ),
  setVisibility: (testId, visibility) =>
    guarded(() =>
      apiFetch(
        `/admin/tests/${id(testId)}/visibility`,
        json("PUT", { visibility }),
      ),
    ),
  assign: (testId, learnerId, dueDate) =>
    guarded(() =>
      apiFetch(
        `/admin/tests/${id(testId)}/assignments/${id(learnerId)}`,
        json("PUT", { dueDate }),
      ),
    ),
  unassign: (testId, learnerId) =>
    guarded(() =>
      apiFetch(
        `/admin/tests/${id(testId)}/assignments/${id(learnerId)}`,
        json("DELETE"),
      ),
    ),
  async publishedQuizzes() {
    const page = await apiFetch<{ items: AdminTestSummary[] }>(
      "/admin/tests?status=published&limit=100",
    )

    return page.items
  },
  async quizTitle(testId) {
    const quiz = await guarded(() =>
      apiFetch<{ title: string }>(`/admin/tests/${id(testId)}`),
    )

    return quiz.title
  },
}
