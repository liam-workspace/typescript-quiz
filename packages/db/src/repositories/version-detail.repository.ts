import type { PgQueryable } from "@liam-workspace/node-postgres"
import {
  figureSchema,
  type ContentBlock,
  type QuizLevel,
  type StimulusType,
  type VersionChoice,
  type VersionDetail,
  type VersionGroup,
  type VersionQuestion,
  type VersionSection,
} from "@pp/common"

interface HeadRow {
  id: string
  test_id: string
  slug: string
  version: number
  revision: number
  published: boolean
  title: string
  level: QuizLevel | null
  duration_seconds: number
}

/** Every row of one version, with ids, in display order. Admin only: it carries the answer key. */
export async function loadVersionDetail(
  db: PgQueryable,
  versionId: string,
): Promise<VersionDetail | null> {
  const head = await db.query<HeadRow>(
    `SELECT tv.id, tv.test_id, t.slug, tv.version, tv.revision,
            (tv.published_at IS NOT NULL) AS published, tv.title,
            tv.level::text AS level, tv.duration_seconds
       FROM test_version tv JOIN test t ON t.id = tv.test_id WHERE tv.id = $1`,
    [versionId],
  )

  if (head.rows.length === 0) {
    return null
  }

  const [sections, instructions, groups, questions, choices, tags] =
    await Promise.all([
      db.query<{
        id: string; ordinal: number; title: string; type: VersionSection["type"]
        duration_seconds: number; navigation: VersionSection["navigation"]
        allow_answer_change: boolean; default_max_plays: number | null
        default_allow_pause: boolean | null; default_allow_seek: boolean | null
      }>(
        `SELECT id, ordinal, title, type::text AS type, duration_seconds,
                navigation::text AS navigation, allow_answer_change,
                default_max_plays, default_allow_pause, default_allow_seek
           FROM test_section WHERE test_version_id = $1 ORDER BY ordinal`,
        [versionId],
      ),
      db.query<{ test_section_id: string; text: string }>(
        `SELECT si.test_section_id, si.text
           FROM section_instruction si JOIN test_section ts ON ts.id = si.test_section_id
          WHERE ts.test_version_id = $1 ORDER BY si.test_section_id, si.ordinal`,
        [versionId],
      ),
      db.query<{
        id: string; test_section_id: string; ordinal: number; st_id: string | null
        st_type: StimulusType
        title: string | null; body_text: string | null; filename: string | null
        media_kind: "audio" | "image" | null; image_svg: string | null
        max_plays: number | null; allow_pause: boolean | null; allow_seek: boolean | null
      }>(
        `SELECT g.id, g.test_section_id, g.ordinal, st.id AS st_id, st.type::text AS st_type,
                st.title, st.body_text, ma.filename, ma.kind::text AS media_kind,
                st.image_svg, st.max_plays, st.allow_pause, st.allow_seek
           FROM question_group g
      LEFT JOIN stimulus st    ON st.id = g.stimulus_id
      LEFT JOIN media_asset ma ON ma.id = st.media_asset_id
          WHERE g.test_version_id = $1 ORDER BY g.ordinal`,
        [versionId],
      ),
      db.query<{
        id: string; question_group_id: string; question_key: string; ordinal: number
        prompt: string; prompt_blocks: ContentBlock[] | null; type: VersionQuestion["type"]
        points: number; figure: unknown; solution_blocks: ContentBlock[] | null
        locked: boolean
      }>(
        `SELECT q.id, q.question_group_id, q.question_key, q.ordinal, q.prompt,
                q.prompt_blocks, q.type::text AS type, q.points, q.figure,
                qm.solution_blocks, (qm.question_id IS NOT NULL) AS locked
           FROM question q LEFT JOIN question_math qm ON qm.question_id = q.id
          WHERE q.test_version_id = $1 ORDER BY q.ordinal`,
        [versionId],
      ),
      db.query<{
        id: string; question_id: string; label: string; label_blocks: ContentBlock[] | null
        is_correct: boolean; image_svg: string | null
      }>(
        `SELECT c.id, c.question_id, c.label, c.label_blocks, c.is_correct, c.image_svg
           FROM choice c JOIN question q ON q.id = c.question_id
          WHERE q.test_version_id = $1 ORDER BY c.question_id, c.ordinal`,
        [versionId],
      ),
      db.query<{ question_id: string; tag: string }>(
        `SELECT qt.question_id, qt.tag
           FROM question_tag qt JOIN question q ON q.id = qt.question_id
          WHERE q.test_version_id = $1 ORDER BY qt.question_id, qt.ordinal`,
        [versionId],
      ),
    ])

  const choicesBy = new Map<string, VersionChoice[]>()

  for (const c of choices.rows) {
    const list = choicesBy.get(c.question_id) ?? []

    list.push({
      id: c.id, label: c.label, labelBlocks: c.label_blocks,
      isCorrect: c.is_correct, imageSvg: c.image_svg,
    })
    choicesBy.set(c.question_id, list)
  }

  const tagsBy = new Map<string, string[]>()

  for (const t of tags.rows) {
    tagsBy.set(t.question_id, [...(tagsBy.get(t.question_id) ?? []), t.tag])
  }

  const questionsBy = new Map<string, VersionQuestion[]>()

  for (const q of questions.rows) {
    const list = questionsBy.get(q.question_group_id) ?? []

    list.push({
      id: q.id, questionKey: q.question_key, ordinal: q.ordinal, prompt: q.prompt,
      promptBlocks: q.prompt_blocks, type: q.type, points: q.points,
      tags: tagsBy.get(q.id) ?? [], figure: q.figure === null ? null : figureSchema.parse(q.figure), locked: q.locked,
      solutionBlocks: q.solution_blocks, choices: choicesBy.get(q.id) ?? [],
    })
    questionsBy.set(q.question_group_id, list)
  }

  const groupsBy = new Map<string, VersionGroup[]>()

  for (const g of groups.rows) {
    const list = groupsBy.get(g.test_section_id) ?? []

    list.push({
      id: g.id,
      ordinal: g.ordinal,
      stimulus: g.st_id
        ? {
            id: g.st_id, type: g.st_type, title: g.title, bodyText: g.body_text,
            mediaFilename: g.filename, mediaKind: g.media_kind, imageSvg: g.image_svg,
            maxPlays: g.max_plays, allowPause: g.allow_pause, allowSeek: g.allow_seek,
          }
        : null,
      questions: questionsBy.get(g.id) ?? [],
    })
    groupsBy.set(g.test_section_id, list)
  }

  const [h] = head.rows

  return {
    versionId: h.id, testId: h.test_id, slug: h.slug, version: h.version,
    revision: h.revision, published: h.published, title: h.title, level: h.level,
    durationSeconds: h.duration_seconds,
    sections: sections.rows.map((s) => ({
      id: s.id, ordinal: s.ordinal, title: s.title, type: s.type,
      durationSeconds: s.duration_seconds, navigation: s.navigation,
      allowAnswerChange: s.allow_answer_change,
      playback:
        s.default_allow_pause === null || s.default_allow_seek === null
          ? null
          : { maxPlays: s.default_max_plays, allowPause: s.default_allow_pause, allowSeek: s.default_allow_seek },
      instructions: instructions.rows.filter((i) => i.test_section_id === s.id).map((i) => i.text),
      groups: groupsBy.get(s.id) ?? [],
    })),
  }
}
