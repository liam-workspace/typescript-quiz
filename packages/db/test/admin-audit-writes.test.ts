import { randomUUID } from "node:crypto"
import { withTransaction } from "@liam-workspace/node-postgres"
import type pg from "pg"
import { describe, expect, it } from "vitest"
import {
  importTestDocument,
  publishDraftVersion,
  recordMediaAsset,
  type AuditActor,
} from "../src/admin.js"
import { withDatabase } from "./helpers/database.js"

const ACTOR: AuditActor = { subject: "oidc|admin-1", clientId: "quiz-admin-mcp" }

function doc(slug: string) {
  return {
    title: "Audit",
    slug,
    durationSeconds: 60,
    sections: [
      {
        title: "Reading",
        type: "reading" as const,
        durationSeconds: 60,
        navigation: "free" as const,
        allowAnswerChange: true,
        instructions: [],
        playback: null,
        groups: [
          {
            questions: [
              {
                questionKey: "q1",
                prompt: "Q?",
                type: "single_choice" as const,
                points: 1,
                choices: [
                  { label: "Yes", isCorrect: true },
                  { label: "No", isCorrect: false },
                ],
              },
            ],
          },
        ],
      },
    ],
  }
}

async function audits(pool: pg.Pool) {
  const { rows } = await pool.query<{
    admin_subject: string
    action: string
    resource_type: string
    resource_id: string
    metadata: Record<string, unknown>
  }>(
    `SELECT admin_subject, action, resource_type, resource_id, metadata
       FROM admin_audit_log ORDER BY created_at, id`,
  )

  return rows
}

describe("admin audit rows (same transaction)", () => {
  it("import with an actor appends test_imported with subject and client id", async () => {
    await withDatabase(async (pool) => {
      const slug = `audit-${randomUUID()}`
      const imported = await importTestDocument(pool, doc(slug) as never, ACTOR)

      expect(await audits(pool)).toEqual([
        {
          admin_subject: "oidc|admin-1",
          action: "test_imported",
          resource_type: "test_version",
          resource_id: imported.versionId,
          metadata: {
            testId: imported.testId,
            slug,
            version: imported.version,
            clientId: "quiz-admin-mcp",
          },
        },
      ])
    })
  }, 120_000)

  it("import without an actor (operator scripts) writes no audit row", async () => {
    await withDatabase(async (pool) => {
      await importTestDocument(pool, doc(`audit-${randomUUID()}`) as never)
      expect(await audits(pool)).toEqual([])
    })
  }, 120_000)

  it("publish appends test_published only when the publish succeeds", async () => {
    await withDatabase(async (pool) => {
      const imported = await importTestDocument(pool, doc(`audit-${randomUUID()}`) as never)

      // One choice left: a publication violation, so nothing publishes and nothing is audited.
      const question = await pool.query<{ id: string }>(
        `SELECT id FROM question WHERE test_version_id = $1`,
        [imported.versionId],
      )
      await pool.query(`DELETE FROM choice WHERE question_id = $1 AND is_correct = false`, [
        question.rows[0].id,
      ])
      const refused = await publishDraftVersion(pool, {
        testId: imported.testId,
        now: new Date(),
        actor: ACTOR,
      })
      expect(refused.ok).toBe(false)
      expect(await audits(pool)).toEqual([])

      await pool.query(
        `INSERT INTO choice (question_id, ordinal, label, is_correct) VALUES ($1, 2, 'No', false)`,
        [question.rows[0].id],
      )
      const published = await publishDraftVersion(pool, {
        testId: imported.testId,
        now: new Date(),
        actor: ACTOR,
      })
      expect(published.ok).toBe(true)
      expect(await audits(pool)).toEqual([
        {
          admin_subject: "oidc|admin-1",
          action: "test_published",
          resource_type: "test_version",
          resource_id: imported.versionId,
          metadata: { testId: imported.testId, version: imported.version, revision: 1, clientId: "quiz-admin-mcp" },
        },
      ])
    })
  }, 120_000)

  it("a failing audit insert rolls the publish back: the draft stays a draft", async () => {
    await withDatabase(async (pool) => {
      const imported = await importTestDocument(pool, doc(`audit-${randomUUID()}`) as never)
      await pool.query(
        `ALTER TABLE admin_audit_log ADD CONSTRAINT refuse_publish_audit
           CHECK (action <> 'test_published') NOT VALID`,
      )

      await expect(
        publishDraftVersion(pool, { testId: imported.testId, now: new Date(), actor: ACTOR }),
      ).rejects.toThrow(/refuse_publish_audit/)

      const { rows } = await pool.query<{ published_at: Date | null }>(
        `SELECT published_at FROM test_version WHERE id = $1`,
        [imported.versionId],
      )
      expect(rows[0].published_at).toBeNull()
    })
  }, 120_000)

  it("recordMediaAsset with an actor audits in the caller's transaction and rolls back with it", async () => {
    await withDatabase(async (pool) => {
      const input = {
        kind: "audio" as const,
        filename: `${randomUUID()}.mp3`,
        mimeType: "audio/mpeg",
        byteSize: 12,
        checksum: randomUUID().replaceAll("-", ""),
      }

      await expect(
        withTransaction(pool, async (tx) => {
          await recordMediaAsset(tx, input, ACTOR)
          throw new Error("file write failed")
        }),
      ).rejects.toThrow("file write failed")
      expect(await audits(pool)).toEqual([])

      const row = await withTransaction(pool, (tx) => recordMediaAsset(tx, input, ACTOR))
      expect(await audits(pool)).toEqual([
        {
          admin_subject: "oidc|admin-1",
          action: "media_uploaded",
          resource_type: "media_asset",
          resource_id: row.id,
          metadata: { filename: input.filename, kind: "audio", byteSize: 12, clientId: "quiz-admin-mcp" },
        },
      ])
    })
  }, 120_000)
})
