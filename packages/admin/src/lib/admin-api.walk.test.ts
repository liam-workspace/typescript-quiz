import { afterEach, describe, expect, it, vi } from "vitest"
import { listAllAdminLearners, listAllAdminQuestions } from "./admin-api.js"

const learner = (id: string) => ({
  id,
  displayName: `Learner ${id}`,
  email: `${id}@example.test`,
  level: null,
  disabled: false,
  attemptCount: 0,
  lastAttemptAt: null,
})

// Serves `pages` in order, one per request, and records the URLs asked for.
function serve(pages: Array<{ ids: string[]; next: string | null }>) {
  const urls: string[] = []
  const fetch = vi.fn((input: string) => {
    const page = pages.at(urls.length)

    urls.push(input)

    if (!page) {
      throw new Error(`Unexpected request ${input}`)
    }

    return Promise.resolve(
      Response.json({ items: page.ids.map(learner), nextCursor: page.next }),
    )
  })

  vi.stubGlobal("fetch", fetch)

  return urls
}

describe("walking cursor pages", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("says whether a walk read everything", async () => {
    serve([
      { ids: ["a"], next: "c1" },
      { ids: ["b"], next: null },
    ])
    await expect(listAllAdminLearners(5)).resolves.toMatchObject({
      items: [{ id: "a" }, { id: "b" }],
      complete: true,
    })

    serve([
      { ids: ["a"], next: "c1" },
      { ids: ["b"], next: "c2" },
    ])
    await expect(listAllAdminLearners(2)).resolves.toMatchObject({
      items: [{ id: "a" }, { id: "b" }],
      complete: false,
    })
  })

  it("reads a quiz's questions with the same URL the detail screen has always used", async () => {
    const urls: string[] = []

    vi.stubGlobal("fetch", (input: string) => {
      urls.push(input)

      return Promise.resolve(Response.json({ items: [], nextCursor: null }))
    })
    await listAllAdminQuestions("quiz-1")

    expect(urls).toEqual(["/api/admin/questions?limit=20&testId=quiz-1"])
  })
})
