import { testDocumentSchema } from "@pp/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { adminApi, type AdminApi } from "./helpers/admin-api.js"
import { createTestApp, type TestApp } from "./helpers/app.js"
import { provisionStudent } from "./helpers/write-fixture.js"

const testIdOf = (res: { body: unknown }): { testId: string } =>
  res.body as { testId: string }
const idOf = (res: { body: unknown }): { id: string } =>
  res.body as { id: string }
const typeOf = (res: { body: unknown }): { type: string } =>
  res.body as { type: string }
const detailOf = (res: { body: unknown }): { inProgressAttemptId: string } =>
  res.body as { inProgressAttemptId: string }
const listOf = (res: { body: unknown }): { tests: Array<{ slug: string }> } =>
  res.body as { tests: Array<{ slug: string }> }

describe("an archived quiz, seen by a learner", () => {
  let app: TestApp | undefined
  let a: AdminApi | undefined

  beforeAll(async () => {
    app = await createTestApp()
    a = await adminApi(app)
  })
  afterAll(async () => {
    await app?.close()
  })

  it("leaves the library, takes no new attempt, and lets a started attempt carry on", async () => {
    const slug = "archive-visible"
    const imported = testIdOf(
      await a!
        .post("/tests/import")
        .send(
          testDocumentSchema.parse({
            title: "Archive me",
            slug,
            durationSeconds: 60,
            sections: [
              {
                title: "R",
                type: "reading",
                durationSeconds: 60,
                navigation: "free",
                allowAnswerChange: true,
                playback: null,
                groups: [
                  {
                    questions: [
                      {
                        questionKey: "q1",
                        prompt: "Q?",
                        type: "single_choice",
                        points: 1,
                        choices: [
                          { label: "y", isCorrect: true },
                          { label: "n", isCorrect: false },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          }),
        )
        .expect(201),
    )

    await a!.post(`/tests/${imported.testId}/publish`).send({ revision: 1 }).expect(200)

    const { token } = await provisionStudent(app!, "oidc|archive-learner")
    const http = () => app!.http.getHttpServer() as App
    const learner = (verb: "get" | "post", path: string) =>
      request(http())[verb](`/api/${path}`).set("Authorization", `Bearer ${token}`)
    const listed = async () =>
      listOf(await learner("get", "tests").expect(200)).tests.map((t) => t.slug)

    expect(await listed()).toContain(slug)
    await a!.put(`/tests/${imported.testId}/archive`).expect(200)
    expect(await listed()).not.toContain(slug)
    expect(typeOf(await learner("get", `tests/${slug}`).expect(404)).type).toBe("test_not_found")
    expect(typeOf(await learner("post", "attempts").send({ slug }).expect(409)).type).toBe("test_not_published")

    await a!.del(`/tests/${imported.testId}/archive`).expect(200)
    const started = idOf(await learner("post", "attempts").send({ slug }).expect(201))
    await a!.put(`/tests/${imported.testId}/archive`).expect(200)

    expect(await listed()).not.toContain(slug)
    expect(detailOf(await learner("get", `tests/${slug}`).expect(200)).inProgressAttemptId).toBe(started.id)

    const resumed = await learner("post", "attempts").send({ slug }).expect(200)

    expect(resumed.body).toMatchObject({ id: started.id, resumed: true })
  })
})
