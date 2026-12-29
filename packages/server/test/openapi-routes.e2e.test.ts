import "reflect-metadata"
import { readFileSync } from "node:fs"
import { ModulesContainer } from "@nestjs/core"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createTestApp, type TestApp } from "./helpers/app.js"

const PATH_METADATA = "path"
const METHOD_METADATA = "method"
const VERBS = ["get", "post", "put", "delete", "patch"]
// The controllers this phase added or changed. Older admin routes are covered by their own plans.
const OWNED = new Set(["AdminController", "AdminLearnersController", "AdminAssignmentsController", "DraftsController", "AdminMediaController", "MediaUploadController", "MathGenerationController", "ApiTokensController"])
const CHECKED_PREFIXES = ["/admin/learners", "/admin/drafts", "/admin/tests", "/admin/media", "/admin/math", "/admin/versions", "/media-uploads", "/admin/api-tokens"]

const spec = readFileSync(new URL("../../../docs/api/openapi.yaml", import.meta.url), "utf8")

/** `/admin/tests/{testId}/draft` and `/admin/tests/{}/draft` are the same shape. */
const trimSlashes = (part: string) => part.replace(/^\/+|\/+$/gu, "")

const shape = (path: string) => path.replace(/\{[^}]+\}/gu, "{}").replace(/:[A-Za-z]+/gu, "{}")

function specOperations(): Set<string> {
  const ops = new Set<string>()
  let current = ""

  for (const line of spec.split("\n")) {
    const path = /^ {2}(\/[^\s:]*):\s*$/u.exec(line)
    const verb = /^ {4}(get|post|put|delete|patch):\s*$/u.exec(line)

    if (path) {
      current = shape(path[1])
    } else if (verb && current) {
      ops.add(`${verb[1]} ${current}`)
    }
  }

  return ops
}

describe("openapi.yaml covers the routes this phase added", () => {
  let app: TestApp | undefined

  beforeAll(async () => {
    app = await createTestApp()
  })
  afterAll(async () => {
    await app?.close()
  })

  it("documents every route of the owned controllers and nothing a controller does not serve", () => {
    const documented = specOperations()
    const served = new Set<string>()

    for (const module of app!.http.get(ModulesContainer).values()) {
      for (const wrapper of module.controllers.values()) {
        const controller = wrapper.metatype as (new () => object) | null

        if (!controller || !OWNED.has(controller.name)) {
          continue
        }

        const base = String(Reflect.getMetadata(PATH_METADATA, controller) ?? "")
        const prototype = controller.prototype as Record<string, unknown>

        for (const name of Object.getOwnPropertyNames(prototype)) {
          const handler = prototype[name]

          if (typeof handler !== "function" || Reflect.getMetadata(METHOD_METADATA, handler) === undefined) {
            continue
          }

          const verb = VERBS[Reflect.getMetadata(METHOD_METADATA, handler) as number]
          const sub = String(Reflect.getMetadata(PATH_METADATA, handler) ?? "")
          const path = shape(`/${[base, sub].map(trimSlashes).filter(Boolean).join("/")}`)

          served.add(`${verb} ${path}`)
        }
      }
    }

    const missing = [...served].filter((operation) => !documented.has(operation))
    const orphaned = [...documented].filter(
      (operation) =>
        CHECKED_PREFIXES.some((prefix) => operation.split(" ")[1].startsWith(prefix)) && !served.has(operation),
    )

    expect(served.size).toBeGreaterThan(20)
    expect(missing).toEqual([])
    expect(orphaned).toEqual([])
  })
})
