import "fake-indexeddb/auto"
import { afterEach, describe, expect, it, vi } from "vitest"
import { accessHold } from "../src/lib/access-hold.js"
import { JournalStore } from "../src/lib/attempt/journal-store.js"
import { getAttemptRuntime } from "../src/lib/attempt/runtime.js"
import { makeLocalState } from "./helpers/local-state-fixture.js"

const token = { sub: "sub-1" }

vi.mock("../src/lib/auth.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/auth.js")>()),
  currentAccessToken: () => `x.${btoa(JSON.stringify({ sub: token.sub }))}.y`,
}))

describe("getAttemptRuntime", () => {
  it("a transient IndexedDB open failure does not disable offline attempts for the rest of the tab", async () => {
    const open = vi
      .spyOn(JournalStore, "open")
      .mockRejectedValueOnce(new DOMException("busy", "UnknownError"))

    await expect(getAttemptRuntime()).rejects.toThrow("busy")

    const runtime = await getAttemptRuntime()

    expect(runtime.journal).toBeInstanceOf(JournalStore)
    expect(await getAttemptRuntime()).toBe(runtime)
    expect(open).toHaveBeenCalledTimes(2)
  })
})

describe("the production runtime honours the access hold", () => {
  afterEach(() => {
    accessHold.release()
    token.sub = "sub-1"
    vi.unstubAllGlobals()
  })

  const fetchOk = (): ReturnType<typeof vi.fn> =>
    vi.fn<typeof fetch>().mockImplementation((_url, init) => {
      const raw = typeof init?.body === "string" ? init.body : "{}"
      const body = JSON.parse(raw) as {
        attemptId: string
        events: Array<{ eventSeq: number }>
      }

      return Promise.resolve(
        Response.json({
          attemptId: body.attemptId,
          ackedThrough: body.events.at(-1)?.eventSeq ?? 0,
          applied: body.events.length,
          late: 0,
          rejected: 0,
          answersAcked: 0,
          finalized: null,
        }),
      )
    })

  async function seed(id: string, ownerSub: string) {
    const { journal } = await getAttemptRuntime()

    await journal.putAttempt(makeLocalState({ attemptId: id, ownerSub }))
    await journal.append(id, {
      type: "start",
      clientAt: "2026-11-22T11:00:00.000Z",
      payload: { slug: "p3" },
    })

    return journal
  }

  it("an online event (syncAll) sends nothing while the signed-in learner is held, and sends after release", async () => {
    const fetchMock = fetchOk()

    vi.stubGlobal("fetch", fetchMock)

    const journal = await seed("rt-a", "sub-1")
    const { sync } = await getAttemptRuntime()

    accessHold.hold("student_disabled")
    await sync.syncAll()
    await sync.syncAll()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await journal.pendingCount("rt-a")).toBe(1)

    accessHold.release()
    await sync.syncAll()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(await journal.pendingCount("rt-a")).toBe(0)
  })

  it("learner A's hold does not stop learner B on the same phone", async () => {
    const fetchMock = fetchOk()

    vi.stubGlobal("fetch", fetchMock)

    const journal = await seed("rt-a2", "sub-1")

    await seed("rt-b2", "sub-2")

    const { sync } = await getAttemptRuntime()

    accessHold.hold("role_not_granted")
    token.sub = "sub-2"
    await sync.syncAll()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(await journal.pendingCount("rt-b2")).toBe(0)
    expect(await journal.pendingCount("rt-a2")).toBe(1)
  })
})
