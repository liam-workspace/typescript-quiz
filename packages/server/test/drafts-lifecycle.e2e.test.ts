/* oxlint-disable typescript/no-unsafe-member-access, typescript/no-unsafe-assignment -- supertest bodies are untyped JSON and every field read here is asserted by value */
import type { PgPool } from "@liam-workspace/node-postgres"
import { testDocumentSchema } from "@pp/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { adminApi, type AdminApi } from "./helpers/admin-api.js"
import { createTestApp, type TestApp } from "./helpers/app.js"

const doc = (slug: string) =>
  testDocumentSchema.parse({
    title: "Lifecycle quiz", slug, durationSeconds: 60,
    sections: [{
      title: "Reading", type: "reading", durationSeconds: 60, navigation: "free", allowAnswerChange: true, playback: null,
      groups: [{ questions: [{ questionKey: "q1", prompt: "Q?", type: "single_choice", points: 1, choices: [{ label: "y", isCorrect: true }, { label: "n", isCorrect: false }] }] }],
    }],
  })

describe("quiz lifecycle over HTTP", () => {
  let app: TestApp | undefined
  let a: AdminApi | undefined

  beforeAll(async () => {
    app = await createTestApp()
    a = await adminApi(app)
  })
  afterAll(async () => {
    await app?.close()
  })

  const api = () => a!
  const sql = () => app!.get<PgPool>(REQUEST_POOL)
  const importQuiz = async (slug: string) =>
    (await api().post("/tests/import").send(doc(slug)).expect(201)).body as { testId: string; versionId: string; version: number; revision: number }

  it("creates an empty draft with a slug from the title; the same title again is slug_taken", async () => {
    const res = await api().post("/tests").send({ title: "Practice Test 4!", level: "primary-step-2" }).expect(201)

    expect(res.body).toMatchObject({ slug: "practice-test-4", version: 1, revision: 1 })
    expect(res.body.testId).toMatch(/^[0-9a-f-]{36}$/)

    const again = await api().post("/tests").send({ title: "Practice Test 4" }).expect(409)

    expect(again.body).toMatchObject({ type: "slug_taken", status: 409 })
    expect(again.headers["content-type"]).toMatch(/application\/problem\+json/)
  })

  it("a title with no latin letters gets a generated slug; bad bodies are 400 with issues", async () => {
    const res = await api().post("/tests").send({ title: "数学" }).expect(201)

    expect(res.body.slug).toMatch(/^quiz-[0-9a-f]{8}$/)

    const bad = await api().post("/tests").send({ title: "" }).expect(400)

    expect(bad.body).toMatchObject({ type: "invalid_quiz", status: 400 })
    expect(bad.body.issues).toBeInstanceOf(Array)
    await api().post("/tests").send({ title: "x", extra: true }).expect(400)
  })

  it("reads a version with ids, and validates a new quiz as having no sections", async () => {
    const made = (await api().post("/tests").send({ title: "Reads" }).expect(201)).body

    const version = await api().get(`/versions/${made.versionId}`).expect(200)
    expect(version.body).toMatchObject({ versionId: made.versionId, testId: made.testId, published: false, revision: 1, durationSeconds: 0, sections: [] })

    const check = await api().get(`/drafts/${made.versionId}/validation`).expect(200)
    expect(check.body).toEqual({
      versionId: made.versionId, revision: 1, valid: false,
      violations: [{ rule: "no_sections", detail: "The quiz has no sections" }],
    })

    await api().get("/versions/00000000-0000-4000-8000-000000000000").expect(404)
    await api().get("/versions/not-a-uuid").expect(404)
    expect((await api().get("/drafts/not-a-uuid/validation").expect(404)).body.type).toBe("draft_not_found")
  })

  it("publishing needs the revision; a stale one is 409 with the current one; an empty quiz is 422", async () => {
    const q = await importQuiz("publish-rev")

    expect(q.revision).toBe(1)
    expect((await api().post(`/tests/${q.testId}/publish`).send({}).expect(400)).body.type).toBe("invalid_publish")
    await api().post(`/tests/${q.testId}/publish`).expect(400)

    const stale = await api().post(`/tests/${q.testId}/publish`).send({ revision: 4 }).expect(409)
    expect(stale.body).toMatchObject({ type: "draft_changed", status: 409, revision: 1 })

    const empty = (await api().post("/tests").send({ title: "Empty publish" }).expect(201)).body
    const refused = await api().post(`/tests/${empty.testId}/publish`).send({ revision: 1 }).expect(422)
    expect(refused.body).toMatchObject({ type: "validation_failed", violations: [{ rule: "no_sections" }] })

    await api().post(`/tests/${q.testId}/publish`).send({ revision: 1 }).expect(200)
  })

  it("revise, delete the draft, then archive and unarchive; a published quiz cannot be deleted", async () => {
    const q = await importQuiz("full-cycle")

    await api().post(`/tests/${q.testId}/publish`).send({ revision: 1 }).expect(200)

    const revised = await api().post(`/tests/${q.testId}/draft`).expect(201)
    expect(revised.body).toMatchObject({ testId: q.testId, version: 2, revision: 1 })
    expect((await api().post(`/tests/${q.testId}/draft`).expect(409)).body.type).toBe("draft_exists")

    expect((await api().del(`/tests/${q.testId}/draft`).expect(400)).body.type).toBe("invalid_revision")
    expect((await api().del(`/tests/${q.testId}/draft?revision=9`).expect(409)).body).toMatchObject({ type: "draft_changed", revision: 1 })
    expect((await api().del(`/tests/${q.testId}/draft?revision=1`).expect(200)).body).toEqual({ testId: q.testId, deletedVersion: 2, releasedCandidates: 0 })
    expect((await api().del(`/tests/${q.testId}/draft?revision=1`).expect(404)).body.type).toBe("draft_not_found")

    expect((await api().put(`/tests/${q.testId}/archive`).expect(200)).body).toMatchObject({ testId: q.testId, archived: true })
    expect((await api().get(`/tests/${q.testId}`).expect(200)).body.status).toBe("archived")
    expect((await api().del(`/tests/${q.testId}/archive`).expect(200)).body).toMatchObject({ archived: false, archivedAt: null })

    expect((await api().del(`/tests/${q.testId}`).expect(409)).body.type).toBe("quiz_published")
    await api().put("/tests/00000000-0000-4000-8000-000000000000/archive").expect(404)
  })

  it("a never-published quiz: no revise, no draft delete, but the quiz can be deleted", async () => {
    const q = await importQuiz("never-published")

    expect((await api().post(`/tests/${q.testId}/draft`).expect(409)).body.type).toBe("no_published_version")
    expect((await api().del(`/tests/${q.testId}/draft?revision=1`).expect(409)).body.type).toBe("only_version")
    expect((await api().del(`/tests/${q.testId}`).expect(200)).body).toEqual({ testId: q.testId, releasedCandidates: 0 })
    await api().get(`/tests/${q.testId}`).expect(404)
    expect((await sql().query(`SELECT 1 FROM test_version WHERE test_id = $1`, [q.testId])).rowCount).toBe(0)
  })

  it("importing into a quiz that already has a draft is 409 draft_exists", async () => {
    await importQuiz("import-twice")

    expect((await api().post("/tests/import").send(doc("import-twice")).expect(409)).body.type).toBe("draft_exists")
  })

  it.each([
    ["post", "/tests"], ["post", "/tests/00000000-0000-4000-8000-000000000000/draft"],
    ["del", "/tests/00000000-0000-4000-8000-000000000000"], ["put", "/tests/00000000-0000-4000-8000-000000000000/archive"],
    ["get", "/versions/00000000-0000-4000-8000-000000000000"], ["get", "/drafts/00000000-0000-4000-8000-000000000000/validation"],
  ] as const)("%s %s needs a token and an admin", async (verb, path) => {
    const http = app!.http.getHttpServer() as App
    const method = verb === "del" ? "delete" : verb
    // An admin-client token whose holder has no admin role: 403 admin_required.
    const plain = await app!.mint({ sub: "oidc|plain", email: "p@example.com", clientId: "quiz-admin-web" })

    await request(http)[method](`/api/admin${path}`).expect(401)
    expect((await request(http)[method](`/api/admin${path}`).set("Authorization", `Bearer ${plain}`).expect(403)).body.type).toBe("admin_required")
  })
})
