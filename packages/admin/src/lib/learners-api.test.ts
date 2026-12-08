import { beforeEach, describe, expect, it, vi } from "vitest"

const apiFetch = vi.fn()

vi.mock("./api-client.js", async (original) => ({
  ...(await original<typeof import("./api-client.js")>()),
  apiFetch,
}))

const { learnersApi } = await import("./learners-api.js")
const ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const T = "9b2f8f36-1c1f-4f6b-8d0e-5f2f7a1a1a11"

describe("learnersApi", () => {
  beforeEach(() => apiFetch.mockReset().mockResolvedValue({}))

  it("lists with a search and a cursor, leaving out what is empty", async () => {
    await learnersApi.list({ search: "", cursor: null })
    await learnersApi.list({ search: "mia & co", cursor: "abc" })

    expect(apiFetch.mock.calls.map((c) => c[0] as string)).toEqual([
      "/admin/learners?limit=20",
      "/admin/learners?limit=20&search=mia+%26+co&cursor=abc",
    ])
  })

  it("reads and patches one learner", async () => {
    await learnersApi.get(ID)
    await learnersApi.update(ID, { disabled: true })

    expect(apiFetch).toHaveBeenNthCalledWith(1, `/admin/learners/${ID}`)
    expect(apiFetch).toHaveBeenNthCalledWith(2, `/admin/learners/${ID}`, {
      method: "PATCH",
      body: JSON.stringify({ disabled: true }),
    })
  })

  it("sets visibility, assigns with a date or with null, and unassigns", async () => {
    await learnersApi.setVisibility(T, "assigned")
    await learnersApi.assign(T, ID, "2026-12-10")
    await learnersApi.assign(T, ID, null)
    await learnersApi.unassign(T, ID)

    expect(apiFetch.mock.calls).toEqual([
      [
        `/admin/tests/${T}/visibility`,
        { method: "PUT", body: JSON.stringify({ visibility: "assigned" }) },
      ],
      [
        `/admin/tests/${T}/assignments/${ID}`,
        { method: "PUT", body: JSON.stringify({ dueDate: "2026-12-10" }) },
      ],
      [
        `/admin/tests/${T}/assignments/${ID}`,
        { method: "PUT", body: JSON.stringify({ dueDate: null }) },
      ],
      [`/admin/tests/${T}/assignments/${ID}`, { method: "DELETE" }],
    ])
  })

  it("never lets an id change the path", async () => {
    await expect(learnersApi.get("../me")).rejects.toThrow("Not an id")
    await expect(learnersApi.assign(T, `${ID}/x`, null)).rejects.toThrow(
      "Not an id",
    )
    expect(apiFetch).not.toHaveBeenCalled()
  })

  it("answers a bad id with a 404, so a page says not found rather than offering a retry", async () => {
    await expect(learnersApi.get("not-an-id")).rejects.toMatchObject({
      status: 404,
    })
  })

  it("lists published quizzes for the assign pickers", async () => {
    apiFetch.mockResolvedValue({
      items: [{ id: T, title: "Q", status: "published" }],
      nextCursor: null,
    })

    expect(await learnersApi.publishedQuizzes()).toEqual([
      { id: T, title: "Q", status: "published" },
    ])
    expect(apiFetch).toHaveBeenCalledWith(
      "/admin/tests?status=published&limit=100",
    )
  })
})
