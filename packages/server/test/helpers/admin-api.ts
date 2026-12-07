import request from "supertest"
import type { App } from "supertest/types.js"
import type { TestApp } from "./app.js"

export const MCP_CLIENT = "quiz-admin-mcp"

export async function adminApi(app: TestApp, sub = "oidc|admin-e2e", clientId = MCP_CLIENT) {
  const token = await app.mint({ sub, email: "admin@example.com", isAdmin: true, clientId })
  const http = () => app.http.getHttpServer() as App
  const auth = (req: request.Test) => req.set("Authorization", `Bearer ${token}`)

  return {
    token,
    sub,
    clientId,
    get: (path: string) => auth(request(http()).get(`/api/admin${path}`)),
    post: (path: string) => auth(request(http()).post(`/api/admin${path}`)),
    put: (path: string) => auth(request(http()).put(`/api/admin${path}`)),
    patch: (path: string) => auth(request(http()).patch(`/api/admin${path}`)),
    del: (path: string) => auth(request(http()).delete(`/api/admin${path}`)),
  }
}

export type AdminApi = Awaited<ReturnType<typeof adminApi>>
