import { afterEach, describe, expect, it, vi } from "vitest"
import { directoryOf, loadLearnerDirectory } from "./learner-directory.js"

const mia = {
  id: "11111111-aaaa-4000-8000-000000000001",
  displayName: "Mia Tran",
  email: "mia@example.test",
  level: null,
  disabled: false,
  attemptCount: 1,
  lastAttemptAt: null,
}

describe("learner directory", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("names known learners and labels unknown ones by a short id", () => {
    const directory = directoryOf([mia])

    expect(directory.nameOf(mia.id)).toBe("Mia Tran")
    expect(directory.nameOf("99999999-bbbb-4000-8000-000000000009")).toBe(
      "Learner 99999999",
    )
  })

  it("loads names from the learner list", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(Response.json({ items: [mia], nextCursor: null })),
    )

    expect((await loadLearnerDirectory()).nameOf(mia.id)).toBe("Mia Tran")
  })

  it("falls back to short ids when the list cannot be read", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        Response.json(
          { type: "boom", title: "No", status: 500 },
          { status: 500 },
        ),
      ),
    )

    expect((await loadLearnerDirectory()).nameOf(mia.id)).toBe(
      "Learner 11111111",
    )
  })
})
