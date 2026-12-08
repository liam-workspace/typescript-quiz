import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { PgPool } from "@liam-workspace/node-postgres"
import { testDocumentSchema } from "@pp/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { adminApi, MCP_CLIENT, type AdminApi } from "./helpers/admin-api.js"
import { createTestApp, type TestApp } from "./helpers/app.js"
import { mp3 } from "./helpers/media-bytes.js"

const SUB = "oidc|audit-everything"
const doc = (slug: string) =>
  testDocumentSchema.parse({
    title: "Audited",
    slug,
    durationSeconds: 60,
    sections: [
      {
        title: "S",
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
  })
interface Made {
  id: string
  testId: string
  versionId: string
  revision: number
}
const madeOf = (res: { body: unknown }): Made => res.body as Made
const tokenOf = (res: { body: unknown }): { token: string } =>
  res.body as { token: string }
const choices = [
  { label: "y", isCorrect: true },
  { label: "n", isCorrect: false },
]

describe("every admin change is audited with the admin and the client", () => {
  let app: TestApp | undefined
  let a: AdminApi | undefined
  let mediaRoot = ""

  beforeAll(async () => {
    mediaRoot = await mkdtemp(join(tmpdir(), "pp-audit-all-"))
    process.env.MEDIA_ROOT = mediaRoot
    app = await createTestApp()
    a = await adminApi(app, SUB)
  })
  afterAll(async () => {
    await app?.close()
    await rm(mediaRoot, { recursive: true, force: true })
    delete process.env.MEDIA_ROOT
  })

  const sql = () => app!.get<PgPool>(REQUEST_POOL)
  const count = async () =>
    (await sql().query(`SELECT 1 FROM admin_audit_log`)).rowCount

  it("leaves one row per change, naming the subject and the client, and none for a refused change", async () => {
    const api = a!
    const mark = (await sql().query<{ now: Date }>(`SELECT clock_timestamp() AS now`)).rows[0].now
    const made = madeOf(await api.post("/tests").send({ title: "Audit me" }).expect(201))
    const s = madeOf(
      await api
        .post(`/drafts/${made.versionId}/sections`)
        .send({ revision: 1, title: "S", type: "geometry", durationSeconds: 60, navigation: "free", allowAnswerChange: true })
        .expect(201))
    await api.patch(`/drafts/${made.versionId}/sections/${s.id}`).send({ revision: 2, title: "S2" }).expect(200)
    const g = madeOf(await api.post(`/drafts/${made.versionId}/groups`).send({ revision: 3, sectionId: s.id }).expect(201))
    await api
      .patch(`/drafts/${made.versionId}/groups/${g.id}`)
      .send({ revision: 4, stimulus: { type: "passage", bodyText: "x" } })
      .expect(200)
    const q1 = madeOf(
      await api
        .post(`/drafts/${made.versionId}/questions`)
        .send({ revision: 5, groupId: g.id, prompt: "One?", type: "single_choice", points: 1, choices })
        .expect(201))
    const q2 = madeOf(
      await api
        .post(`/drafts/${made.versionId}/questions`)
        .send({ revision: 6, groupId: g.id, prompt: "Two?", type: "single_choice", points: 1, choices })
        .expect(201))
    await api.patch(`/drafts/${made.versionId}/questions/${q1.id}`).send({ revision: 7, prompt: "One!" }).expect(200)
    await api.put(`/drafts/${made.versionId}/order`).send({ revision: 8, questions: { [g.id]: [q2.id, q1.id] } }).expect(200)
    await api.patch(`/drafts/${made.versionId}`).send({ revision: 9, title: "Audit me 2" }).expect(200)

    const before = await count()
    await api.patch(`/drafts/${made.versionId}`).send({ revision: 1, title: "stale" }).expect(409)
    await api
      .post(`/drafts/${made.versionId}/questions`)
      .send({ revision: 10, groupId: g.id, prompt: "What is the area?", type: "single_choice", points: 1, choices, figure: { kind: "rect", w: 2, h: 2 } })
      .expect(422)
    expect(await count()).toBe(before)

    await api.del(`/drafts/${made.versionId}/questions/${q2.id}?revision=10`).expect(200)
    await api.del(`/drafts/${made.versionId}/groups/${g.id}?revision=11`).expect(200)
    await api.del(`/drafts/${made.versionId}/sections/${s.id}?revision=12`).expect(200)
    await api.put(`/tests/${made.testId}/archive`).expect(200)
    await api.del(`/tests/${made.testId}/archive`).expect(200)
    await api.del(`/tests/${made.testId}`).expect(200)

    const imported = madeOf(await api.post("/tests/import").send(doc("audited-import")).expect(201))
    await api.post(`/tests/${imported.testId}/publish`).send({ revision: 1 }).expect(200)
    const revised = madeOf(await api.post(`/tests/${imported.testId}/draft`).expect(201))
    await api.del(`/tests/${imported.testId}/draft?revision=${revised.revision}`).expect(200)

    const t = tokenOf(await api.post("/media/upload-tickets").send({ kind: "audio", mimeType: "audio/mpeg" }).expect(201))
    await request(app!.http.getHttpServer() as App)
      .post("/api/media-uploads")
      .set("Authorization", `Upload ${t.token}`)
      .attach("file", mp3(`audit-${Date.now()}`), { filename: "a.mp3", contentType: "audio/mpeg" })
      .expect(201)

    const rows = await sql().query<{ action: string; admin_subject: string; metadata: { clientId?: string } }>(
      `SELECT action, admin_subject, metadata FROM admin_audit_log WHERE created_at > $1`,
      [mark],
    )
    const perAction = new Map<string, number>()

    for (const row of rows.rows) {
      perAction.set(row.action, (perAction.get(row.action) ?? 0) + 1)
    }

    expect(Object.fromEntries([...perAction].sort(([x], [y]) => x.localeCompare(y)))).toEqual({
      draft_deleted: 1, draft_question_updated: 1, draft_reordered: 1, draft_revised: 1, draft_updated: 1,
      group_added: 1, group_removed: 1, group_updated: 1, media_upload_ticket_completed: 1, media_upload_ticket_created: 1,
      media_uploaded: 1, question_added: 2, question_removed: 1, section_added: 1, section_removed: 1, section_updated: 1,
      test_archived: 1, test_created: 1, test_deleted: 1, test_imported: 1, test_published: 1, test_unarchived: 1,
    })
    expect(rows.rows.every((r) => r.admin_subject === SUB && r.metadata.clientId === MCP_CLIENT)).toBe(true)
  })
})
