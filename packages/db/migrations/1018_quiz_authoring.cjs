/* eslint-disable camelcase, typescript/no-unsafe-call, typescript/no-unsafe-member-access */
exports.shorthands = undefined

// Phase 2: quiz authoring. `geometry` is added to the enum here and not used in
// this migration (a new enum value cannot be used in the transaction that adds it).
exports.up = (pgm) => {
  pgm.sql(`
ALTER TYPE section_type ADD VALUE IF NOT EXISTS 'geometry';

ALTER TABLE question ADD COLUMN figure jsonb;
ALTER TABLE question ADD CONSTRAINT question_figure_shape CHECK (
    figure IS NULL OR (
        jsonb_typeof(figure) = 'object'
        AND figure->>'kind' IN ('rect', 'triangle', 'circle', 'angle')
        AND length(figure::text) <= 500
    )
);

ALTER TABLE test_version
    ADD COLUMN revision integer NOT NULL DEFAULT 1,
    ADD CONSTRAINT test_version_revision_positive CHECK (revision > 0);

-- A new draft has no sections yet, so its duration (the sum of its sections) is 0.
-- A published version still needs a real duration.
ALTER TABLE test_version DROP CONSTRAINT test_version_duration_positive;
ALTER TABLE test_version ADD CONSTRAINT test_version_duration_positive CHECK (
    duration_seconds > 0 OR (duration_seconds = 0 AND published_at IS NULL)
);

ALTER TABLE test ADD COLUMN archived_at timestamptz;

-- What the uploader called the file. Never used as a path (the stored name is
-- the content hash); shown in the media library.
ALTER TABLE media_asset
    ADD COLUMN original_name text,
    ADD CONSTRAINT media_original_name_length CHECK (
        original_name IS NULL OR length(original_name) BETWEEN 1 AND 200
    );

CREATE TABLE media_upload_ticket (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    token_hash        text        NOT NULL UNIQUE,
    kind              media_kind  NOT NULL,
    mime_type         text        NOT NULL,
    created_by        text        NOT NULL,
    created_client_id text,
    created_at        timestamptz NOT NULL DEFAULT now(),
    expires_at        timestamptz NOT NULL,
    used_at           timestamptz,
    media_asset_id    uuid REFERENCES media_asset (id) ON DELETE RESTRICT,

    CONSTRAINT ticket_used_has_asset CHECK ((used_at IS NULL) = (media_asset_id IS NULL)),
    CONSTRAINT ticket_mime_known CHECK (
        mime_type IN ('audio/mpeg', 'audio/wav', 'image/png', 'image/jpeg', 'image/webp')
    ),
    CONSTRAINT ticket_creator_not_blank CHECK (length(btrim(created_by)) > 0)
);

CREATE OR REPLACE VIEW publication_violation AS
    SELECT q.test_version_id, q.id AS question_id, NULL::uuid AS section_id,
           'too_few_choices' AS rule,
           'Question ' || q.ordinal || ' has ' || count(c.id) || ' choice(s); at least 2 are required' AS detail,
           NULL::uuid AS group_id
      FROM question q LEFT JOIN choice c ON c.question_id = q.id
     GROUP BY q.test_version_id, q.id, q.ordinal
    HAVING count(c.id) < 2

    UNION ALL
    SELECT q.test_version_id, q.id, NULL::uuid,
           'wrong_correct_count',
           'Question ' || q.ordinal || ' is ' || q.type || ' but has '
           || count(c.id) FILTER (WHERE c.is_correct) || ' correct choice(s)',
           NULL::uuid
      FROM question q LEFT JOIN choice c ON c.question_id = q.id
     GROUP BY q.test_version_id, q.id, q.ordinal, q.type
    HAVING (q.type = 'single_choice' AND count(c.id) FILTER (WHERE c.is_correct) <> 1)
        OR (q.type = 'multi_choice'  AND count(c.id) FILTER (WHERE c.is_correct) < 1)

    UNION ALL
    SELECT s.test_version_id, NULL::uuid, ts.id,
           'playback_loosened',
           'A stimulus in section ' || ts.title || ' allows more than the section default',
           NULL::uuid
      FROM stimulus s
      JOIN question_group g ON g.stimulus_id = s.id
      JOIN test_section ts  ON ts.id = g.test_section_id
     WHERE (s.max_plays   IS NOT NULL AND ts.default_max_plays IS NOT NULL AND s.max_plays > ts.default_max_plays)
        OR (s.allow_pause IS TRUE AND ts.default_allow_pause IS FALSE)
        OR (s.allow_seek  IS TRUE AND ts.default_allow_seek  IS FALSE)

    UNION ALL
    SELECT tv.id, NULL::uuid, NULL::uuid,
           'duration_mismatch',
           'Sections total ' || COALESCE(sum(ts.duration_seconds), 0)
           || 's but the test declares ' || tv.duration_seconds || 's',
           NULL::uuid
      FROM test_version tv LEFT JOIN test_section ts ON ts.test_version_id = tv.id
     GROUP BY tv.id, tv.duration_seconds
    HAVING COALESCE(sum(ts.duration_seconds), 0) <> tv.duration_seconds

    UNION ALL
    SELECT s.test_version_id, NULL::uuid, ts.id,
           'capped_image_unviewable',
           'A capped image stimulus in section ' || ts.title || ' cannot be presented by the runner',
           NULL::uuid
      FROM stimulus s
      JOIN question_group g   ON g.stimulus_id = s.id
      JOIN test_section ts    ON ts.id = g.test_section_id
      LEFT JOIN media_asset ma ON ma.id = s.media_asset_id
     WHERE COALESCE(s.max_plays, ts.default_max_plays) IS NOT NULL
       AND (s.type = 'image' OR (s.type = 'mixed' AND ma.kind = 'image'))

    UNION ALL
    SELECT tv.id, NULL::uuid, NULL::uuid, 'no_sections', 'The quiz has no sections', NULL::uuid
      FROM test_version tv
     WHERE NOT EXISTS (SELECT 1 FROM test_section ts WHERE ts.test_version_id = tv.id)

    UNION ALL
    SELECT ts.test_version_id, NULL::uuid, ts.id,
           'empty_section', 'Section ' || ts.title || ' has no question groups', NULL::uuid
      FROM test_section ts
     WHERE NOT EXISTS (SELECT 1 FROM question_group g WHERE g.test_section_id = ts.id)

    UNION ALL
    SELECT g.test_version_id, NULL::uuid, g.test_section_id,
           'empty_group', 'A question group in section ' || ts.title || ' has no questions', g.id
      FROM question_group g JOIN test_section ts ON ts.id = g.test_section_id
     WHERE NOT EXISTS (SELECT 1 FROM question q WHERE q.question_group_id = g.id);
  `)
}

// The 'geometry' enum value stays: PostgreSQL cannot drop an enum value in place and it is harmless
// unused. The restored duration check is NOT VALID so zero-length drafts do not block the rollback.
exports.down = (pgm) => {
  pgm.sql(`
DROP VIEW publication_violation;
DROP TABLE media_upload_ticket;

ALTER TABLE media_asset
    DROP CONSTRAINT media_original_name_length,
    DROP COLUMN original_name;
ALTER TABLE test DROP COLUMN archived_at;

ALTER TABLE test_version DROP CONSTRAINT test_version_duration_positive;
ALTER TABLE test_version ADD CONSTRAINT test_version_duration_positive CHECK (duration_seconds > 0) NOT VALID;
ALTER TABLE test_version DROP CONSTRAINT test_version_revision_positive, DROP COLUMN revision;

ALTER TABLE question DROP CONSTRAINT question_figure_shape, DROP COLUMN figure;

CREATE OR REPLACE VIEW publication_violation AS
    SELECT q.test_version_id, q.id AS question_id, NULL::uuid AS section_id,
           'too_few_choices' AS rule,
           'Question ' || q.ordinal || ' has ' || count(c.id) || ' choice(s); at least 2 are required' AS detail
      FROM question q LEFT JOIN choice c ON c.question_id = q.id
     GROUP BY q.test_version_id, q.id, q.ordinal
    HAVING count(c.id) < 2

    UNION ALL
    SELECT q.test_version_id, q.id, NULL::uuid,
           'wrong_correct_count',
           'Question ' || q.ordinal || ' is ' || q.type || ' but has '
           || count(c.id) FILTER (WHERE c.is_correct) || ' correct choice(s)'
      FROM question q LEFT JOIN choice c ON c.question_id = q.id
     GROUP BY q.test_version_id, q.id, q.ordinal, q.type
    HAVING (q.type = 'single_choice' AND count(c.id) FILTER (WHERE c.is_correct) <> 1)
        OR (q.type = 'multi_choice'  AND count(c.id) FILTER (WHERE c.is_correct) < 1)

    UNION ALL
    SELECT s.test_version_id, NULL::uuid, ts.id,
           'playback_loosened',
           'A stimulus in section ' || ts.title || ' allows more than the section default'
      FROM stimulus s
      JOIN question_group g ON g.stimulus_id = s.id
      JOIN test_section ts  ON ts.id = g.test_section_id
     WHERE (s.max_plays   IS NOT NULL AND ts.default_max_plays IS NOT NULL AND s.max_plays > ts.default_max_plays)
        OR (s.allow_pause IS TRUE AND ts.default_allow_pause IS FALSE)
        OR (s.allow_seek  IS TRUE AND ts.default_allow_seek  IS FALSE)

    UNION ALL
    SELECT tv.id, NULL::uuid, NULL::uuid,
           'duration_mismatch',
           'Sections total ' || COALESCE(sum(ts.duration_seconds), 0)
           || 's but the test declares ' || tv.duration_seconds || 's'
      FROM test_version tv LEFT JOIN test_section ts ON ts.test_version_id = tv.id
     GROUP BY tv.id, tv.duration_seconds
    HAVING COALESCE(sum(ts.duration_seconds), 0) <> tv.duration_seconds

    UNION ALL
    SELECT s.test_version_id, NULL::uuid, ts.id,
           'capped_image_unviewable',
           'A capped image stimulus in section ' || ts.title || ' cannot be presented by the runner'
      FROM stimulus s
      JOIN question_group g   ON g.stimulus_id = s.id
      JOIN test_section ts    ON ts.id = g.test_section_id
      LEFT JOIN media_asset ma ON ma.id = s.media_asset_id
     WHERE COALESCE(s.max_plays, ts.default_max_plays) IS NOT NULL
       AND (s.type = 'image' OR (s.type = 'mixed' AND ma.kind = 'image'));
  `)
}
