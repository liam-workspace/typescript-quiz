import { readFileSync } from "node:fs"
import { describe, expect, it, vi } from "vitest"
import { ZodError } from "zod"
import { adminPaginationSchema } from "../../../common/src/admin-contract.js"
import {
  slugSchema,
  slugify as commonSlugify,
} from "../../../common/src/draft-contract.js"
import { ApiError } from "../api/client.js"
import { ADMIN_LIST_LIMIT, adminTools } from "./admin-tools.js"
import { adminWriteTools } from "./admin-write-tools.js"
import { learnerTools } from "./learner-tools.js"
import { mathTools, slugify } from "./math-tools.js"
import { allTools, buildMcpServer } from "./mcp-server.js"

const UUID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const OTHER = "9b2f8c3e-1d4a-4c6b-8e7f-2a5d6c7b8e90"
const byName = (name: string) => mathTools.find((tool) => tool.name === name)!
const contract = readFileSync(
  new URL("../../../../docs/api/openapi.yaml", import.meta.url),
  "utf8",
)

function documented(contractPath: string, method: string): boolean {
  const start = contract.indexOf(`\n  ${contractPath}:\n`)

  if (start === -1) {
    return false
  }

  const rest = contract.slice(start + 1)
  const end = rest.slice(1).search(/\n {2}\/\S*:\n|\ncomponents:/u)
  const block = end === -1 ? rest : rest.slice(0, end + 1)

  return block.includes(`\n    ${method.toLowerCase()}:\n`)
}

describe("math tool surface", () => {
  it("is exactly the six tools, in order, appended last to allTools", () => {
    expect(mathTools.map((tool) => tool.name)).toEqual([
      "request_math_questions",
      "list_math_requests",
      "list_math_candidates",
      "get_math_candidate",
      "review_math_candidate",
      "import_math_candidates",
    ])
    expect(allTools).toEqual([
      ...adminTools,
      ...adminWriteTools,
      ...learnerTools,
      ...mathTools,
    ])
    expect(new Set(allTools.map((t) => t.name)).size).toBe(allTools.length)
  })

  it("marks only the review as destructive and only the reads as read-only", () => {
    const hints = Object.fromEntries(
      mathTools.map((t) => [
        t.name,
        [t.annotations?.readOnlyHint, t.annotations?.destructiveHint],
      ]),
    )

    expect(hints).toEqual({
      request_math_questions: [false, false],
      list_math_requests: [true, undefined],
      list_math_candidates: [true, undefined],
      get_math_candidate: [true, undefined],
      review_math_candidate: [false, true],
      import_math_candidates: [false, false],
    })
  })

  it("tells Claude to review only when the admin asks", () => {
    expect(byName("review_math_candidate").description).toMatch(
      /only when the admin (has )?asks?/iu,
    )
  })

  it("documents exactly the arguments the validator accepts", () => {
    for (const tool of mathTools) {
      expect(
        Object.keys(tool.inputSchema.properties ?? {}).sort(),
        tool.name,
      ).toEqual([...tool.argumentNames].sort())
      expect(tool.inputSchema.additionalProperties, tool.name).toBe(false)
    }
  })

  it("maps every tool to a documented operation, and its sample arguments are valid", () => {
    for (const tool of mathTools) {
      expect(
        documented(tool.contractPath, tool.method),
        `${tool.name} ${tool.method} ${tool.contractPath}`,
      ).toBe(true)
      expect(() => tool.requestFor(tool.sampleArguments), tool.name).not.toThrow()
      expect(tool.requestFor(tool.sampleArguments).method).toBe(tool.method)
    }
  })

  it("never advertises an actor or identity field", () => {
    for (const tool of mathTools) {
      expect(
        tool.argumentNames.some((n) => /actor|subject|sub$/iu.test(n)),
        tool.name,
      ).toBe(false)
    }
  })
})

describe("limits equal the API's limits", () => {
  it("pins the gateway range to adminPaginationSchema", () => {
    const { limit } = adminPaginationSchema.shape

    expect(limit.safeParse(ADMIN_LIST_LIMIT.minimum).success).toBe(true)
    expect(limit.safeParse(ADMIN_LIST_LIMIT.minimum - 1).success).toBe(false)
    expect(limit.safeParse(ADMIN_LIST_LIMIT.maximum).success).toBe(true)
    expect(limit.safeParse(ADMIN_LIST_LIMIT.maximum + 1).success).toBe(false)
  })

  it.each(["list_math_requests", "list_math_candidates"])(
    "%s advertises and enforces it",
    (name) => {
      expect(byName(name).inputSchema.properties?.limit).toMatchObject({
        type: "integer",
        minimum: ADMIN_LIST_LIMIT.minimum,
        maximum: ADMIN_LIST_LIMIT.maximum,
      })
      expect(() => byName(name).requestFor({ limit: 101 })).toThrow(ZodError)
      expect(() => byName(name).requestFor({ limit: 0 })).toThrow(ZodError)
    },
  )

  it("import limits equal the server's: 100 candidates, 200-character title, 86,400 seconds", () => {
    const ids = Array.from({ length: 101 }, (_, i) =>
      `3f2504e0-4f89-41d3-9a0c-${String(i).padStart(12, "0")}`,
    )
    const call = (over: Record<string, unknown>) =>
      byName("import_math_candidates").requestFor({
        candidateIds: [UUID],
        title: "T",
        durationSeconds: 60,
        ...over,
      })

    expect(() => call({ candidateIds: ids.slice(0, 100) })).not.toThrow()
    expect(() => call({ candidateIds: ids })).toThrow(ZodError)
    expect(() => call({ title: "x".repeat(200) })).not.toThrow()
    expect(() => call({ title: "x".repeat(201) })).toThrow(ZodError)
    expect(() => call({ durationSeconds: 86_400 })).not.toThrow()
    expect(() => call({ durationSeconds: 86_401 })).toThrow(ZodError)
    expect(() => call({ durationSeconds: 0 })).toThrow(ZodError)
    expect(() => call({ durationSeconds: 1.5 })).toThrow(ZodError)
  })
})

describe("tool to endpoint mapping", () => {
  const brief = {
    level: "primary-step-1",
    objectiveTags: ["area"],
    language: "en",
    difficulty: "introductory",
  }

  it.each([
    [
      "request_math_questions",
      { templateCode: "rectangle-area-v1", count: 5, level: "primary-step-1", objectiveTags: ["area"] },
      { method: "POST", path: "/api/admin/math/generation-requests", body: { templateCode: "rectangle-area-v1", count: 5, curriculumBrief: { ...brief, solutionPolicy: "after_test" } } },
    ],
    [
      "request_math_questions",
      { templateCode: "triangle-third-angle-v1", count: 20, level: "primary-step-1", objectiveTags: ["angles", "shapes:triangles"], solutionPolicy: "hidden" },
      { method: "POST", path: "/api/admin/math/generation-requests", body: { templateCode: "triangle-third-angle-v1", count: 20, curriculumBrief: { ...brief, objectiveTags: ["angles", "shapes:triangles"], solutionPolicy: "hidden" } } },
    ],
    ["list_math_requests", {}, { method: "GET", path: "/api/admin/math/generation-requests" }],
    ["list_math_requests", { limit: 10, cursor: UUID }, { method: "GET", path: `/api/admin/math/generation-requests?limit=10&cursor=${UUID}` }],
    ["list_math_candidates", { status: "in_review", limit: 5 }, { method: "GET", path: "/api/admin/math/candidates?status=in_review&limit=5" }],
    ["list_math_candidates", { requestId: UUID, unimported: true }, { method: "GET", path: `/api/admin/math/candidates?requestId=${UUID}&unimported=true` }],
    ["list_math_candidates", { unimported: false }, { method: "GET", path: "/api/admin/math/candidates" }],
    ["get_math_candidate", { candidateId: UUID }, { method: "GET", path: `/api/admin/math/candidates/${UUID}` }],
    ["review_math_candidate", { candidateId: UUID, decision: "regeneration_requested", reason: "Too easy" }, { method: "PATCH", path: `/api/admin/math/candidates/${UUID}/review`, body: { decision: "regeneration_requested", reason: "Too easy" } }],
    ["review_math_candidate", { candidateId: UUID, decision: "approved" }, { method: "PATCH", path: `/api/admin/math/candidates/${UUID}/review`, body: { decision: "approved" } }],
    [
      "import_math_candidates",
      { candidateIds: [UUID, OTHER], title: "Shape Practice!", durationSeconds: 600, level: "primary-step-1" },
      { method: "POST", path: "/api/admin/math/imports", body: { candidateIds: [UUID, OTHER], title: "Shape Practice!", slug: "shape-practice", durationSeconds: 600, level: "primary-step-1" } },
    ],
    [
      "import_math_candidates",
      { candidateIds: [UUID], title: "Fractions", slug: "fractions-1", durationSeconds: 60 },
      { method: "POST", path: "/api/admin/math/imports", body: { candidateIds: [UUID], title: "Fractions", slug: "fractions-1", durationSeconds: 60 } },
    ],
  ])("%s %j", (name, args, expected) => {
    expect(byName(name).requestFor(args)).toEqual(expected)
  })

  it("derives a slug the server accepts, identical to the shared slugify", () => {
    expect(slugify("  Shape   Practice! ")).toBe("shape-practice")
    expect(slugify("Ünïcode & 3 more")).toBe("unicode-3-more")
    expect(slugify("x".repeat(200))).toHaveLength(80)
    expect(slugify("!!!")).toBe("")

    for (const title of ["Ünïcode & 3 more", "  A--B  ", "ab ".repeat(40), "Café Ⅷ"]) {
      expect(slugify(title)).toBe(commonSlugify(title))
      expect(slugSchema.safeParse(slugify(title)).success).toBe(true)
    }
  })
})

describe("arguments are refused before any path or body is built", () => {
  const ok = { templateCode: "rectangle-area-v1", count: 1, level: "primary-step-1", objectiveTags: ["a"] }
  const imp = { candidateIds: [UUID], title: "T", durationSeconds: 300 }

  it.each([
    ["get_math_candidate", { candidateId: "../me" }],
    ["get_math_candidate", { candidateId: `${UUID}/review` }],
    ["get_math_candidate", { candidateId: `${UUID}?includeAudit=true` }],
    ["get_math_candidate", { candidateId: UUID, includeAudit: true }],
    ["review_math_candidate", { candidateId: "../x", decision: "approved" }],
    ["review_math_candidate", { candidateId: UUID, decision: "deleted" }],
    ["review_math_candidate", { candidateId: UUID, decision: "approved", reason: "" }],
    ["review_math_candidate", { candidateId: UUID, decision: "approved", reason: "x".repeat(2001) }],
    ["review_math_candidate", { candidateId: UUID, decision: "approved", reason: "a\0b" }],
    ["review_math_candidate", { candidateId: UUID, decision: "approved", actor: "me" }],
    ["request_math_questions", { ...ok, templateCode: "circle-area-v1" }],
    ["request_math_questions", { ...ok, count: 21 }],
    ["request_math_questions", { ...ok, count: 0 }],
    ["request_math_questions", { ...ok, objectiveTags: [] }],
    ["request_math_questions", { ...ok, objectiveTags: ["Has Space"] }],
    ["request_math_questions", { ...ok, replacesCandidateId: UUID }],
    ["list_math_candidates", { status: "done" }],
    ["list_math_candidates", { requestId: "nope" }],
    ["list_math_candidates", { path: "/api/me" }],
    ["list_math_requests", { cursor: "a&b=c" }],
    ["import_math_candidates", { ...imp, candidateIds: [] }],
    ["import_math_candidates", { ...imp, candidateIds: [UUID, UUID] }],
    ["import_math_candidates", { ...imp, candidateIds: [UUID, UUID.toUpperCase()] }],
    ["import_math_candidates", { ...imp, candidateIds: ["../x"] }],
    ["import_math_candidates", { ...imp, title: "   " }],
    ["import_math_candidates", { ...imp, title: "!!!" }],
    ["import_math_candidates", { ...imp, slug: "../x" }],
    ["import_math_candidates", { ...imp, slug: "a--b" }],
    ["import_math_candidates", { ...imp, actor: "me" }],
  ])("%s %j", (name, args) => {
    expect(() => byName(name).requestFor(args)).toThrow(ZodError)
  })

  it("accepts a title without letters when a slug is given", () => {
    expect(
      byName("import_math_candidates").requestFor({ ...imp, title: "!!!", slug: "ok" }),
    ).toMatchObject({ body: { slug: "ok" } })
  })
})

describe("API problems reach Claude through the real server", () => {
  async function callWith(error: unknown, name: string, args: unknown) {
    const { Client } = await import("@modelcontextprotocol/sdk/client/index.js")
    const { InMemoryTransport } = await import(
      "@modelcontextprotocol/sdk/inMemory.js"
    )
    const send = vi.fn().mockRejectedValue(error)
    const server = buildMcpServer({
      api: { get: vi.fn().mockRejectedValue(error), send },
      onChallenge: vi.fn(),
    })
    const client = new Client({ name: "test", version: "1.0.0" })
    const [a, b] = InMemoryTransport.createLinkedPair()

    await Promise.all([server.connect(b), client.connect(a)])

    const result = (await client.callTool({ name, arguments: args as never })) as {
      isError?: boolean
      content: Array<{ text: string }>
    }

    return { result, send }
  }

  it.each([
    ["the transition conflict", 409, "invalid_candidate_transition", "review_math_candidate", { candidateId: UUID, decision: "approved" }],
    ["a quiz that exists", 409, "quiz_exists", "import_math_candidates", { candidateIds: [UUID], title: "T", durationSeconds: 60 }],
    ["an unavailable selection", 409, "invalid_candidate_selection", "import_math_candidates", { candidateIds: [UUID], title: "T", durationSeconds: 60 }],
    ["an unknown candidate", 404, "math_candidate_not_found", "get_math_candidate", { candidateId: UUID }],
  ])("keeps %s as a tool error with its type", async (...row) => {
    const [, status, type, name, args] = row
    const problem = { type, title: `Title of ${type}` }
    const { result } = await callWith(new ApiError(status, problem), name, args)

    expect(result.isError).toBe(true)
    expect(JSON.parse(result.content[0].text)).toEqual({
      error: { status, ...problem },
    })
  })

  it("sends writes through send(), with the exact request and no actor", async () => {
    const { result, send } = await callWith(
      new ApiError(409, { type: "quiz_exists", title: "x" }),
      "import_math_candidates",
      { candidateIds: [UUID], title: "Shapes", durationSeconds: 60 },
    )

    expect(result.isError).toBe(true)
    expect(send).toHaveBeenCalledWith({
      method: "POST",
      path: "/api/admin/math/imports",
      body: { candidateIds: [UUID], title: "Shapes", slug: "shapes", durationSeconds: 60 },
    })
  })
})
