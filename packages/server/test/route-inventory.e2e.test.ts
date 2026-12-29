import "reflect-metadata"
import { ModulesContainer } from "@nestjs/core"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PUBLIC_ROUTE } from "../src/auth/public-route.decorator.js"
import { apiTokenFor } from "./helpers/api-token.js"
import { createTestApp, type TestApp } from "./helpers/app.js"

// Nest's own metadata keys (`@nestjs/common/constants`): the route verb, its
// path, and the guard list set by @UseGuards.
const GUARDS_METADATA = "__guards__"
const PATH_METADATA = "path"
const METHOD_METADATA = "method"

type Decision = "student" | "admin" | "admin-web" | "public" | "upload" | "none"

const ROLE_GUARDS = ["StudentGuard", "AdminGuard", "AdminWebGuard"]
// The guard that authenticates, per role. Only `AdminCredentialGuard` knows API tokens.
const AUTHENTICATOR: Partial<Record<Decision, string>> = {
  student: "JwksGuard",
  "admin-web": "JwksGuard",
  admin: "AdminCredentialGuard",
}

interface RouteDecision {
  route: string
  decision: Decision
  guards: string[]
}

function joinPath(...parts: Array<string | string[] | undefined>): string {
  return parts
    .map((part) => (Array.isArray(part) ? part[0] : part) ?? "")
    .map((part) => part.replace(/^\/+|\/+$/g, ""))
    .filter((part) => part.length > 0)
    .join("/")
}

function guardNames(target: object): string[] {
  const guards = (Reflect.getMetadata(GUARDS_METADATA, target) ?? []) as Array<{
    name: string
  }>

  return guards.map((guard) => guard.name)
}

function decide(guards: string[], isPublic: boolean): Decision {
  if (guards.includes("UploadTicketGuard")) {
    return "upload"
  }

  if (guards.includes("AdminWebGuard")) {
    return "admin-web"
  }

  if (guards.includes("AdminGuard")) {
    return "admin"
  }

  if (guards.includes("StudentGuard")) {
    return "student"
  }

  return isPublic ? "public" : "none"
}

function inventory(app: TestApp): RouteDecision[] {
  const routes: RouteDecision[] = []

  for (const module of app.http.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype as (new () => object) | null

      if (!controller) {
        continue
      }

      const base = Reflect.getMetadata(PATH_METADATA, controller) as
        | string
        | string[]
        | undefined
      const prototype = controller.prototype as Record<string, unknown>

      for (const name of Object.getOwnPropertyNames(prototype)) {
        const handler = prototype[name]

        if (
          name === "constructor" ||
          typeof handler !== "function" ||
          Reflect.getMetadata(METHOD_METADATA, handler) === undefined
        ) {
          continue
        }

        const verb = Reflect.getMetadata(METHOD_METADATA, handler) as number
        const sub = Reflect.getMetadata(PATH_METADATA, handler) as
          | string
          | string[]
          | undefined
        const guards = [...guardNames(controller), ...guardNames(handler)]
        const isPublic =
          Reflect.getMetadata(PUBLIC_ROUTE, controller) !== undefined ||
          Reflect.getMetadata(PUBLIC_ROUTE, handler) !== undefined

        routes.push({
          route: `${["GET", "POST", "PUT", "DELETE", "PATCH"][verb] ?? verb} ${joinPath(base, sub)}`,
          decision: decide(guards, isPublic),
          guards,
        })
      }
    }
  }

  return routes
}

describe("route inventory", () => {
  let app: TestApp | undefined = undefined

  beforeAll(async () => {
    app = await createTestApp()
  })
  afterAll(async () => {
    await app?.close()
  })

  it("finds the whole route table, so an empty enumeration cannot pass", () => {
    expect(inventory(app!).length).toBeGreaterThan(30)
  })

  it("gives every route a guard decision", () => {
    const undecided = inventory(app!)
      .filter((route) => route.decision === "none")
      .map((route) => route.route)

    expect(undecided).toEqual([])
  })

  it("puts exactly one role guard on a guarded route, behind its authenticator", () => {
    for (const route of inventory(app!).filter(
      (r) => r.decision !== "public" && r.decision !== "upload",
    )) {
      const roleGuards = route.guards.filter((name) =>
        ROLE_GUARDS.includes(name),
      )

      expect(roleGuards, route.route).toHaveLength(1)
      expect(route.guards, route.route).toEqual([
        AUTHENTICATOR[route.decision],
        roleGuards[0],
      ])
    }
  })

  it("decides every /admin route as admin, except managing the API tokens themselves", () => {
    const admin = inventory(app!).filter((r) =>
      r.route.split(" ")[1].startsWith("admin"),
    )

    for (const route of admin) {
      expect(route.decision, route.route).toBe(
        route.route.includes("admin/api-tokens") ? "admin-web" : "admin",
      )
    }
    expect(
      admin
        .filter((r) => r.decision === "admin-web")
        .map((r) => r.route)
        .sort(),
    ).toEqual([
      "DELETE admin/api-tokens/:id",
      "GET admin/api-tokens",
      "POST admin/api-tokens",
    ])
  })

  it("admits a live API token on admin routes and on no other guarded route", async () => {
    const { token } = await apiTokenFor(app!, "inventory-admin")
    const guarded = inventory(app!).filter((r) => r.decision !== "public")

    for (const { route, decision } of guarded) {
      const [verb, path] = route.split(" ")
      const url = `${path === "health" ? "" : "/api"}/${path.replace(/:[A-Za-z]+/g, "00000000-0000-4000-8000-000000000000")}`
      const method = verb.toLowerCase() as
        | "get"
        | "post"
        | "put"
        | "delete"
        | "patch"
      const client = request(app!.http.getHttpServer() as App)
      const res = await client[method](url).set(
        "Authorization",
        `Bearer ${token}`,
      )

      if (decision === "admin") {
        expect([401, 403], route).not.toContain(res.status)
      } else {
        expect(res.status, route).toBe(401)
      }
    }
  })

  it("lists exactly the deliberately public routes", () => {
    expect(
      inventory(app!)
        .filter((route) => route.decision === "public")
        .map((route) => route.route)
        .sort(),
    ).toEqual(["GET health", "GET media/:filename"])
  })

  it("lists the one route authenticated by an upload ticket, which has no JwksGuard", () => {
    const upload = inventory(app!).filter(
      (route) => route.decision === "upload",
    )

    expect(upload.map((route) => route.route)).toEqual(["POST media-uploads"])
    expect(upload[0].guards).toEqual(["UploadTicketGuard"])
  })
})
