import type { PgQueryable } from "@liam-workspace/node-postgres"
import { figureProblem, type ContentBlock, type DraftViolation } from "@pp/common"
import { renderFormula } from "../formula.js"

export interface PublishViolation {
  code: string
  questionId?: string
  sectionId?: string
  groupId?: string
  detail: string
}

interface ViolationRow {
  question_id: string | null
  section_id: string | null
  group_id: string | null
  rule: string
  detail: string
}

/**
 * Read from the `publication_violation` view (migrations 1003, 1004, 1018), not
 * recomputed. `playback_loosened` is not listed: saving a section or group
 * already refuses it, and it is not a rule the API contract declares.
 */
const VIEW_RULES = [
  "too_few_choices",
  "wrong_correct_count",
  "duration_mismatch",
  "capped_image_unviewable",
  "no_sections",
  "empty_section",
  "empty_group",
]

/**
 * `missing_media_asset` has no row in the view: `stimulus.media_asset_id` is a
 * real foreign key. It is checked here anyway because publication is the last
 * gate before immutability and rows can arrive by paths that never saw the key
 * (a seed script, psql, a future editor).
 */
async function checkMissingMedia(tx: PgQueryable, versionId: string): Promise<PublishViolation[]> {
  const { rows } = await tx.query<{ stimulus_id: string; section_id: string | null }>(
    `SELECT st.id AS stimulus_id, qg.test_section_id AS section_id
       FROM stimulus st
  LEFT JOIN question_group qg ON qg.stimulus_id = st.id
      WHERE st.test_version_id = $1
        AND st.media_asset_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM media_asset ma WHERE ma.id = st.media_asset_id)`,
    [versionId],
  )

  return rows.map((row) => ({
    code: "missing_media_asset",
    ...(row.section_id ? { sectionId: row.section_id } : {}),
    detail: `Stimulus ${row.stimulus_id} cites a media asset that does not exist`,
  }))
}

async function checkViewRules(tx: PgQueryable, versionId: string): Promise<PublishViolation[]> {
  const { rows } = await tx.query<ViolationRow>(
    `SELECT question_id, section_id, group_id, rule, detail
       FROM publication_violation
      WHERE test_version_id = $1 AND rule = ANY($2)`,
    [versionId, VIEW_RULES],
  )

  return rows.map((row) => ({
    code: row.rule,
    ...(row.question_id ? { questionId: row.question_id } : {}),
    ...(row.section_id ? { sectionId: row.section_id } : {}),
    ...(row.group_id ? { groupId: row.group_id } : {}),
    detail: row.detail,
  }))
}

/** Formulas and figures: checks that need KaTeX and the figure rules, not SQL. */
async function checkContent(tx: PgQueryable, versionId: string): Promise<PublishViolation[]> {
  const questions = await tx.query<{
    id: string
    ordinal: number
    prompt: string
    prompt_blocks: ContentBlock[] | null
    figure: unknown
    section_id: string
  }>(
    `SELECT q.id, q.ordinal, q.prompt, q.prompt_blocks, q.figure, g.test_section_id AS section_id
       FROM question q JOIN question_group g ON g.id = q.question_group_id
      WHERE q.test_version_id = $1 ORDER BY q.ordinal`,
    [versionId],
  )
  const choices = await tx.query<{
    question_id: string
    label: string
    label_blocks: ContentBlock[] | null
    is_correct: boolean
  }>(
    `SELECT c.question_id, c.label, c.label_blocks, c.is_correct
       FROM choice c JOIN question q ON q.id = c.question_id
      WHERE q.test_version_id = $1 ORDER BY c.question_id, c.ordinal`,
    [versionId],
  )
  const out: PublishViolation[] = []

  for (const q of questions.rows) {
    const mine = choices.rows.filter((c) => c.question_id === q.id)
    const blocks = [...(q.prompt_blocks ?? []), ...mine.flatMap((c) => c.label_blocks ?? [])]
    const bad = blocks.filter((b) => b.kind === "math" && renderFormula(b.tex, b.display) === null)

    if (bad.length > 0) {
      out.push({
        code: "invalid_formula",
        questionId: q.id,
        sectionId: q.section_id,
        detail: `Question ${q.ordinal} has a formula that cannot be shown`,
      })
    }

    const problem = figureProblem({
      prompt: q.prompt,
      choices: mine.map((c) => ({ label: c.label, isCorrect: c.is_correct })),
      figure: q.figure,
    })

    if (problem) {
      out.push({
        code: problem.rule,
        questionId: q.id,
        sectionId: q.section_id,
        detail: `Question ${q.ordinal}: ${problem.detail}`,
      })
    }
  }

  return out
}

/** Every reason this version cannot be published. Run inside the caller's transaction. */
export async function collectViolations(tx: PgQueryable, versionId: string): Promise<PublishViolation[]> {
  const view = await checkViewRules(tx, versionId)
  const media = await checkMissingMedia(tx, versionId)
  const content = await checkContent(tx, versionId)

  return [...view, ...media, ...content]
}

export async function validateDraft(
  db: PgQueryable,
  versionId: string,
): Promise<{ versionId: string; revision: number; violations: DraftViolation[] } | null> {
  const head = await db.query<{ revision: number }>(`SELECT revision FROM test_version WHERE id = $1`, [versionId])

  if (head.rows.length === 0) {
    return null
  }

  const found = await collectViolations(db, versionId)

  return {
    versionId,
    revision: head.rows[0].revision,
    violations: found.map(({ code, ...rest }) => ({ rule: code, ...rest })),
  }
}
