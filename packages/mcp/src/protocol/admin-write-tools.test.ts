import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { ZodError } from "zod"
import { adminWriteTools } from "./admin-write-tools.js"

const V = "3f2504e0-4f89-41d3-9a0c-0305e82c3301"
const T = "9b2d1f4e-7a53-4c18-8e60-5d1b3a7c2f90"
const byName = (name: string) => adminWriteTools.find((tool) => tool.name === name)!
const spec = readFileSync(new URL("../../../../docs/api/openapi.yaml", import.meta.url), "utf8")

/** The operation `method` exists under `contractPath` in the contract. */
function documented(contractPath: string, method: string): boolean {
  const start = spec.indexOf(`\n  ${contractPath}:\n`)

  if (start === -1) {
    return false
  }

  const rest = spec.slice(start + 1)
  const end = rest.slice(1).search(/\n {2}\/\S*:\n|\ncomponents:/u)
  const block = end === -1 ? rest : rest.slice(0, end + 1)

  return block.includes(`\n    ${method.toLowerCase()}:\n`)
}

describe("lifecycle tools", () => {
  it("maps each tool to its endpoint, method and body", () => {
    const cases: Array<[string, Record<string, unknown>, unknown]> = [
      ["create_quiz", { title: "Quiz", level: "primary-step-1" }, { method: "POST", path: "/api/admin/tests", body: { title: "Quiz", level: "primary-step-1" } }],
      ["update_draft", { versionId: V, revision: 3, title: "New" }, { method: "PATCH", path: `/api/admin/drafts/${V}`, body: { revision: 3, title: "New" } }],
      ["revise_quiz", { testId: T }, { method: "POST", path: `/api/admin/tests/${T}/draft` }],
      ["delete_draft", { testId: T, revision: 4 }, { method: "DELETE", path: `/api/admin/tests/${T}/draft?revision=4` }],
      ["delete_quiz", { testId: T }, { method: "DELETE", path: `/api/admin/tests/${T}` }],
      ["archive_quiz", { testId: T }, { method: "PUT", path: `/api/admin/tests/${T}/archive` }],
      ["unarchive_quiz", { testId: T }, { method: "DELETE", path: `/api/admin/tests/${T}/archive` }],
      ["import_quiz", { document: { title: "A", slug: "a", sections: [] } }, { method: "POST", path: "/api/admin/tests/import", body: { title: "A", slug: "a", sections: [] } }],
      ["validate_draft", { versionId: V }, { method: "GET", path: `/api/admin/drafts/${V}/validation` }],
      ["publish_quiz", { testId: T, revision: 5 }, { method: "POST", path: `/api/admin/tests/${T}/publish`, body: { revision: 5 } }],
    ]

    for (const [name, args, call] of cases) {
      expect(byName(name).requestFor(args), name).toEqual(call)
    }
  })

  it("destructive tools are exactly publish, delete and archive; reads are read-only", () => {
    const destructive = adminWriteTools.filter((t) => t.annotations?.destructiveHint === true).map((t) => t.name)

    expect(destructive.sort()).toEqual(["archive_quiz", "delete_draft", "delete_quiz", "publish_quiz"].sort())
    for (const name of ["get_version", "validate_draft"]) {
      expect(byName(name).annotations?.readOnlyHint, name).toBe(true)
    }
    for (const name of ["create_quiz", "update_draft", "revise_quiz", "unarchive_quiz", "import_quiz"]) {
      expect(byName(name).annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    }
  })

  it("states idempotency: reads, archive and unarchive are idempotent, the rest are not", () => {
    const idempotent = adminWriteTools.filter((t) => t.annotations?.idempotentHint === true).map((t) => t.name)

    expect(idempotent.sort()).toEqual(["archive_quiz", "get_version", "unarchive_quiz", "validate_draft"])
  })

  it("documents exactly the arguments the validator accepts, and nothing else", () => {
    for (const tool of adminWriteTools) {
      expect(Object.keys(tool.inputSchema.properties ?? {}).sort(), tool.name).toEqual([...tool.argumentNames].sort())
      expect(tool.inputSchema.additionalProperties, tool.name).toBe(false)
    }
  })

  it("every tool cites a documented operation: the path exists and has that method", () => {
    for (const tool of adminWriteTools) {
      expect(tool.contractPath.startsWith("/admin/"), tool.name).toBe(true)
      expect(documented(tool.contractPath, tool.method), `${tool.name} ${tool.method} ${tool.contractPath}`).toBe(true)
    }
  })

  it.each([
    ["update_draft", { versionId: V, title: "no revision" }],
    ["update_draft", { versionId: V, revision: 1 }],
    ["update_draft", { versionId: "../me", revision: 1, title: "x" }],
    ["update_draft", { versionId: V, revision: 0, title: "x" }],
    ["update_draft", { versionId: V, revision: 1, title: "x", path: "/api/me" }],
    ["delete_draft", { testId: T }],
    ["delete_draft", { testId: `${T}/draft`, revision: 1 }],
    ["delete_quiz", { testId: `${T}?x=1` }],
    ["publish_quiz", { testId: T }],
    ["publish_quiz", { testId: T, revision: 1.5 }],
    ["create_quiz", { title: "" }],
    ["create_quiz", { title: "x", slug: "Bad Slug" }],
    ["import_quiz", { document: "text" }],
    ["import_quiz", {}],
    ["validate_draft", { versionId: `${V}%2f..` }],
  ])("refuses %s %j before building a request", (name, args) => {
    expect(() => byName(name).requestFor(args)).toThrow(ZodError)
  })
})
