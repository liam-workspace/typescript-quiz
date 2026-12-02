import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { PgPool } from "@liam-workspace/node-postgres"
import { testDocumentSchema } from "@pp/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { createTestApp, type TestApp } from "./helpers/app.js"

const SUB = "oidc|audit-e2e"

function doc(slug: string) {
  return testDocumentSchema.parse({
    title: "Audit e2e",
    slug,
    level: "primary-step-1",
    durationSeconds: 100,
    sections: [
      {
        title: "Listening",
        type: "listening",
        durationSeconds: 100,
        navigation: "forward_only",
        allowAnswerChange: false,
        playback: null,
        instructions: [],
        groups: [
          {
            questions: [
              {
                questionKey: "q1",
                prompt: "A?",
                type: "single_choice",
                points: 1,
                choices: [
                  { label: "yes", isCorrect: true },
                  { label: "no", isCorrect: false },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
}

describe("admin audit rows over HTTP", () => {
  let app: TestApp | undefined = undefined
  let mediaRoot = ""

  beforeAll(async () => {
    mediaRoot = await mkdtemp(join(tmpdir(), "pp-audit-"))
    process.env.MEDIA_ROOT = mediaRoot
    app = await createTestApp()
  })
  afterAll(async () => {
    await app?.close()
    await rm(mediaRoot, { recursive: true, force: true })
    delete process.env.MEDIA_ROOT
  })

  const http = () => app!.http.getHttpServer() as App
  const pool = () => app!.get<PgPool>(REQUEST_POOL)
  const token = () =>
    app!.mint({
      sub: SUB,
      email: "a@example.com",
      isAdmin: true,
      clientId: "quiz-admin-mcp",
    })

  async function rows(action: string) {
    const { rows: found } = await pool().query<{
      admin_subject: string
      resource_id: string
      metadata: Record<string, unknown>
    }>(
      `SELECT admin_subject, resource_id, metadata FROM admin_audit_log WHERE action = $1 ORDER BY created_at`,
      [action],
    )

    return found
  }

  it("import, then publish, each leave one row naming the admin and the client", async () => {
    const bearer = `Bearer ${await token()}`
    const imported = await request(http())
      .post("/api/admin/tests/import")
      .set("Authorization", bearer)
      .send(doc(`audit-e2e-${Date.now()}`))
      .expect(201)
    const { testId, versionId } = imported.body as {
      testId: string
      versionId: string
    }

    const importAudits = (await rows("test_imported")).filter(
      (r) => r.resource_id === versionId,
    )
    expect(importAudits).toHaveLength(1)
    expect(importAudits[0].admin_subject).toBe(SUB)
    expect(importAudits[0].metadata).toMatchObject({
      testId,
      clientId: "quiz-admin-mcp",
    })

    await request(http())
      .post(`/api/admin/tests/${testId}/publish`)
      .set("Authorization", bearer)
      .expect(200)
    const publishAudits = (await rows("test_published")).filter(
      (r) => r.resource_id === versionId,
    )
    expect(publishAudits).toHaveLength(1)
    expect(publishAudits[0].metadata).toMatchObject({
      testId,
      clientId: "quiz-admin-mcp",
    })
  })

  it("a refused publish (no draft) leaves no audit row", async () => {
    const before = (await rows("test_published")).length

    await request(http())
      .post("/api/admin/tests/00000000-0000-4000-8000-000000000000/publish")
      .set("Authorization", `Bearer ${await token()}`)
      .expect(404)

    expect((await rows("test_published")).length).toBe(before)
  })

  it("a media upload leaves one row; the duplicate 409 leaves none", async () => {
    const bearer = `Bearer ${await token()}`
    const bytes = Buffer.from(`audit-bytes-${Date.now()}`)
    const send = () =>
      request(http())
        .post("/api/admin/media")
        .set("Authorization", bearer)
        .field("kind", "audio")
        .attach("file", bytes, { filename: "a.mp3", contentType: "audio/mpeg" })

    const first = await send().expect(201)
    const { id } = first.body as { id: string }
    await send().expect(409)

    const uploads = (await rows("media_uploaded")).filter(
      (r) => r.resource_id === id,
    )
    expect(uploads).toHaveLength(1)
    expect(uploads[0].metadata).toMatchObject({
      kind: "audio",
      clientId: "quiz-admin-mcp",
    })
    expect(
      (await rows("media_uploaded")).filter(
        (r) => r.metadata.byteSize === bytes.length,
      ),
    ).toHaveLength(1)
  })
})
