import request from "supertest"
import type { App } from "supertest/types.js"
import type { TestApp } from "./app.js"

/** A personal API token for `sub`, made the way the admin web makes one. */
export async function apiTokenFor(
  app: TestApp,
  sub: string,
): Promise<{ id: string; token: string }> {
  const jwt = await app.mint({
    sub,
    email: `${sub}@example.com`,
    isAdmin: true,
    clientId: "quiz-admin-web",
  })
  const res = await request(app.http.getHttpServer() as App)
    .post("/api/admin/api-tokens")
    .set("Authorization", `Bearer ${jwt}`)
    .send({ name: "test token" })

  if (res.status !== 201) {
    throw new Error(`could not create an API token: ${res.status}`)
  }

  return res.body as { id: string; token: string }
}
