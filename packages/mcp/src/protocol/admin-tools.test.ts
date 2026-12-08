import { readFileSync } from "node:fs"
// Relative import on purpose: @pp/mcp has no workspace dependency on @pp/common,
// so the gateway stays decoupled at run time; only this pin test reads the schema.
import { adminPaginationSchema } from "../../../common/src/admin-contract.js"
import { describe, expect, it } from "vitest"
import { ZodError } from "zod"
import { ADMIN_LIST_LIMIT, adminTools } from "./admin-tools.js"
import { adminWriteTools } from "./admin-write-tools.js"

const UUID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const byName = (name: string) => adminTools.find((tool) => tool.name === name)!

describe("admin tool surface", () => {
  it("is exactly the nine read-only tools, in order", () => {
    expect(adminTools.map((tool) => tool.name)).toEqual([
      "get_admin_overview",
      "list_quizzes",
      "get_quiz",
      "export_quiz",
      "search_questions",
      "list_learners",
      "list_attempts",
      "get_attempt",
      "get_result_rollups",
    ])
  })

  it("marks every tool read-only and none destructive", () => {
    for (const tool of adminTools) {
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(true)
      expect(tool.annotations?.destructiveHint, tool.name).not.toBe(true)
    }
  })

  it("documents exactly the arguments the validator accepts", () => {
    for (const tool of adminTools) {
      expect(
        Object.keys(tool.inputSchema.properties ?? {}).sort(),
        tool.name,
      ).toEqual([...tool.argumentNames].sort())
      expect(tool.inputSchema.additionalProperties, tool.name).toBe(false)
    }
  })

  it("maps each tool to an existing contract path under /admin/", () => {
    const contract = readFileSync(
      new URL("../../../../docs/api/openapi.yaml", import.meta.url),
      "utf8",
    )

    for (const tool of [...adminTools, ...adminWriteTools]) {
      expect(tool.contractPath.startsWith("/admin/"), tool.name).toBe(true)
      expect(contract, tool.name).toContain(`\n  ${tool.contractPath}:\n`)
    }
  })
})

describe("the registry can describe a write", () => {
  it("every read tool still resolves to a GET with the same path", () => {
    for (const tool of adminTools) {
      expect(tool.method, tool.name).toBe("GET")
    }

    const create = adminWriteTools.find((tool) => tool.name === "create_quiz")!

    expect(create.method).toBe("POST")
    expect(create.annotations?.readOnlyHint).toBe(false)
    expect(create.requestFor({ title: " Quiz ", level: null })).toEqual({
      method: "POST",
      path: "/api/admin/tests",
      body: { title: "Quiz", level: null },
    })
    expect(() => create.requestFor({ title: "x", extra: 1 })).toThrow(ZodError)
    expect(byName("get_quiz").requestFor({ testId: UUID })).toEqual({
      method: "GET",
      path: `/api/admin/tests/${UUID}`,
    })
    expect(byName("get_quiz").pathFor({ testId: UUID })).toBe(
      `/api/admin/tests/${UUID}`,
    )
  })
})

describe("list limits equal the API's limits", () => {
  it("pins the gateway range to adminPaginationSchema's limit range", () => {
    const { limit } = adminPaginationSchema.shape

    expect(limit.safeParse(ADMIN_LIST_LIMIT.minimum).success).toBe(true)
    expect(limit.safeParse(ADMIN_LIST_LIMIT.minimum - 1).success).toBe(false)
    expect(limit.safeParse(ADMIN_LIST_LIMIT.maximum).success).toBe(true)
    expect(limit.safeParse(ADMIN_LIST_LIMIT.maximum + 1).success).toBe(false)
  })

  it("advertises that range on every tool that takes a limit", () => {
    const withLimit = adminTools.filter((tool) =>
      tool.argumentNames.includes("limit"),
    )

    expect(withLimit.map((tool) => tool.name)).toEqual([
      "list_quizzes",
      "search_questions",
      "list_learners",
      "list_attempts",
      "get_result_rollups",
    ])
    for (const tool of withLimit) {
      expect(tool.inputSchema.properties?.limit, tool.name).toMatchObject({
        type: "integer",
        minimum: ADMIN_LIST_LIMIT.minimum,
        maximum: ADMIN_LIST_LIMIT.maximum,
      })
      expect(
        () => tool.pathFor({ limit: ADMIN_LIST_LIMIT.maximum + 1 }),
        tool.name,
      ).toThrow(ZodError)
      expect(() => tool.pathFor({ limit: 0 }), tool.name).toThrow(ZodError)
    }
  })
})

describe("tool to endpoint mapping", () => {
  it.each([
    ["get_admin_overview", {}, "/api/admin/overview"],
    ["list_quizzes", {}, "/api/admin/tests"],
    [
      "list_quizzes",
      { limit: 25, cursor: "abc", search: "toefl step", status: "draft" },
      "/api/admin/tests?limit=25&cursor=abc&search=toefl+step&status=draft",
    ],
    ["get_quiz", { testId: UUID }, `/api/admin/tests/${UUID}`],
    ["export_quiz", { testId: UUID }, `/api/admin/tests/${UUID}/export`],
    [
      "export_quiz",
      { testId: UUID, version: 2 },
      `/api/admin/tests/${UUID}/export?version=2`,
    ],
    [
      "search_questions",
      { search: "ünïcode & more" },
      "/api/admin/questions?search=%C3%BCn%C3%AFcode+%26+more",
    ],
    [
      "search_questions",
      { testId: UUID, limit: 5 },
      `/api/admin/questions?testId=${UUID}&limit=5`,
    ],
    [
      "list_learners",
      { search: "tom", limit: 10 },
      "/api/admin/learners?search=tom&limit=10",
    ],
    [
      "list_attempts",
      { testId: UUID, learnerId: UUID, cursor: "c" },
      `/api/admin/results?testId=${UUID}&learnerId=${UUID}&cursor=c`,
    ],
    ["get_attempt", { attemptId: UUID }, `/api/admin/results/attempts/${UUID}`],
    [
      "get_result_rollups",
      { testId: UUID, limit: 3 },
      `/api/admin/results/rollups?testId=${UUID}&limit=3`,
    ],
  ])("%s %j -> %s", (name, args, path) => {
    expect(byName(name).pathFor(args)).toBe(path)
  })

  it.each([
    ["get_quiz", { testId: "../me" }],
    ["get_quiz", { testId: `${UUID}/export` }],
    ["get_quiz", { testId: `${UUID}?x=1` }],
    ["get_attempt", { attemptId: "not-a-uuid" }],
    ["export_quiz", { testId: UUID, version: 0 }],
    ["export_quiz", { testId: UUID, version: 1.5 }],
    ["list_quizzes", { status: "deleted" }],
    ["list_quizzes", { search: "x".repeat(201) }],
    ["list_quizzes", { path: "/api/me" }],
    ["get_admin_overview", { testId: UUID }],
  ])("refuses %s with %j before building any path", (name, args) => {
    expect(() => byName(name).pathFor(args)).toThrow(ZodError)
  })
})
