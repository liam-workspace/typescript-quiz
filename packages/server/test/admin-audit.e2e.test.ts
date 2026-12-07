import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { PgPool } from "@liam-workspace/node-postgres"
import { testDocumentSchema } from "@pp/common"
import request from "supertest"
import type { App } from "supertest/types.js"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { REQUEST_POOL } from "../src/database/tokens.js"
import { mp3 } from "./helpers/media-bytes.js"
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
  const tokenFor = (sub: string, clientId: string) =>
    app!.mint({ sub, email: "a@example.com", isAdmin: true, clientId })
  const token = () => tokenFor(SUB, "quiz-admin-mcp")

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
    const bearer = `Bearer ${await tokenFor("admin-A", "quiz-admin-mcp")}`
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
    expect(importAudits[0].admin_subject).toBe("admin-A")
    expect(importAudits[0].metadata).toMatchObject({
      testId,
      clientId: "quiz-admin-mcp",
    })

    // A different admin on a different client publishes: nothing is hard-coded.
    const bearerB = `Bearer ${await tokenFor("admin-B", "quiz-admin-web")}`
    await request(http())
      .post(`/api/admin/tests/${testId}/publish`)
      .send({ revision: 1 })
      .set("Authorization", bearerB)
      .expect(200)
    const publishAudits = (await rows("test_published")).filter(
      (r) => r.resource_id === versionId,
    )
    expect(publishAudits).toHaveLength(1)
    expect(publishAudits[0].admin_subject).toBe("admin-B")
    expect(publishAudits[0].metadata).toMatchObject({
      testId,
      clientId: "quiz-admin-web",
    })
  })

  const spoof = {
    adminSubject: "evil",
    admin_subject: "evil",
    actor: { subject: "evil", clientId: "evil-client" },
    clientId: "evil-client",
  }

  it("spoofed body, query and header values never reach the audit row", async () => {
    const bearer = `Bearer ${await tokenFor("admin-C", "quiz-admin-mcp")}`
    const headers = {
      "x-client-id": "evil-client",
      "x-admin-subject": "evil",
      "x-actor": "evil",
    }
    const imported = await request(http())
      .post("/api/admin/tests/import")
      .query({ adminSubject: "evil", clientId: "evil-client" })
      .set(headers)
      .set("Authorization", bearer)
      .send({ ...doc(`audit-spoof-${Date.now()}`), ...spoof })
    expect(imported.status).toBe(201)
    const { testId, versionId } = imported.body as {
      testId: string
      versionId: string
    }

    await request(http())
      .post(`/api/admin/tests/${testId}/publish`)
      .set("Authorization", bearer)
      .send({ revision: 1, ...spoof })
      .expect(400)
    await request(http())
      .post(`/api/admin/tests/${testId}/publish`)
      .query({ adminSubject: "evil", clientId: "evil-client" })
      .set(headers)
      .set("Authorization", bearer)
      .send({ revision: 1 })
      .expect(200)

    const media = await request(http())
      .post("/api/admin/media")
      .query({ adminSubject: "evil", clientId: "evil-client" })
      .set(headers)
      .set("Authorization", bearer)
      .field("kind", "audio")
      .field("adminSubject", "evil")
      .field("clientId", "evil-client")
      .field("actor", "evil")
      .attach("file", mp3(`audit-spoof-bytes-${Date.now()}`), {
        filename: "s.mp3",
        contentType: "audio/mpeg",
      })
      .expect(201)
    const mediaId = (media.body as { id: string }).id

    for (const [action, id] of [
      ["test_imported", versionId],
      ["test_published", versionId],
      ["media_uploaded", mediaId],
    ] as const) {
      const found = (await rows(action)).filter((r) => r.resource_id === id)
      expect(found).toHaveLength(1)
      expect(found[0].admin_subject).toBe("admin-C")
      expect(found[0].metadata.clientId).toBe("quiz-admin-mcp")
      expect(JSON.stringify(found[0])).not.toContain("evil")
    }
  })

  it("a refused publish (no draft) leaves no audit row", async () => {
    const before = (await rows("test_published")).length

    await request(http())
      .post("/api/admin/tests/00000000-0000-4000-8000-000000000000/publish")
      .send({ revision: 1 })
      .set("Authorization", `Bearer ${await token()}`)
      .expect(404)

    expect((await rows("test_published")).length).toBe(before)
  })

  it("a media upload leaves one row; the duplicate 409 leaves none", async () => {
    const bearer = `Bearer ${await tokenFor("admin-D", "quiz-admin-web")}`
    const bytes = mp3(`audit-bytes-${Date.now()}`)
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
    expect(uploads[0].admin_subject).toBe("admin-D")
    expect(uploads[0].metadata).toMatchObject({
      kind: "audio",
      clientId: "quiz-admin-web",
    })
    expect(
      (await rows("media_uploaded")).filter(
        (r) => r.metadata.byteSize === bytes.length,
      ),
    ).toHaveLength(1)
  })
})
