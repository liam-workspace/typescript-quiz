import type { PgQueryable } from "@liam-workspace/node-postgres"
import {
  adminPaginationSchema,
  asChoiceId,
  asQuestionId,
  asSectionId,
  isQuestionCorrect,
  type AdminAttemptDetail,
  type AdminLearnerPage,
  type AdminMediaItem,
  type AdminMediaPage,
  type AdminOverview,
  type AdminPagination,
  type AdminLearnerLevel,
  type AdminQuestion,
  type AdminQuestionPage,
  type AdminResultPage,
  type AdminResultSummary,
  type AdminResultRollup,
  type AdminResultRollups,
  type AdminTestDetail,
  type AdminTestFilter,
  type AdminTestPage,
  type AdminTestSummary,
  type AdminVersionRow,
  type QuestionType,
} from "@pp/common"
import { InvalidCursorError } from "./catalog.repository.js"

interface Cursor {
  kind: "tests" | "questions" | "results" | "learners" | "media"
  key: string
  id: string
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Validate PostgreSQL timestamp text without rounding its fractional seconds. */
function isResultTimestamp(value: string): boolean {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-](\d{2})(?::(\d{2}))?)$/.exec(
      value,
    )

  if (match === null) {
    return false
  }

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const daysInMonth = [
    31,
    leapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ]

  return (
    year >= 1 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth[month - 1] &&
    Number(match[4]) <= 23 &&
    Number(match[5]) <= 59 &&
    Number(match[6]) <= 59 &&
    Number(match.at(7) ?? 0) <= 15 &&
    Number(match.at(8) ?? 0) <= 59
  )
}

function decodeCursor(
  input: AdminPagination,
  kind: Cursor["kind"],
): Cursor | null {
  const { cursor } = adminPaginationSchema.parse({
    limit: input.limit,
    cursor: input.cursor,
  })

  if (cursor === null) {
    return null
  }

  let value: unknown = undefined

  try {
    value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"))
  } catch {
    throw new InvalidCursorError("bad_cursor")
  }

  if (typeof value !== "object" || value === null) {
    throw new InvalidCursorError("bad_cursor")
  }

  const candidate = value as Record<string, unknown>

  if (
    candidate.kind !== kind ||
    typeof candidate.key !== "string" ||
    typeof candidate.id !== "string" ||
    !UUID_PATTERN.test(candidate.id) ||
    ((kind === "results" || kind === "media") &&
      !isResultTimestamp(candidate.key))
  ) {
    throw new InvalidCursorError("bad_cursor")
  }

  return { kind, key: candidate.key, id: candidate.id }
}

function encodeCursor(kind: Cursor["kind"], key: string, id: string): string {
  return Buffer.from(JSON.stringify({ kind, key, id })).toString("base64url")
}

interface TestDbRow {
  id: string
  slug: string
  title: string
  level: "primary-step-1" | "primary-step-2" | null
  status: "draft" | "published" | "archived"
  archived: boolean
  current_version_id: string | null
  updated_at: Date
  version_id: string
  duration_seconds: number
  revision: number
  published_version: number | null
  draft_version_id: string | null
  draft_version: number | null
  draft_revision: number | null
  question_count: string
}

// The latest version is the editable one when a draft exists (a draft always
// has the highest version number). Publication state and archive state are
// independent; an archived quiz reads as archived whatever its versions.
const TEST_PROJECTION = `
  SELECT t.id, t.slug, tv.title, tv.level::text AS level,
         CASE WHEN t.archived_at IS NOT NULL THEN 'archived'
              WHEN tv.published_at IS NULL THEN 'draft' ELSE 'published' END AS status,
         (t.archived_at IS NOT NULL) AS archived,
         t.current_version_id, GREATEST(t.updated_at, tv.created_at) AS updated_at,
         tv.id AS version_id, tv.duration_seconds, tv.revision,
         pub.version AS published_version,
         CASE WHEN tv.published_at IS NULL THEN tv.id END AS draft_version_id,
         CASE WHEN tv.published_at IS NULL THEN tv.version END AS draft_version,
         CASE WHEN tv.published_at IS NULL THEN tv.revision END AS draft_revision,
         (SELECT count(*) FROM question q WHERE q.test_version_id = tv.id) AS question_count
    FROM test t
    JOIN LATERAL (
      SELECT id, title, level, published_at, created_at, duration_seconds, revision, version
        FROM test_version WHERE test_id = t.id ORDER BY version DESC LIMIT 1
    ) tv ON true
    LEFT JOIN test_version pub ON pub.id = t.current_version_id
`

function toTestSummary(row: TestDbRow): AdminTestSummary {
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    currentVersionId: row.current_version_id,
    updatedAt: row.updated_at.toISOString(),
    slug: row.slug,
    level: row.level,
    archived: row.archived,
    publishedVersion: row.published_version,
    draftVersionId: row.draft_version_id,
    draftVersion: row.draft_version,
    draftRevision: row.draft_revision,
    questionCount: Number(row.question_count),
    durationSeconds: row.duration_seconds,
  }
}

/** A single statement gives the global counters one consistent snapshot. */
export async function loadAdminOverview(
  db: PgQueryable,
  input: Record<string, never>,
): Promise<AdminOverview> {
  void input
  const { rows } = await db.query<{
    tests: AdminOverview["tests"]
    attempts: AdminOverview["attempts"]
    learners: AdminOverview["learners"]
  }>(`
    SELECT (
      SELECT jsonb_build_object('total', count(*),
        'drafts', count(*) FILTER (WHERE latest.published_at IS NULL),
        'published', count(*) FILTER (WHERE latest.published_at IS NOT NULL))
        FROM test t LEFT JOIN LATERAL (
          SELECT published_at FROM test_version
           WHERE test_id = t.id ORDER BY version DESC LIMIT 1
        ) latest ON true
    ) AS tests, (
      SELECT jsonb_build_object('total', count(*),
        'inProgress', count(*) FILTER (WHERE status = 'in_progress'),
        'completed', count(*) FILTER (WHERE status <> 'in_progress')) FROM attempt
    ) AS attempts, (
      SELECT jsonb_build_object('total', count(*)) FROM student
    ) AS learners
  `)

  return rows[0]
}

export async function listAdminTests(
  db: PgQueryable,
  query: AdminPagination & AdminTestFilter,
): Promise<AdminTestPage> {
  const cursor = decodeCursor(query, "tests")
  const { rows } = await db.query<TestDbRow>(
    `
    WITH tests AS (${TEST_PROJECTION})
    SELECT * FROM tests
     WHERE ($1::text IS NULL OR status = $1)
       AND ($2::text IS NULL OR title ILIKE '%' || $2 || '%')
       AND ($3::text IS NULL OR (title, id) > ($3, $4::uuid))
     ORDER BY title, id LIMIT $5
  `,
    [
      query.status ?? null,
      query.search ?? null,
      cursor?.key ?? null,
      cursor?.id ?? null,
      query.limit + 1,
    ],
  )
  const items = rows.slice(0, query.limit).map(toTestSummary)
  const last = items[items.length - 1]

  return {
    items,
    nextCursor:
      rows.length > query.limit
        ? encodeCursor("tests", last.title, last.id)
        : null,
  }
}

/** Answer-key projection restricted to the admin entry point. */
export async function listAdminQuestions(
  db: PgQueryable,
  query: AdminPagination & { testId?: string; search?: string },
): Promise<AdminQuestionPage> {
  const cursor = decodeCursor(query, "questions")
  const { rows } = await db.query<AdminQuestion>(
    `
    WITH page AS MATERIALIZED (
      SELECT q.id, q.prompt, t.id AS test_id, latest.title AS test_title,
             latest.id AS version_id, (latest.published_at IS NULL) AS draft,
             ts.title AS section_title, ts.type::text AS section_type
        FROM test t
        JOIN LATERAL (
          SELECT id, title, published_at FROM test_version
           WHERE test_id = t.id ORDER BY version DESC LIMIT 1
        ) latest ON true
        JOIN question q ON q.test_version_id = latest.id
        JOIN question_group g ON g.id = q.question_group_id
        JOIN test_section ts ON ts.id = g.test_section_id
       WHERE ($1::uuid IS NULL OR t.id = $1)
         AND ($2::text IS NULL OR q.prompt ILIKE '%' || $2 || '%')
         AND ($3::text IS NULL OR (q.prompt, q.id) > ($3, $4::uuid))
       ORDER BY q.prompt, q.id LIMIT $5
    )
    SELECT page.id, page.prompt, page.test_id AS "testId",
           page.test_title AS "testTitle", page.version_id AS "versionId",
           page.draft, page.section_title AS "sectionTitle",
           page.section_type AS "sectionType", COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label,
        'isCorrect', c.is_correct) ORDER BY c.ordinal)
        FROM choice c WHERE c.question_id = page.id
    ), '[]'::jsonb) AS choices
      FROM page ORDER BY page.prompt, page.id
  `,
    [
      query.testId ?? null,
      query.search ?? null,
      cursor?.key ?? null,
      cursor?.id ?? null,
      query.limit + 1,
    ],
  )
  const items = rows.slice(0, query.limit)
  const last = items[items.length - 1]

  return {
    items,
    nextCursor:
      rows.length > query.limit
        ? encodeCursor("questions", last.prompt, last.id)
        : null,
  }
}

export async function loadAdminTestDetail(
  db: PgQueryable,
  testId: string,
): Promise<AdminTestDetail | null> {
  const { rows } = await db.query<
    TestDbRow & {
      sections: AdminTestDetail["sections"]
      versions: AdminVersionRow[]
    }
  >(
    `
    WITH selected AS (${TEST_PROJECTION} WHERE t.id = $1)
    SELECT selected.*, COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', section.id, 'title', section.title,
        'questionCount', section.question_count) ORDER BY section.ordinal)
        FROM (
          SELECT ts.id, ts.title, ts.ordinal, count(q.id) AS question_count
            FROM test_section ts
            LEFT JOIN question_group qg ON qg.test_section_id = ts.id
            LEFT JOIN question q ON q.question_group_id = qg.id
           WHERE ts.test_version_id = selected.version_id
           GROUP BY ts.id, ts.title, ts.ordinal
        ) section
    ), '[]'::jsonb) AS sections,
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('versionId', v.id, 'version', v.version,
        'publishedAt', v.published_at, 'revision', v.revision,
        'attemptCount', (SELECT count(*) FROM attempt a WHERE a.test_version_id = v.id))
        ORDER BY v.version DESC)
        FROM test_version v WHERE v.test_id = selected.id
    ), '[]'::jsonb) AS versions
    FROM selected
  `,
    [testId],
  )

  if (rows.length === 0) {
    return null
  }

  const [row] = rows

  return {
    ...toTestSummary(row),
    versionId: row.version_id,
    description: null,
    durationSeconds: row.duration_seconds,
    revision: row.revision,
    versions: row.versions,
    sections: row.sections,
  }
}

interface ResultDbRow {
  attempt_id: string
  test_id: string
  test_title: string
  learner_id: string
  points_earned: number
  points_possible: number
  submitted_at: Date
}

const RESULT_COLUMNS = `
  a.id AS attempt_id, tv.test_id, tv.title AS test_title,
  a.student_id AS learner_id, a.points_earned, a.points_possible, a.submitted_at
`

function toResultSummary(row: ResultDbRow): AdminResultSummary {
  return {
    attemptId: row.attempt_id,
    testId: row.test_id,
    testTitle: row.test_title,
    learnerId: row.learner_id,
    score: row.points_earned,
    maxScore: row.points_possible,
    completedAt: row.submitted_at.toISOString(),
  }
}

export async function listAdminResults(
  db: PgQueryable,
  query: AdminPagination & { testId?: string; learnerId?: string },
): Promise<AdminResultPage> {
  const cursor = decodeCursor(query, "results")
  const { rows } = await db.query<
    ResultDbRow & { cursor_submitted_at: string }
  >(
    `
    SELECT ${RESULT_COLUMNS}, a.submitted_at::text AS cursor_submitted_at
      FROM attempt a
      JOIN test_version tv ON tv.id = a.test_version_id
    WHERE a.status <> 'in_progress'
      AND ($1::uuid IS NULL OR tv.test_id = $1)
      AND ($2::uuid IS NULL OR a.student_id = $2)
      AND ($3::timestamptz IS NULL OR a.submitted_at < $3
        OR (a.submitted_at = $3 AND a.id > $4::uuid))
    ORDER BY a.submitted_at DESC, a.id ASC LIMIT $5
  `,
    [
      query.testId ?? null,
      query.learnerId ?? null,
      cursor?.key ?? null,
      cursor?.id ?? null,
      query.limit + 1,
    ],
  )
  const pageRows = rows.slice(0, query.limit)
  const last = pageRows[pageRows.length - 1]

  return {
    items: pageRows.map(toResultSummary),
    nextCursor:
      rows.length > query.limit
        ? encodeCursor("results", last.cursor_submitted_at, last.attempt_id)
        : null,
  }
}

/** Most-attempted items per dimension, independent of attempt-list pagination. */
export async function loadAdminResultRollups(
  db: PgQueryable,
  query: { testId?: string; limit?: number } = {},
): Promise<AdminResultRollups> {
  const limit = adminPaginationSchema.shape.limit.parse(query.limit ?? 20)
  const { rows } = await db.query<
    AdminResultRollup & { dimension: keyof AdminResultRollups }
  >(
    `
    WITH finished AS (
      SELECT a.id, a.test_version_id, a.points_earned, a.points_possible, a.answered_count, a.correct_count
        FROM attempt a JOIN test_version tv ON tv.id = a.test_version_id
       WHERE a.status <> 'in_progress' AND ($1::uuid IS NULL OR tv.test_id = $1)
    ), version_totals AS (
      SELECT test_version_id, count(*) AS attempts, sum(points_earned) AS score,
             sum(points_possible) AS max_score, sum(answered_count) AS answered, sum(correct_count) AS correct
        FROM finished GROUP BY test_version_id
    ), selections AS (
      -- A cleared response has zero choices. Only nonempty selections count as answered.
      SELECT rc.question_id, array_agg(rc.choice_id ORDER BY rc.choice_id) AS selected
        FROM finished f JOIN response_choice rc ON rc.attempt_id = f.id
       GROUP BY rc.question_id, rc.attempt_id
    ), question_totals AS (
      SELECT q.id, q.question_key, q.test_version_id, g.test_section_id, v.attempts, q.points,
             count(s.selected) AS answered, count(*) FILTER (WHERE s.selected = key.choices) AS correct
        FROM version_totals v JOIN question q ON q.test_version_id = v.test_version_id
        JOIN question_group g ON g.id = q.question_group_id
        -- Match the scorer's exact-set rule for both single-choice and multi-choice items.
        CROSS JOIN LATERAL (
          SELECT array_agg(c.id ORDER BY c.id) AS choices
            FROM choice c WHERE c.question_id = q.id AND c.is_correct
        ) key
        LEFT JOIN selections s ON s.question_id = q.id
       GROUP BY q.id, g.test_section_id, v.attempts
    ), groups(dimension, id, label, attempts, score, max_score, answered, correct, context_version_id, section_ordinal) AS (
      SELECT 'tests', t.id, t.slug, sum(v.attempts), sum(v.score), sum(v.max_score), sum(v.answered), sum(v.correct),
             NULL::uuid, NULL::integer
        FROM version_totals v JOIN test_version tv ON tv.id = v.test_version_id JOIN test t ON t.id = tv.test_id
       GROUP BY t.id
      UNION ALL
      SELECT 'versions', tv.id, tv.title || ' (v' || tv.version || ')', v.attempts, v.score, v.max_score, v.answered, v.correct,
             NULL, NULL
        FROM version_totals v JOIN test_version tv ON tv.id = v.test_version_id
      UNION ALL
      SELECT 'sections', ts.id, ts.title, v.attempts, coalesce(sum(q.points * q.correct), 0),
             coalesce(sum(q.points * v.attempts), 0), coalesce(sum(q.answered), 0), coalesce(sum(q.correct), 0),
             ts.test_version_id, ts.ordinal
        FROM version_totals v JOIN test_section ts ON ts.test_version_id = v.test_version_id
        LEFT JOIN question_totals q ON q.test_section_id = ts.id GROUP BY ts.id, v.attempts
      UNION ALL
      SELECT 'questions', q.id, q.question_key, q.attempts, q.points * q.correct, q.points * q.attempts, q.answered, q.correct,
             q.test_version_id, NULL
        FROM question_totals q
    )
    SELECT dimension, ranked.id,
           CASE dimension
             WHEN 'sections' THEN format('%s (section %s) · %s (v%s)', label, section_ordinal, t.slug, tv.version)
             WHEN 'questions' THEN format('%s · %s (v%s)', label, t.slug, tv.version)
             ELSE label
           END AS label,
           attempts::float8 AS "attemptCount", score::float8,
           max_score::float8 AS "maxScore", answered::float8 AS "answeredCount", correct::float8 AS "correctCount"
      FROM (
        -- Rank by the base labels so display context does not change the bounded results.
        SELECT groups.*, row_number() OVER (PARTITION BY dimension ORDER BY attempts DESC, label, id) AS rank
          FROM groups
      ) ranked
      LEFT JOIN test_version tv ON tv.id = ranked.context_version_id
      LEFT JOIN test t ON t.id = tv.test_id
     WHERE rank <= $2 ORDER BY dimension, rank
  `,
    [query.testId ?? null, limit],
  )

  const rollups: AdminResultRollups = {
    tests: [],
    versions: [],
    sections: [],
    questions: [],
  }
  for (const { dimension, ...row } of rows) {
    rollups[dimension].push(row)
  }

  return rollups
}

interface AnswerDbRow {
  id: string
  ordinal: number
  type: QuestionType
  section_id: string
  points: number
  choices: Array<{ id: string; label: string; isCorrect: boolean }>
  selected_choice_ids: string[]
}

function toAnswer(row: AnswerDbRow): AdminAttemptDetail["answers"][number] {
  const selected = row.selected_choice_ids.map(asChoiceId)
  const correct =
    selected.length > 0 &&
    isQuestionCorrect(
      {
        id: asQuestionId(row.id),
        ordinal: row.ordinal,
        type: row.type,
        sectionId: asSectionId(row.section_id),
        points: row.points,
        prompt: "",
        choices: row.choices.map((choice) => ({
          ...choice,
          id: asChoiceId(choice.id),
        })),
      },
      selected,
    )

  return {
    questionId: row.id,
    response: { selectedChoiceIds: row.selected_choice_ids },
    score: correct ? row.points : 0,
    maxScore: row.points,
  }
}

/** The sole read here that retrieves answer data, always for a finished attempt. */
export async function loadAdminAttemptDetail(
  db: PgQueryable,
  attemptId: string,
): Promise<AdminAttemptDetail | null> {
  const { rows } = await db.query<
    ResultDbRow & { learner_name: string; test_version_id: string }
  >(
    `
    SELECT ${RESULT_COLUMNS}, s.display_name AS learner_name, a.test_version_id
      FROM attempt a
      JOIN test_version tv ON tv.id = a.test_version_id
      JOIN student s ON s.id = a.student_id
     WHERE a.status <> 'in_progress' AND a.id = $1
  `,
    [attemptId],
  )

  if (rows.length === 0) {
    return null
  }

  const [result] = rows

  const answers = await db.query<AnswerDbRow>(
    `
    SELECT q.id, q.ordinal, q.type, qg.test_section_id AS section_id, q.points,
           COALESCE((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label,
             'isCorrect', c.is_correct) ORDER BY c.ordinal) FROM choice c WHERE c.question_id = q.id), '[]'::jsonb) AS choices,
           ARRAY(SELECT rc.choice_id FROM response_choice rc
             JOIN choice c ON c.id = rc.choice_id
             WHERE rc.attempt_id = $1 AND rc.question_id = q.id
             ORDER BY c.ordinal) AS selected_choice_ids
      FROM question q
      JOIN question_group qg ON qg.id = q.question_group_id
      JOIN test_section ts ON ts.id = qg.test_section_id
     WHERE q.test_version_id = $2
     ORDER BY ts.ordinal, qg.ordinal, q.ordinal
  `,
    [attemptId, result.test_version_id],
  )

  return {
    ...toResultSummary(result),
    learnerName: result.learner_name,
    answers: answers.rows.map(toAnswer),
  }
}

interface LearnerDbRow {
  id: string
  display_name: string
  email: string
  level: AdminLearnerLevel | null
  attempt_count: string
  last_attempt_at: Date | null
}

export async function listAdminLearners(
  db: PgQueryable,
  query: AdminPagination & { search?: string },
): Promise<AdminLearnerPage> {
  const cursor = decodeCursor(query, "learners")
  const { rows } = await db.query<LearnerDbRow>(
    `
    WITH page AS (
      SELECT id, display_name, email, level::text AS level FROM student
       WHERE ($1::text IS NULL OR display_name ILIKE '%' || $1 || '%' OR email ILIKE '%' || $1 || '%')
         AND ($2::text IS NULL OR (display_name, id) > ($2, $3::uuid))
       ORDER BY display_name, id LIMIT $4
    )
    SELECT page.*, activity.attempt_count, activity.last_attempt_at
      FROM page LEFT JOIN LATERAL (
        SELECT count(*) AS attempt_count, max(created_at) AS last_attempt_at
          FROM attempt WHERE student_id = page.id
      ) activity ON true
     ORDER BY page.display_name, page.id
  `,
    [
      query.search ?? null,
      cursor?.key ?? null,
      cursor?.id ?? null,
      query.limit + 1,
    ],
  )
  const pageRows = rows.slice(0, query.limit)
  const last = pageRows[pageRows.length - 1]

  return {
    items: pageRows.map((row) => ({
      id: row.id,
      displayName: row.display_name,
      email: row.email,
      level: row.level,
      // A7 replaces this: student.disabled_at arrives with migration 1019.
      disabled: false,
      attemptCount: Number(row.attempt_count),
      lastAttemptAt: row.last_attempt_at?.toISOString() ?? null,
    })),
    nextCursor:
      rows.length > query.limit
        ? encodeCursor("learners", last.display_name, last.id)
        : null,
  }
}

const MEDIA_SELECT = `
  SELECT ma.id, ma.kind::text AS kind, ma.filename, ma.original_name, ma.mime_type,
         ma.byte_size, ma.checksum, ma.created_at, ma.created_at::text AS created_key,
         (SELECT count(*) FROM stimulus st WHERE st.media_asset_id = ma.id) AS used_by
    FROM media_asset ma`

interface MediaListRow {
  id: string
  kind: "audio" | "image"
  filename: string
  original_name: string | null
  mime_type: string
  byte_size: string
  checksum: string
  created_at: Date
  created_key: string
  used_by: string
}

function toMediaItem(row: MediaListRow): AdminMediaItem {
  return {
    id: row.id,
    kind: row.kind,
    filename: row.filename,
    originalName: row.original_name,
    mimeType: row.mime_type,
    byteSize: Number(row.byte_size),
    checksum: row.checksum,
    createdAt: row.created_at.toISOString(),
    usedBy: Number(row.used_by),
  }
}

export async function listAdminMedia(
  db: PgQueryable,
  query: AdminPagination & { kind?: "audio" | "image"; search?: string },
): Promise<AdminMediaPage> {
  const cursor = decodeCursor(query, "media")
  const { rows } = await db.query<MediaListRow>(
    `${MEDIA_SELECT}
      WHERE ($1::text IS NULL OR ma.kind::text = $1)
        AND ($2::text IS NULL OR ma.filename ILIKE '%' || $2 || '%' OR ma.original_name ILIKE '%' || $2 || '%')
        AND ($3::timestamptz IS NULL OR (ma.created_at, ma.id) < ($3::timestamptz, $4::uuid))
      ORDER BY ma.created_at DESC, ma.id DESC LIMIT $5`,
    [
      query.kind ?? null,
      query.search ?? null,
      cursor?.key ?? null,
      cursor?.id ?? null,
      query.limit + 1,
    ],
  )
  const items = rows.slice(0, query.limit)
  const last = items.at(-1)

  return {
    items: items.map(toMediaItem),
    nextCursor:
      rows.length > query.limit && last
        ? encodeCursor("media", last.created_key, last.id)
        : null,
  }
}

export async function loadAdminMedia(
  db: PgQueryable,
  id: string,
): Promise<AdminMediaItem | null> {
  const { rows } = await db.query<MediaListRow>(
    `${MEDIA_SELECT} WHERE ma.id = $1`,
    [id],
  )

  return rows.length === 0 ? null : toMediaItem(rows[0])
}
