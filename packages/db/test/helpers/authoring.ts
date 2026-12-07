import { randomUUID } from "node:crypto"
import { testDocumentSchema, type TestDocument } from "@pp/common"
import type pg from "pg"
import { importTestDocument, publishDraftVersion, type AuditActor } from "../../src/admin.js"

export const ACTOR: AuditActor = {
  subject: "oidc|admin-1",
  clientId: "quiz-admin-mcp",
}

/** One reading section (60 s), one group, `questions` single-choice questions. */
export function simpleDoc(
  slug = `quiz-${randomUUID()}`,
  questions = 2,
): TestDocument {
  return testDocumentSchema.parse({
    title: "Authoring quiz",
    slug,
    level: "primary-step-1",
    durationSeconds: 60,
    sections: [
      {
        title: "Reading",
        type: "reading",
        durationSeconds: 60,
        navigation: "free",
        allowAnswerChange: true,
        playback: null,
        instructions: ["Read carefully."],
        groups: [
          {
            stimulus: { type: "passage", title: "Passage", bodyText: "Once upon a time." },
            questions: Array.from({ length: questions }, (_, i) => ({
              questionKey: `q${i + 1}`,
              prompt: `Question ${i + 1}?`,
              type: "single_choice",
              points: 1,
              tags: ["tag-a"],
              choices: [
                { label: "Yes", isCorrect: true },
                { label: "No", isCorrect: false },
              ],
            })),
          },
        ],
      },
    ],
  })
}

export async function importDraft(pool: pg.Pool, doc: TestDocument = simpleDoc()) {
  const imported = await importTestDocument(pool, doc)

  return { ...imported, slug: doc.slug }
}

export async function idsOf(pool: pg.Pool, versionId: string) {
  const ids = async (sql: string) =>
    (await pool.query<{ id: string }>(sql, [versionId])).rows.map((r) => r.id)

  return {
    sectionIds: await ids(`SELECT id FROM test_section WHERE test_version_id = $1 ORDER BY ordinal`),
    groupIds: await ids(
      `SELECT g.id FROM question_group g JOIN test_section s ON s.id = g.test_section_id
        WHERE g.test_version_id = $1 ORDER BY s.ordinal, g.ordinal`,
    ),
    questionIds: await ids(`SELECT id FROM question WHERE test_version_id = $1 ORDER BY ordinal`),
  }
}

export async function revisionOf(pool: pg.Pool, versionId: string): Promise<number> {
  const { rows } = await pool.query<{ revision: number }>(
    `SELECT revision FROM test_version WHERE id = $1`,
    [versionId],
  )

  return rows[0].revision
}

export async function audits(pool: pg.Pool) {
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

export function publish(pool: pg.Pool, testId: string) {
  return publishDraftVersion(pool, { testId, now: new Date() })
}
