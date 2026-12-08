import { beforeEach, describe, expect, it, vi } from "vitest"
import * as client from "./api-client.js"
import * as api from "./quiz-api.js"

vi.mock("./api-client.js", () => ({
  apiFetch: vi.fn().mockResolvedValue({ revision: 2 }),
  ApiError: Error,
}))

const fetchMock = vi.mocked(client.apiFetch)
const V = "00000000-0000-4000-8000-0000000000a1"

function lastCall() {
  const [path, init] = fetchMock.mock.calls.at(-1)!

  return {
    path,
    method: init?.method ?? "GET",
    body:
      typeof init?.body === "string"
        ? (JSON.parse(init.body) as unknown)
        : undefined,
  }
}

describe("quiz api", () => {
  beforeEach(() => fetchMock.mockClear())

  it.each([
    [
      "createQuiz",
      () => api.createQuiz({ title: "T" }),
      "/admin/tests",
      "POST",
      { title: "T" },
    ],
    [
      "importQuiz",
      () => api.importQuiz({ title: "A" } as never),
      "/admin/tests/import",
      "POST",
      { title: "A" },
    ],
    [
      "reviseQuiz",
      () => api.reviseQuiz("t1"),
      "/admin/tests/t1/draft",
      "POST",
      undefined,
    ],
    [
      "deleteDraft",
      () => api.deleteDraft("t1", 4),
      "/admin/tests/t1/draft?revision=4",
      "DELETE",
      undefined,
    ],
    [
      "deleteQuiz",
      () => api.deleteQuiz("t1"),
      "/admin/tests/t1",
      "DELETE",
      undefined,
    ],
    [
      "archive",
      () => api.setArchived("t1", true),
      "/admin/tests/t1/archive",
      "PUT",
      undefined,
    ],
    [
      "unarchive",
      () => api.setArchived("t1", false),
      "/admin/tests/t1/archive",
      "DELETE",
      undefined,
    ],
    [
      "patchDraft",
      () => api.patchDraft(V, { revision: 1, title: "N" }),
      `/admin/drafts/${V}`,
      "PATCH",
      { revision: 1, title: "N" },
    ],
    [
      "addSection",
      () =>
        api.addSection(V, {
          revision: 1,
          title: "S",
          type: "geometry",
          durationSeconds: 60,
          navigation: "free",
          allowAnswerChange: true,
        }),
      `/admin/drafts/${V}/sections`,
      "POST",
      expect.objectContaining({ type: "geometry" }),
    ],
    [
      "updateSection",
      () => api.updateSection(V, "s1", { revision: 2, title: "R" }),
      `/admin/drafts/${V}/sections/s1`,
      "PATCH",
      { revision: 2, title: "R" },
    ],
    [
      "removeSection",
      () => api.removeSection(V, "s1", 2),
      `/admin/drafts/${V}/sections/s1?revision=2`,
      "DELETE",
      undefined,
    ],
    [
      "addGroup",
      () => api.addGroup(V, { revision: 2, sectionId: "s1" }),
      `/admin/drafts/${V}/groups`,
      "POST",
      { revision: 2, sectionId: "s1" },
    ],
    [
      "updateGroup",
      () => api.updateGroup(V, "g1", { revision: 3, stimulus: null }),
      `/admin/drafts/${V}/groups/g1`,
      "PATCH",
      { revision: 3, stimulus: null },
    ],
    [
      "removeGroup",
      () => api.removeGroup(V, "g1", 3),
      `/admin/drafts/${V}/groups/g1?revision=3`,
      "DELETE",
      undefined,
    ],
    [
      "updateQuestion",
      () => api.updateQuestion(V, "q1", { revision: 4, figure: null }),
      `/admin/drafts/${V}/questions/q1`,
      "PATCH",
      { revision: 4, figure: null },
    ],
    [
      "removeQuestion",
      () => api.removeQuestion(V, "q1", 4),
      `/admin/drafts/${V}/questions/q1?revision=4`,
      "DELETE",
      undefined,
    ],
    [
      "reorderDraft",
      () => api.reorderDraft(V, { revision: 5, sections: ["s2", "s1"] }),
      `/admin/drafts/${V}/order`,
      "PUT",
      { revision: 5, sections: ["s2", "s1"] },
    ],
    [
      "publishQuiz",
      () => api.publishQuiz("t1", 6),
      "/admin/tests/t1/publish",
      "POST",
      { revision: 6 },
    ],
  ] as const)(
    "%s calls the right route",
    // oxlint-disable-next-line max-params -- it.each spreads each table row into arguments
    async (_name, call, path, method, body) => {
      await call()

      expect(lastCall()).toEqual({ path, method, body: body as unknown })
    },
  )

  it("sends no body and no content type when there is no body", async () => {
    await api.reviseQuiz("t1")

    expect(fetchMock.mock.calls.at(-1)![1]).toEqual({ method: "POST" })
  })

  it("reads versions, validation and exports", async () => {
    await api.getVersion(V)
    expect(lastCall()).toMatchObject({
      path: `/admin/versions/${V}`,
      method: "GET",
    })
    await api.validateDraft(V)
    expect(lastCall().path).toBe(`/admin/drafts/${V}/validation`)
    await api.exportQuiz("t1")
    expect(lastCall().path).toBe("/admin/tests/t1/export")
    await api.exportQuiz("t1", 2)
    expect(lastCall().path).toBe("/admin/tests/t1/export?version=2")
  })

  it("encodes ids so a stray character cannot change the path", async () => {
    await api.removeGroup(V, "g/../x?y", 1)

    expect(lastCall().path).toBe(
      `/admin/drafts/${V}/groups/g%2F..%2Fx%3Fy?revision=1`,
    )
  })
})
