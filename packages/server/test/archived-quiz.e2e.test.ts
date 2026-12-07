import { testDocumentSchema } from "@pp/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { adminApi, type AdminApi } from "./helpers/admin-api.js"
import { createTestApp, type TestApp } from "./helpers/app.js"
import { provisionStudent } from "./helpers/write-fixture.js"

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
    const imported = (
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
        .expect(201)
    ).body

    await a!.post(`/tests/${imported.testId}/publish`).send({ revision: 1 }).expect(200)

    const { token } = await provisionStudent(app!, "oidc|archive-learner")
    const http = () => app!.http.getHttpServer() as App
    const learner = (verb: "get" | "post", path: string) =>
      request(http())[verb](`/api/${path}`).set("Authorization", `Bearer ${token}`)
    const listed = async () =>
      ((await learner("get", "tests").expect(200)).body.tests as Array<{ slug: string }>).map((t) => t.slug)

    expect(await listed()).toContain(slug)
    await a!.put(`/tests/${imported.testId}/archive`).expect(200)
    expect(await listed()).not.toContain(slug)
    expect((await learner("get", `tests/${slug}`).expect(404)).body.type).toBe("test_not_found")
    expect((await learner("post", "attempts").send({ slug }).expect(409)).body.type).toBe("test_not_published")

    await a!.del(`/tests/${imported.testId}/archive`).expect(200)
    const started = await learner("post", "attempts").send({ slug }).expect(201)
    await a!.put(`/tests/${imported.testId}/archive`).expect(200)

    expect(await listed()).not.toContain(slug)
    expect((await learner("get", `tests/${slug}`).expect(200)).body.inProgressAttemptId).toBe(started.body.id)

    const resumed = await learner("post", "attempts").send({ slug }).expect(200)

    expect(resumed.body).toMatchObject({ id: started.body.id, resumed: true })
  })
})
