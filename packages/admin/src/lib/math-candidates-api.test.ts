import { afterEach, describe, expect, it, vi } from "vitest"
import {
  createMathGenerationRequest,
  getMathCandidate,
  importMathCandidates,
  listMathCandidatePage,
  listMathGenerationRequests,
  reviewMathCandidate,
} from "./math-candidates-api.js"

function stubFetch(body: unknown = {}, status = 200) {
  const fetch = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
    Promise.resolve(Response.json(body, { status })),
  )

  vi.stubGlobal("fetch", fetch)

  return fetch
}
const call = (fetch: ReturnType<typeof stubFetch>) => ({
  url: fetch.mock.calls[0]?.[0],
  init: fetch.mock.calls[0]?.[1],
})
const sentBody = (fetch: ReturnType<typeof stubFetch>): unknown => {
  const body = fetch.mock.calls[0]?.[1]?.body

  return typeof body === "string" ? JSON.parse(body) : undefined
}
const ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("math candidates api", () => {
  it("posts a generation request with the fixed brief fields", async () => {
    const fetch = stubFetch({
      requestId: ID,
      status: "queued",
      candidatesUrl: "/x",
    })

    await createMathGenerationRequest({
      templateCode: "triangle-third-angle-v1",
      count: 3,
      level: "primary-step-2",
      objectiveTags: ["angles"],
      solutionPolicy: "hidden",
    })

    const { url, init } = call(fetch)

    expect(url).toBe("/api/admin/math/generation-requests")
    expect(init?.method).toBe("POST")
    expect(sentBody(fetch)).toEqual({
      templateCode: "triangle-third-angle-v1",
      count: 3,
      curriculumBrief: {
        level: "primary-step-2",
        objectiveTags: ["angles"],
        language: "en",
        difficulty: "introductory",
        solutionPolicy: "hidden",
      },
    })
  })

  it("lists requests and candidates with their filters in a fixed order", async () => {
    let fetch = stubFetch({ items: [], nextCursor: null })

    await listMathGenerationRequests(ID)
    expect(call(fetch).url).toBe(
      `/api/admin/math/generation-requests?limit=25&cursor=${ID}`,
    )

    fetch = stubFetch({ items: [], nextCursor: null })
    await listMathCandidatePage(
      { status: "approved", unimported: true },
      { limit: 100 },
    )
    expect(call(fetch).url).toBe(
      "/api/admin/math/candidates?status=approved&unimported=true&limit=100",
    )

    fetch = stubFetch({ items: [], nextCursor: null })
    await listMathCandidatePage(
      { status: "in_review", requestId: ID },
      { cursor: ID },
    )
    expect(call(fetch).url).toBe(
      `/api/admin/math/candidates?status=in_review&requestId=${ID}&cursor=${ID}`,
    )

    fetch = stubFetch({ items: [], nextCursor: null })
    await listMathCandidatePage({})
    expect(call(fetch).url).toBe("/api/admin/math/candidates")
  })

  it("reads a candidate without caching and never asks for the raw output", async () => {
    const fetch = stubFetch({})

    await getMathCandidate(ID)

    expect(call(fetch).url).toBe(`/api/admin/math/candidates/${ID}`)
    expect(call(fetch).init?.cache).toBe("no-store")
  })

  it("sends a decision, leaving out an empty note", async () => {
    let fetch = stubFetch({})

    await reviewMathCandidate(ID, "regeneration_requested", "Too easy")
    expect(call(fetch).url).toBe(`/api/admin/math/candidates/${ID}/review`)
    expect(call(fetch).init?.method).toBe("PATCH")
    expect(sentBody(fetch)).toEqual({
      decision: "regeneration_requested",
      reason: "Too easy",
    })

    fetch = stubFetch({})
    await reviewMathCandidate(ID, "approved")
    expect(sentBody(fetch)).toEqual({
      decision: "approved",
    })
  })

  it("imports with the quiz fields", async () => {
    const fetch = stubFetch({ testId: "t", versionId: "v", version: 1 })

    await importMathCandidates({
      candidateIds: [ID],
      title: "Shapes",
      slug: "shapes",
      durationSeconds: 600,
      level: "primary-step-1",
    })

    expect(call(fetch).url).toBe("/api/admin/math/imports")
    expect(sentBody(fetch)).toEqual({
      candidateIds: [ID],
      title: "Shapes",
      slug: "shapes",
      durationSeconds: 600,
      level: "primary-step-1",
    })
  })
})
