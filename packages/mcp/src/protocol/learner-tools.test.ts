import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { ZodError } from "zod"
import { adminTools } from "./admin-tools.js"
import { adminWriteTools } from "./admin-write-tools.js"
import { learnerTools } from "./learner-tools.js"
import { mathTools } from "./math-tools.js"
import { allTools } from "./mcp-server.js"

const L = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const T = "9b2f8f36-1c1f-4f6b-8d0e-5f2f7a1a1a11"
const tool = (name: string) => learnerTools.find((t) => t.name === name)!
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

describe("learner tool surface", () => {
  it("is exactly the six tools, appended after the admin and write tools", () => {
    expect(learnerTools.map((t) => t.name)).toEqual([
      "get_learner",
      "update_learner",
      "set_quiz_visibility",
      "list_assignments",
      "assign_quiz",
      "unassign_quiz",
    ])
    expect(allTools.slice(0, -mathTools.length)).toEqual([
      ...adminTools,
      ...adminWriteTools,
      ...learnerTools,
    ])
    expect(new Set(allTools.map((t) => t.name)).size).toBe(allTools.length)
  })

  it("declares read-only or destructive correctly: unassign, update_learner (it can pause) and set_quiz_visibility (narrowing hides a quiz) are destructive", () => {
    const flags = Object.fromEntries(
      learnerTools.map((t) => [
        t.name,
        [
          t.annotations?.readOnlyHint === true,
          t.annotations?.destructiveHint === true,
          t.annotations?.idempotentHint === true,
        ],
      ]),
    )

    expect(flags).toEqual({
      get_learner: [true, false, true],
      update_learner: [false, true, false],
      set_quiz_visibility: [false, true, true],
      list_assignments: [true, false, true],
      assign_quiz: [false, false, true],
      unassign_quiz: [false, true, false],
    })
  })

  it("documents exactly the arguments the validator accepts", () => {
    for (const t of learnerTools) {
      expect(
        Object.keys(t.inputSchema.properties ?? {}).sort(),
        t.name,
      ).toEqual([...t.argumentNames].sort())
      expect(t.inputSchema.additionalProperties, t.name).toBe(false)
    }
  })

  it("maps every tool to a documented operation in the contract", () => {
    for (const t of learnerTools) {
      expect(
        documented(t.contractPath, t.method),
        `${t.name} ${t.method} ${t.contractPath}`,
      ).toBe(true)
    }
  })

  it("every tool's sample arguments are valid", () => {
    for (const t of learnerTools) {
      expect(() => t.requestFor(t.sampleArguments), t.name).not.toThrow()
    }
  })

  it("never sends an actor, a subject claim or any identity field in a body", () => {
    for (const t of learnerTools) {
      expect(
        t.argumentNames.some((n) => /actor|subject|sub$/iu.test(n)),
        t.name,
      ).toBe(false)
    }
    expect(() =>
      tool("update_learner").requestFor({
        learnerId: L,
        disabled: true,
        actor: "x",
      }),
    ).toThrow(ZodError)
  })
})

describe("tool to request mapping", () => {
  it.each([
    [
      "get_learner",
      { learnerId: L },
      { method: "GET", path: `/api/admin/learners/${L}` },
    ],
    [
      "update_learner",
      { learnerId: L, disabled: true },
      {
        method: "PATCH",
        path: `/api/admin/learners/${L}`,
        body: { disabled: true },
      },
    ],
    [
      "update_learner",
      { learnerId: L, displayName: "  Mia ", level: null },
      {
        method: "PATCH",
        path: `/api/admin/learners/${L}`,
        body: { displayName: "Mia", level: null },
      },
    ],
    [
      "set_quiz_visibility",
      { testId: T, visibility: "assigned" },
      {
        method: "PUT",
        path: `/api/admin/tests/${T}/visibility`,
        body: { visibility: "assigned" },
      },
    ],
    [
      "list_assignments",
      { testId: T },
      { method: "GET", path: `/api/admin/tests/${T}/assignments` },
    ],
    [
      "assign_quiz",
      { testId: T, learnerId: L, dueDate: "2026-12-10" },
      {
        method: "PUT",
        path: `/api/admin/tests/${T}/assignments/${L}`,
        body: { dueDate: "2026-12-10" },
      },
    ],
    [
      "assign_quiz",
      { testId: T, learnerId: L, dueDate: null },
      {
        method: "PUT",
        path: `/api/admin/tests/${T}/assignments/${L}`,
        body: { dueDate: null },
      },
    ],
    [
      "unassign_quiz",
      { testId: T, learnerId: L },
      { method: "DELETE", path: `/api/admin/tests/${T}/assignments/${L}` },
    ],
  ])("%s %j", (name, args, call) => {
    expect(tool(name).requestFor(args)).toEqual(call)
  })

  it.each([
    ["get_learner", { learnerId: "../me" }],
    ["get_learner", { learnerId: `${L}/x` }],
    ["get_learner", { learnerId: L, path: "/api/me" }],
    ["update_learner", { learnerId: L }],
    ["update_learner", { learnerId: L, level: "step-3" }],
    ["update_learner", { learnerId: L, disabled: "yes" }],
    ["update_learner", { learnerId: L, displayName: "   " }],
    ["update_learner", { learnerId: L, displayName: "a\u0000b" }],
    ["update_learner", { learnerId: L, displayName: "a\ud800b" }],
    ["set_quiz_visibility", { testId: T, visibility: "hidden" }],
    ["assign_quiz", { testId: T, learnerId: L }],
    ["assign_quiz", { testId: T, learnerId: L, dueDate: undefined }],
    ["assign_quiz", { testId: T, learnerId: L, dueDate: "2026-02-30" }],
    [
      "assign_quiz",
      { testId: T, learnerId: L, dueDate: "2026-12-10T10:00:00Z" },
    ],
    ["assign_quiz", { testId: T, learnerId: L, dueDate: "1999-12-31" }],
    ["assign_quiz", { testId: T, learnerId: L, dueDate: "2101-01-01" }],
    ["assign_quiz", { testId: "not-a-uuid", learnerId: L }],
    ["unassign_quiz", { testId: T }],
  ])("refuses %s with %j before building any request", (name, args) => {
    expect(() => tool(name).requestFor(args)).toThrow(ZodError)
  })

  it("requires dueDate on assign_quiz in the advertised schema", () => {
    expect(tool("assign_quiz").inputSchema.required).toEqual([
      "testId",
      "learnerId",
      "dueDate",
    ])
  })

  it("accepts the due date range's edges", () => {
    for (const dueDate of ["2000-01-01", "2100-12-31"]) {
      expect(() =>
        tool("assign_quiz").requestFor({ testId: T, learnerId: L, dueDate }),
      ).not.toThrow()
    }
  })
})
