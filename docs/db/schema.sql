-- =====================================================================
--  Primary Practice — database design
--  PostgreSQL 16+
--
--  Serves docs/api/openapi.yaml. Every constraint below exists because
--  some endpoint or rule in that document requires it; where the reason
--  is not obvious it is named in a comment.
--
--  Two ideas carry most of the weight:
--
--  1. A published test_version is IMMUTABLE. Attempts pin a version, so
--     editing a test can never move a score that has already been
--     recorded. Immutability is enforced by triggers, not convention.
--
--  2. Nothing may cross a version boundary. Most tables carry
--     test_version_id and reach their parent through a COMPOSITE foreign
--     key including it; the five leaf tables carry none and inherit the
--     fence transitively through already-pinned parents. Unrepresentable
--     rather than merely discouraged; docs/db/README.md has the argument.
-- =====================================================================

BEGIN;

-- ─────────────────────────────────────────────────────────── enums ──
-- Values match the OpenAPI enums exactly. Adding a value here without
-- adding it there (or the reverse) is the drift these types exist to
-- make visible.

CREATE TYPE section_type   AS ENUM ('listening', 'reading', 'vocabulary', 'grammar', 'math');
CREATE TYPE nav_mode       AS ENUM ('free', 'forward_only');
CREATE TYPE stimulus_type  AS ENUM ('audio', 'passage', 'image', 'mixed');
CREATE TYPE question_type  AS ENUM ('single_choice', 'multi_choice');
CREATE TYPE attempt_status AS ENUM ('in_progress', 'submitted', 'expired');
CREATE TYPE media_kind     AS ENUM ('audio', 'image');
CREATE TYPE student_level  AS ENUM ('primary-step-1', 'primary-step-2');


-- =====================================================================
--  IDENTITY
-- =====================================================================

-- A student profile IS a Google account, one-to-one. Identity lives at
-- auth.icovn.me; this table holds only what the app adds to it.
--
-- There is deliberately no is_admin column: GET /me derives it from the
-- token's role claim, so revoking admin at the identity provider takes
-- effect immediately rather than waiting for a row to be updated here.
CREATE TABLE student (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    subject_claim  text        NOT NULL UNIQUE,     -- OIDC `sub`
    email          text        NOT NULL,
    display_name   text        NOT NULL,
    picture_url    text,
    level          student_level,                   -- null until a parent sets it
    disabled_at    timestamptz,                     -- null = active; set by an admin's "pause access"
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT student_email_not_blank CHECK (length(btrim(email)) > 0),
    CONSTRAINT student_name_not_blank  CHECK (length(btrim(display_name)) > 0)
);


-- =====================================================================
--  MEDIA
-- =====================================================================

-- filename is UNIQUE because TestDocument.mediaFilename must resolve to
-- exactly one asset on import.
CREATE TABLE media_asset (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind        media_kind  NOT NULL,
    filename    text        NOT NULL UNIQUE,
    mime_type   text        NOT NULL,
    byte_size   bigint      NOT NULL,
    checksum    text        NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT media_size_positive CHECK (byte_size > 0)
);


-- =====================================================================
--  AUTHORED CONTENT
--  Every row below belongs to exactly one test_version and is frozen
--  once that version is published.
-- =====================================================================

CREATE TABLE test (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug                text        NOT NULL UNIQUE,
    -- current_version_id is null until the first publication. The FK is
    -- added after test_version exists; a trigger holds the two extra
    -- rules a plain FK cannot: the version must be PUBLISHED and must
    -- belong to THIS test.
    current_version_id  uuid,
    visibility          text        NOT NULL DEFAULT 'everyone',
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT test_visibility_known CHECK (visibility IN ('everyone', 'assigned')),
    CONSTRAINT test_slug_not_blank CHECK (length(btrim(slug)) > 0)
);

-- title and level live HERE, not on `test`: an attempt pins a version and
-- GET /result must render the title that version carried, not whatever the
-- test has been renamed to since.
CREATE TABLE test_version (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    test_id           uuid        NOT NULL REFERENCES test (id) ON DELETE RESTRICT,
    version           integer     NOT NULL,
    title             text        NOT NULL,
    level             student_level,
    duration_seconds  integer     NOT NULL,
    published_at      timestamptz,                 -- null while a draft
    created_at        timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT test_version_number_positive   CHECK (version > 0),
    CONSTRAINT test_version_duration_positive CHECK (duration_seconds > 0),
    CONSTRAINT test_version_title_not_blank   CHECK (length(btrim(title)) > 0),
    CONSTRAINT test_version_unique_number     UNIQUE (test_id, version),
    -- discriminator for every composite FK below
    CONSTRAINT test_version_id_self           UNIQUE (id, test_id)
);

-- POST /admin/tests/{testId}/publish takes no version selector, so at most
-- one draft may be outstanding for it to mean anything unambiguous.
CREATE UNIQUE INDEX test_version_one_draft
    ON test_version (test_id)
    WHERE published_at IS NULL;

ALTER TABLE test
    ADD CONSTRAINT test_current_version_fk
    FOREIGN KEY (current_version_id) REFERENCES test_version (id) ON DELETE RESTRICT;


CREATE TABLE test_section (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    test_version_id  uuid         NOT NULL REFERENCES test_version (id) ON DELETE CASCADE,
    ordinal          integer      NOT NULL,
    title            text         NOT NULL,        -- e.g. 'Listening — Part 1'
    type             section_type NOT NULL,
    duration_seconds integer      NOT NULL,
    navigation       nav_mode     NOT NULL,
    allow_answer_change boolean   NOT NULL,

    -- Section-level playback DEFAULTS. All three null means the OpenAPI
    -- `playback: null` — a section with no timed media. Otherwise both
    -- booleans must be present; max_plays null inside a non-null block
    -- means "unlimited".
    --
    -- These live on the section, not only on stimuli, because the
    -- section-rules screen states the caps BEFORE any stimulus loads.
    default_max_plays   integer,
    default_allow_pause boolean,
    default_allow_seek  boolean,

    CONSTRAINT section_ordinal_positive  CHECK (ordinal > 0),
    CONSTRAINT section_duration_positive CHECK (duration_seconds > 0),
    CONSTRAINT section_max_plays_positive CHECK (default_max_plays IS NULL OR default_max_plays > 0),
    CONSTRAINT section_playback_all_or_nothing CHECK (
        (default_allow_pause IS NULL AND default_allow_seek IS NULL)
        OR (default_allow_pause IS NOT NULL AND default_allow_seek IS NOT NULL)
    ),
    CONSTRAINT section_unique_ordinal UNIQUE (test_version_id, ordinal),
    CONSTRAINT section_id_version     UNIQUE (id, test_version_id)
);

-- `instructions` is an ORDERED array in the API ("Put your headphones on
-- now."). An array cannot live in a column and keep its order stable
-- across an import/export round trip, so it is a table.
CREATE TABLE section_instruction (
    test_section_id uuid    NOT NULL REFERENCES test_section (id) ON DELETE CASCADE,
    ordinal         integer NOT NULL,
    text            text    NOT NULL,

    PRIMARY KEY (test_section_id, ordinal),
    CONSTRAINT instruction_ordinal_positive CHECK (ordinal > 0),
    CONSTRAINT instruction_not_blank        CHECK (length(btrim(text)) > 0)
);


CREATE TABLE stimulus (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    test_version_id  uuid          NOT NULL REFERENCES test_version (id) ON DELETE CASCADE,
    type             stimulus_type NOT NULL,
    title            text,
    body_text        text,                          -- passage / mixed
    -- RESTRICT, not CASCADE: deleting an asset a published test cites
    -- would make a child hit Play mid-section and get a 404.
    media_asset_id   uuid REFERENCES media_asset (id) ON DELETE RESTRICT,

    -- Per-stimulus OVERRIDES. Null means "inherit the section default".
    -- Publication validation enforces that an override may only TIGHTEN
    -- the section's cap, never loosen it.
    max_plays        integer,
    allow_pause      boolean,
    allow_seek       boolean,

    CONSTRAINT stimulus_max_plays_positive CHECK (max_plays IS NULL OR max_plays > 0),
    CONSTRAINT stimulus_passage_has_text CHECK (
        type <> 'passage' OR (body_text IS NOT NULL AND media_asset_id IS NULL)
    ),
    CONSTRAINT stimulus_media_has_asset CHECK (
        type NOT IN ('audio', 'image') OR media_asset_id IS NOT NULL
    ),
    CONSTRAINT stimulus_mixed_has_both CHECK (
        type <> 'mixed' OR (body_text IS NOT NULL AND media_asset_id IS NOT NULL)
    ),
    CONSTRAINT stimulus_id_version UNIQUE (id, test_version_id)
);


CREATE TABLE question_group (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    test_version_id  uuid    NOT NULL,
    test_section_id  uuid    NOT NULL,
    stimulus_id      uuid,                          -- optional: a bare question group
    ordinal          integer NOT NULL,

    CONSTRAINT group_ordinal_positive CHECK (ordinal > 0),
    CONSTRAINT group_unique_ordinal   UNIQUE (test_section_id, ordinal),
    CONSTRAINT group_id_version       UNIQUE (id, test_version_id),

    -- Composite FKs: a group's section and stimulus must belong to the
    -- SAME version as the group. Version leakage is unrepresentable.
    CONSTRAINT group_section_fk FOREIGN KEY (test_section_id, test_version_id)
        REFERENCES test_section (id, test_version_id) ON DELETE CASCADE,
    CONSTRAINT group_stimulus_fk FOREIGN KEY (stimulus_id, test_version_id)
        REFERENCES stimulus (id, test_version_id) ON DELETE RESTRICT
);


CREATE TABLE question (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    test_version_id    uuid          NOT NULL,
    question_group_id  uuid          NOT NULL,
    -- Stable across versions, so "how does Tom do on this item over time"
    -- survives a re-publish that changes row ids.
    question_key       text          NOT NULL,
    ordinal            integer       NOT NULL,      -- position within the whole test
    prompt             text          NOT NULL,
    prompt_blocks      jsonb,
    type               question_type NOT NULL,
    points             integer       NOT NULL,

    CONSTRAINT question_points_positive  CHECK (points > 0),
    CONSTRAINT question_ordinal_positive CHECK (ordinal > 0),
    CONSTRAINT question_prompt_not_blank CHECK (length(btrim(prompt)) > 0),
    CONSTRAINT question_unique_ordinal   UNIQUE (test_version_id, ordinal),
    CONSTRAINT question_unique_key       UNIQUE (test_version_id, question_key),
    CONSTRAINT question_id_version       UNIQUE (id, test_version_id),

    CONSTRAINT question_group_fk FOREIGN KEY (question_group_id, test_version_id)
        REFERENCES question_group (id, test_version_id) ON DELETE CASCADE
);

CREATE INDEX question_key_idx ON question (question_key);


CREATE TABLE choice (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    question_id  uuid    NOT NULL REFERENCES question (id) ON DELETE CASCADE,
    ordinal      integer NOT NULL,
    label        text    NOT NULL,
    label_blocks jsonb,
    image_svg    text,
    is_correct   boolean NOT NULL,

    CONSTRAINT choice_ordinal_positive CHECK (ordinal > 0),
    CONSTRAINT choice_label_not_blank  CHECK (length(btrim(label)) > 0),
    CONSTRAINT choice_image_svg_shape CHECK (
        image_svg IS NULL OR (btrim(image_svg) ILIKE '<svg%' AND length(image_svg) <= 20000)
    ),
    CONSTRAINT choice_unique_ordinal   UNIQUE (question_id, ordinal),
    -- discriminator so response_choice can prove a choice belongs to the
    -- question it was selected for
    CONSTRAINT choice_id_question      UNIQUE (id, question_id)
);


-- ordinal preserves the order of TestDocument's tags[] across a round trip.
CREATE TABLE question_tag (
    question_id uuid    NOT NULL REFERENCES question (id) ON DELETE CASCADE,
    ordinal     integer NOT NULL,
    tag         text    NOT NULL,

    PRIMARY KEY (question_id, ordinal),
    CONSTRAINT tag_unique_per_question UNIQUE (question_id, tag),
    CONSTRAINT tag_not_blank           CHECK (length(btrim(tag)) > 0)
);


-- =====================================================================
--  ATTEMPTS
-- =====================================================================

CREATE TABLE attempt (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id       uuid           NOT NULL REFERENCES student (id) ON DELETE RESTRICT,
    -- RESTRICT: a version with attempts against it can never be deleted,
    -- or a recorded score would lose the content it was computed from.
    test_version_id  uuid           NOT NULL REFERENCES test_version (id) ON DELETE RESTRICT,
    status           attempt_status NOT NULL DEFAULT 'in_progress',
    -- Where the attempt came from. 'offline' = started with no network and
    -- adopted at sync time; attempt.id is then the client-minted uuid.
    origin           text           NOT NULL DEFAULT 'server',

    -- created_at is when POST /attempts made the row. started_at is when
    -- the FIRST section was entered — reading the brief and the section
    -- rules is untimed, so both started_at and expires_at stay null until
    -- then. Conflating the two silently charged the last section for the
    -- time spent reading.
    created_at    timestamptz NOT NULL DEFAULT now(),
    started_at    timestamptz,
    expires_at    timestamptz,
    submitted_at  timestamptz,

    current_section_id   uuid,
    current_question_id  uuid,

    -- Score cache. Null while running, non-null once finished. A cache of
    -- a pure function over frozen content, so a rescore is always safe.
    points_earned    integer,
    points_possible  integer,
    percentage       numeric(5,2),
    answered_count   integer,
    unanswered_count integer,
    correct_count    integer,
    incorrect_count  integer,
    question_count   integer,

    CONSTRAINT attempt_id_version UNIQUE (id, test_version_id),
    CONSTRAINT attempt_origin_known CHECK (origin IN ('server', 'offline')),

    CONSTRAINT attempt_position_section_fk FOREIGN KEY (current_section_id, test_version_id)
        REFERENCES test_section (id, test_version_id) ON DELETE RESTRICT,
    CONSTRAINT attempt_position_question_fk FOREIGN KEY (current_question_id, test_version_id)
        REFERENCES question (id, test_version_id) ON DELETE RESTRICT,

    -- The clock is all-or-nothing: an attempt is either untimed (not yet
    -- entered) or fully timed. There is no half-started state.
    CONSTRAINT attempt_clock_paired CHECK (
        (started_at IS NULL) = (expires_at IS NULL)
    ),
    CONSTRAINT attempt_expiry_after_start CHECK (
        expires_at IS NULL OR expires_at > started_at
    ),

    CONSTRAINT attempt_running_is_ungraded CHECK (
        status <> 'in_progress' OR (
            submitted_at IS NULL AND points_earned IS NULL AND points_possible IS NULL
            AND percentage IS NULL AND answered_count IS NULL AND unanswered_count IS NULL
            AND correct_count IS NULL AND incorrect_count IS NULL AND question_count IS NULL
        )
    ),
    CONSTRAINT attempt_finished_is_graded CHECK (
        status = 'in_progress' OR (
            submitted_at IS NOT NULL AND points_earned IS NOT NULL AND points_possible IS NOT NULL
            AND percentage IS NOT NULL AND answered_count IS NOT NULL AND unanswered_count IS NOT NULL
            AND correct_count IS NOT NULL AND incorrect_count IS NOT NULL AND question_count IS NOT NULL
        )
    ),
    -- An expired attempt is finalized AT its deadline, never at the moment
    -- the late request happened to arrive.
    CONSTRAINT attempt_expired_pins_deadline CHECK (
        status <> 'expired' OR submitted_at = expires_at
    ),
    CONSTRAINT attempt_counts_reconcile CHECK (
        status = 'in_progress' OR (
            correct_count + incorrect_count = answered_count
            AND answered_count + unanswered_count = question_count
        )
    ),
    CONSTRAINT attempt_points_sane CHECK (
        status = 'in_progress' OR (points_earned BETWEEN 0 AND points_possible)
    )
);

-- "Start" and "resume" are the same call because of this index: a second
-- in-progress attempt cannot exist, so a double-tapped Start button races
-- into a constraint rather than into two attempts.
CREATE UNIQUE INDEX attempt_one_active
    ON attempt (student_id, test_version_id)
    WHERE status = 'in_progress';

-- GET /attempts — finished history, newest first, keyset paginated.
CREATE INDEX attempt_history_idx
    ON attempt (student_id, submitted_at DESC, id)
    WHERE status <> 'in_progress';

-- GET /tests — per-test standing: in-progress lookup and best-attempt.
CREATE INDEX attempt_standing_idx
    ON attempt (student_id, test_version_id, status, percentage DESC, submitted_at DESC);


CREATE TABLE attempt_section (
    attempt_id       uuid NOT NULL,
    test_section_id  uuid NOT NULL,
    test_version_id  uuid NOT NULL,

    entered_at    timestamptz NOT NULL DEFAULT now(),
    expires_at    timestamptz NOT NULL,
    completed_at  timestamptz,

    points_earned    integer,
    points_possible  integer,
    answered_count   integer,
    unanswered_count integer,
    correct_count    integer,
    incorrect_count  integer,

    PRIMARY KEY (attempt_id, test_section_id),

    CONSTRAINT attempt_section_attempt_fk FOREIGN KEY (attempt_id, test_version_id)
        REFERENCES attempt (id, test_version_id) ON DELETE CASCADE,
    CONSTRAINT attempt_section_section_fk FOREIGN KEY (test_section_id, test_version_id)
        REFERENCES test_section (id, test_version_id) ON DELETE RESTRICT,

    CONSTRAINT attempt_section_expiry_after_entry CHECK (expires_at > entered_at),
    -- Completion implies the WHOLE breakdown exists and reconciles. Without
    -- the IS NOT NULL half, all-NULL columns make the arithmetic evaluate to
    -- NULL, and a CHECK evaluating to NULL passes -- so a section the
    -- database called complete could carry no numbers at all. All six are
    -- guarded, not only the three the arithmetic mentions: the per-section
    -- breakdown reads points_earned off a completed section, and a guard
    -- covering half its columns is the same fail-open shape three columns
    -- over. Mirrors attempt_finished_is_graded on the attempt table above.
    --
    -- answered_count + unanswered_count is NOT reconciled against a total
    -- here the way attempt_counts_reconcile uses question_count: this table
    -- has no per-section question total to check against, and inventing a
    -- column to make the symmetry work would be adding schema to satisfy a
    -- constraint rather than a requirement.
    CONSTRAINT attempt_section_counts_reconcile CHECK (
        completed_at IS NULL OR (
            points_earned IS NOT NULL AND points_possible IS NOT NULL
            AND answered_count IS NOT NULL AND unanswered_count IS NOT NULL
            AND correct_count IS NOT NULL AND incorrect_count IS NOT NULL
            AND correct_count + incorrect_count = answered_count
        )
    ),
    -- The pair above guards a COMPLETED section's breakdown; these two guard
    -- the OPEN side, mirroring attempt_running_is_ungraded and
    -- attempt_points_sane on the attempt table. Without them an open
    -- attempt_section (completed_at IS NULL) could carry any numbers at all
    -- -- verified accepted before this pair existed: correct_count=9,
    -- incorrect_count=9, answered_count=1 on a section nobody has finished.
    CONSTRAINT attempt_section_running_is_ungraded CHECK (
        completed_at IS NOT NULL OR (
            points_earned IS NULL AND points_possible IS NULL
            AND answered_count IS NULL AND unanswered_count IS NULL
            AND correct_count IS NULL AND incorrect_count IS NULL
        )
    ),
    CONSTRAINT attempt_section_points_sane CHECK (
        completed_at IS NULL OR (points_earned BETWEEN 0 AND points_possible)
    )
);

-- Makes "409 previous section still open" enforceable rather than advisory.
CREATE UNIQUE INDEX attempt_section_one_open
    ON attempt_section (attempt_id)
    WHERE completed_at IS NULL;


-- The highest offline-journal eventSeq already applied to an attempt.
-- Events at or below it are never replayed, so a retried or overlapping
-- POST /attempts/offline-sync cannot double-count a play or an answer.
CREATE TABLE offline_journal_cursor (
    attempt_id      uuid PRIMARY KEY REFERENCES attempt (id) ON DELETE CASCADE,
    last_event_seq  integer     NOT NULL,
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT journal_cursor_non_negative CHECK (last_event_seq >= 0)
);


CREATE TABLE response (
    attempt_id       uuid NOT NULL,
    question_id      uuid NOT NULL,
    test_version_id  uuid NOT NULL,

    -- Ordering identity. seq is monotonic WITHIN one install and says
    -- nothing across installs; answered_at is display text and is never
    -- consulted for ordering or expiry.
    client_instance_id text    NOT NULL,
    client_seq         bigint  NOT NULL,
    answered_at        timestamptz,
    time_spent_ms      integer,
    updated_at         timestamptz NOT NULL DEFAULT now(),

    PRIMARY KEY (attempt_id, question_id),

    -- Together these make an answer to a question from a DIFFERENT version
    -- of this test impossible to record. Plain single-column FKs would
    -- happily accept one.
    CONSTRAINT response_attempt_fk FOREIGN KEY (attempt_id, test_version_id)
        REFERENCES attempt (id, test_version_id) ON DELETE CASCADE,
    CONSTRAINT response_question_fk FOREIGN KEY (question_id, test_version_id)
        REFERENCES question (id, test_version_id) ON DELETE RESTRICT,

    CONSTRAINT response_seq_non_negative CHECK (client_seq >= 0),
    CONSTRAINT response_time_non_negative CHECK (time_spent_ms IS NULL OR time_spent_ms >= 0)
);

-- A response row is NEVER deleted, even when the student clears an answer:
-- the row survives with zero response_choice children so the clear itself
-- keeps its place in the sequence. Deleting it would let a stale retry of
-- the previous answer look new.

-- One RESPONSE holds only the winning device's seq. This table remembers
-- every device's high-water mark, so when a second iPad takes over and
-- then the first one flushes a queued write, that write is still correctly
-- judged stale for ITS instance.
CREATE TABLE response_client_cursor (
    attempt_id          uuid   NOT NULL,
    question_id         uuid   NOT NULL,
    client_instance_id  text   NOT NULL,
    last_seq            bigint NOT NULL,
    updated_at          timestamptz NOT NULL DEFAULT now(),

    PRIMARY KEY (attempt_id, question_id, client_instance_id),
    CONSTRAINT cursor_response_fk FOREIGN KEY (attempt_id, question_id)
        REFERENCES response (attempt_id, question_id) ON DELETE CASCADE,
    CONSTRAINT cursor_seq_non_negative CHECK (last_seq >= 0)
);


CREATE TABLE response_choice (
    attempt_id   uuid NOT NULL,
    question_id  uuid NOT NULL,
    choice_id    uuid NOT NULL,

    PRIMARY KEY (attempt_id, question_id, choice_id),

    CONSTRAINT response_choice_response_fk FOREIGN KEY (attempt_id, question_id)
        REFERENCES response (attempt_id, question_id) ON DELETE CASCADE,
    -- Closes the hole a TEXT[] of choice ids could never close: you cannot
    -- select a choice belonging to a different question.
    CONSTRAINT response_choice_choice_fk FOREIGN KEY (choice_id, question_id)
        REFERENCES choice (id, question_id) ON DELETE RESTRICT
);


-- The counter that makes "each recording plays once" real. It guards the
-- BYTES, not just an endpoint: POST /play increments this and only then
-- issues a signed short-lived URL, and the runner payload carries no
-- mediaUrl for a capped stimulus.
CREATE TABLE stimulus_play (
    attempt_id       uuid    NOT NULL,
    stimulus_id      uuid    NOT NULL,
    test_version_id  uuid    NOT NULL,
    play_count       integer NOT NULL DEFAULT 0,
    last_played_at   timestamptz,

    PRIMARY KEY (attempt_id, stimulus_id),

    CONSTRAINT play_attempt_fk FOREIGN KEY (attempt_id, test_version_id)
        REFERENCES attempt (id, test_version_id) ON DELETE CASCADE,
    CONSTRAINT play_stimulus_fk FOREIGN KEY (stimulus_id, test_version_id)
        REFERENCES stimulus (id, test_version_id) ON DELETE RESTRICT,

    CONSTRAINT play_count_non_negative CHECK (play_count >= 0)
);


-- =====================================================================
--  ADMIN AUDIT
-- =====================================================================

-- Audit identity comes from the admin's OIDC subject, independently of a
-- student profile. Resource identifiers are text so records can name both
-- UUID-backed resources and external resources. No foreign keys: history
-- must survive resource deletion. Updates and deletes are rejected below.
CREATE TABLE admin_audit_log (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_subject  text        NOT NULL,
    action         text        NOT NULL,
    resource_type  text        NOT NULL,
    resource_id    text        NOT NULL,
    metadata       jsonb       NOT NULL DEFAULT '{}'::jsonb,
    created_at     timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT admin_audit_admin_subject_not_blank CHECK (length(btrim(admin_subject)) > 0),
    CONSTRAINT admin_audit_action_not_blank        CHECK (length(btrim(action)) > 0),
    CONSTRAINT admin_audit_resource_type_not_blank CHECK (length(btrim(resource_type)) > 0),
    CONSTRAINT admin_audit_resource_id_not_blank   CHECK (length(btrim(resource_id)) > 0)
);


-- =====================================================================
--  DURABILITY
-- =====================================================================

-- Everything the server could not apply. Written BEFORE the error is
-- returned, so a validation bug is a visible queue rather than silent
-- data loss.
--
-- Three deliberate departures from the rest of this schema:
--   * raw_body is TEXT, not jsonb — the whole point is retaining bodies
--     that failed to PARSE, which jsonb cannot hold.
--   * attempt_id is text with NO foreign key — a malformed body may name
--     an attempt that does not exist, or nothing resolvable at all.
--   * nothing here is validated. This is the one table whose job is to
--     accept garbage.
CREATE TABLE failed_write (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    attempt_id      text,
    route           text        NOT NULL,
    reason          text        NOT NULL,
    raw_body        text        NOT NULL,
    byte_size       integer,
    client_version  text,
    client_instance_id text,
    received_at     timestamptz NOT NULL DEFAULT now(),
    replayed_at     timestamptz
);

CREATE INDEX failed_write_recent_idx   ON failed_write (received_at DESC, id);
CREATE INDEX failed_write_attempt_idx  ON failed_write (attempt_id, received_at DESC, id);
CREATE INDEX failed_write_pending_idx  ON failed_write (received_at DESC, id) WHERE replayed_at IS NULL;


-- =====================================================================
--  IMMUTABILITY
--  A published version and every row beneath it are frozen. Without this
--  an author could edit a question after a child had been scored on it.
--  Admin audit records are append-only, regardless of publication state.
-- =====================================================================

CREATE OR REPLACE FUNCTION reject_admin_audit_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'admin audit records are immutable (attempted %)', TG_OP
        USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER admin_audit_log_immutable
    BEFORE UPDATE OR DELETE ON admin_audit_log
    FOR EACH ROW EXECUTE FUNCTION reject_admin_audit_change();


CREATE OR REPLACE FUNCTION reject_published_content_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    v_id uuid;
    is_published boolean;
BEGIN
    v_id := COALESCE(
        CASE TG_TABLE_NAME
            WHEN 'test_version' THEN COALESCE(OLD.id, NEW.id)
            ELSE COALESCE(OLD.test_version_id, NEW.test_version_id)
        END,
        NULL
    );

    SELECT published_at IS NOT NULL INTO is_published
      FROM test_version WHERE id = v_id;

    IF is_published THEN
        RAISE EXCEPTION
            'test_version % is published and immutable (attempted % on %)',
            v_id, TG_OP, TG_TABLE_NAME
            USING ERRCODE = 'restrict_violation';
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;

-- Publication itself is the one permitted transition on test_version, so
-- that table gets a narrower guard than its children.
CREATE OR REPLACE FUNCTION reject_published_version_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.published_at IS NOT NULL THEN
        RAISE EXCEPTION 'test_version % is published and immutable', OLD.id
            USING ERRCODE = 'restrict_violation';
    END IF;
    -- COALESCE, not NEW: this trigger is BEFORE UPDATE OR DELETE, and on a
    -- DELETE, NEW is NULL. A BEFORE ROW trigger returning NULL cancels the
    -- row operation, so RETURN NEW here would silently swallow every DELETE
    -- of a draft version instead of performing it.
    RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER test_version_immutable
    BEFORE UPDATE OR DELETE ON test_version
    FOR EACH ROW EXECUTE FUNCTION reject_published_version_change();

CREATE TRIGGER test_section_immutable
    BEFORE INSERT OR UPDATE OR DELETE ON test_section
    FOR EACH ROW EXECUTE FUNCTION reject_published_content_change();

CREATE TRIGGER stimulus_immutable
    BEFORE INSERT OR UPDATE OR DELETE ON stimulus
    FOR EACH ROW EXECUTE FUNCTION reject_published_content_change();

CREATE TRIGGER question_group_immutable
    BEFORE INSERT OR UPDATE OR DELETE ON question_group
    FOR EACH ROW EXECUTE FUNCTION reject_published_content_change();

CREATE TRIGGER question_immutable
    BEFORE INSERT OR UPDATE OR DELETE ON question
    FOR EACH ROW EXECUTE FUNCTION reject_published_content_change();


-- section_instruction, choice and question_tag reach their version through
-- a parent, so they get a lookup of their own.
CREATE OR REPLACE FUNCTION reject_published_descendant_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    is_published boolean;
BEGIN
    CASE TG_TABLE_NAME
        WHEN 'section_instruction' THEN
            SELECT tv.published_at IS NOT NULL INTO is_published
              FROM test_section ts JOIN test_version tv ON tv.id = ts.test_version_id
             WHERE ts.id = COALESCE(OLD.test_section_id, NEW.test_section_id);
        ELSE
            SELECT tv.published_at IS NOT NULL INTO is_published
              FROM question q JOIN test_version tv ON tv.id = q.test_version_id
             WHERE q.id = COALESCE(OLD.question_id, NEW.question_id);
    END CASE;

    IF is_published THEN
        RAISE EXCEPTION 'content belongs to a published version and is immutable (% on %)',
            TG_OP, TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER section_instruction_immutable
    BEFORE INSERT OR UPDATE OR DELETE ON section_instruction
    FOR EACH ROW EXECUTE FUNCTION reject_published_descendant_change();

CREATE TRIGGER choice_immutable
    BEFORE INSERT OR UPDATE OR DELETE ON choice
    FOR EACH ROW EXECUTE FUNCTION reject_published_descendant_change();

CREATE TRIGGER question_tag_immutable
    BEFORE INSERT OR UPDATE OR DELETE ON question_tag
    FOR EACH ROW EXECUTE FUNCTION reject_published_descendant_change();


-- current_version_id must point at a PUBLISHED version of the SAME test.
-- A composite FK cannot express the published half.
CREATE OR REPLACE FUNCTION check_current_version() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    ok boolean;
BEGIN
    IF NEW.current_version_id IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT tv.test_id = NEW.id AND tv.published_at IS NOT NULL INTO ok
      FROM test_version tv WHERE tv.id = NEW.current_version_id;

    IF NOT COALESCE(ok, false) THEN
        RAISE EXCEPTION
            'current_version_id must be a published version of this test'
            USING ERRCODE = 'check_violation';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER test_current_version_check
    BEFORE INSERT OR UPDATE OF current_version_id ON test
    FOR EACH ROW EXECUTE FUNCTION check_current_version();


-- =====================================================================
--  PUBLICATION VALIDATION
--  Cross-row rules no column constraint can express. Run by
--  POST /admin/tests/{testId}/publish; each violation becomes one entry
--  in the 422 `violations[]` array.
-- =====================================================================

CREATE OR REPLACE VIEW publication_violation AS
    -- every question needs at least two choices
    SELECT q.test_version_id, q.id AS question_id, NULL::uuid AS section_id,
           'too_few_choices' AS rule,
           'Question ' || q.ordinal || ' has ' || count(c.id) || ' choice(s); at least 2 are required' AS detail
      FROM question q LEFT JOIN choice c ON c.question_id = q.id
     GROUP BY q.test_version_id, q.id, q.ordinal
    HAVING count(c.id) < 2

    UNION ALL
    -- single_choice needs exactly one correct choice; multi_choice at least one
    SELECT q.test_version_id, q.id, NULL::uuid,
           'wrong_correct_count',
           'Question ' || q.ordinal || ' is ' || q.type || ' but has '
           || count(c.id) FILTER (WHERE c.is_correct) || ' correct choice(s)'
      FROM question q LEFT JOIN choice c ON c.question_id = q.id
     GROUP BY q.test_version_id, q.id, q.ordinal, q.type
    HAVING (q.type = 'single_choice' AND count(c.id) FILTER (WHERE c.is_correct) <> 1)
        OR (q.type = 'multi_choice'  AND count(c.id) FILTER (WHERE c.is_correct) < 1)

    UNION ALL
    -- a stimulus override may only TIGHTEN the section default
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
    -- section durations must add up to the test's own duration
    SELECT tv.id, NULL::uuid, NULL::uuid,
           'duration_mismatch',
           'Sections total ' || COALESCE(sum(ts.duration_seconds), 0)
           || 's but the test declares ' || tv.duration_seconds || 's'
      FROM test_version tv LEFT JOIN test_section ts ON ts.test_version_id = tv.id
     GROUP BY tv.id, tv.duration_seconds
    HAVING COALESCE(sum(ts.duration_seconds), 0) <> tv.duration_seconds

    UNION ALL
    -- B6 (external review, migration 1004): an image (plain, or mixed-media
    -- resolving to an image) that ends up capped can never be viewed -- the
    -- runner only ever grants access to a CAPPED stimulus's bytes through
    -- the claim-then-play flow (`POST /play`), which no image UI
    -- implements. The effective cap is the section default UNLESS the
    -- stimulus overrides it, the same COALESCE `media-play.repository.ts`'s
    -- `isFilenameCapped` already uses.
    SELECT s.test_version_id, NULL::uuid, ts.id,
           'capped_image_unviewable',
           'A capped image stimulus in section ' || ts.title || ' cannot be presented by the runner'
      FROM stimulus s
      JOIN question_group g   ON g.stimulus_id = s.id
      JOIN test_section ts    ON ts.id = g.test_section_id
      LEFT JOIN media_asset ma ON ma.id = s.media_asset_id
     WHERE COALESCE(s.max_plays, ts.default_max_plays) IS NOT NULL
       AND (s.type = 'image' OR (s.type = 'mixed' AND ma.kind = 'image'));

-- `missing_media_asset` is absent by construction: stimulus.media_asset_id
-- is a real foreign key, so an unresolvable asset cannot be stored in the
-- first place and never reaches publication.

-- =====================================================================
--  REMINDER SUBSCRIPTION
--  One Web Push subscription per student for the daily practice reminder
--  (PUT/DELETE /me/reminders). Written only by the repository; the
--  scheduler reads it.
-- =====================================================================

CREATE TABLE reminder_subscription (
    student_id    uuid        PRIMARY KEY REFERENCES student (id) ON DELETE CASCADE,
    endpoint      text        NOT NULL,
    p256dh        text        NOT NULL,
    auth          text        NOT NULL,
    timezone      text        NOT NULL,
    locale        text        NOT NULL DEFAULT 'en',
    hour          smallint    NOT NULL,
    minute        smallint    NOT NULL,
    -- The student's LOCAL calendar date of the last reminder sent (or claimed).
    -- A date, not a timestamp: "once per local day" is the rule.
    last_sent_on  date,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT reminder_endpoint_https     CHECK (endpoint LIKE 'https://%'),
    CONSTRAINT reminder_keys_not_blank     CHECK (length(btrim(p256dh)) > 0 AND length(btrim(auth)) > 0),
    CONSTRAINT reminder_timezone_not_blank CHECK (length(btrim(timezone)) > 0),
    CONSTRAINT reminder_locale_known       CHECK (locale IN ('de', 'en', 'es', 'fr', 'it', 'ja')),
    CONSTRAINT reminder_hour_range         CHECK (hour BETWEEN 0 AND 23),
    CONSTRAINT reminder_minute_range       CHECK (minute BETWEEN 0 AND 59)
);

-- One browser belongs to one student at a time; the repository evicts the
-- previous holder when a second student subscribes from the same phone.
CREATE UNIQUE INDEX reminder_subscription_endpoint_key ON reminder_subscription (endpoint);

COMMIT;


-- Math generation workflow records are mutable and never student-visible.
CREATE TABLE math_problem_template (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    version text NOT NULL,
    family text NOT NULL,
    parameters jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (name, version)
);

CREATE TABLE ai_generation_request (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    template_id uuid REFERENCES math_problem_template (id) ON DELETE RESTRICT,
    parameters jsonb NOT NULL,
    provider text NOT NULL,
    model text NOT NULL,
    prompt_template_version text NOT NULL,
    seed text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed')),
    claim_token uuid,
    lease_expires_at timestamptz,
    CONSTRAINT ai_generation_request_lease CHECK (
        (status = 'processing' AND claim_token IS NOT NULL AND lease_expires_at IS NOT NULL)
        OR (status <> 'processing' AND claim_token IS NULL AND lease_expires_at IS NULL)
    )
);

CREATE INDEX ai_generation_request_pending_idx ON ai_generation_request (created_at, id)
    WHERE status <> 'completed';

-- Rebuild the verified MathAst fields. Provider annotations, including fields
-- attached to nested operands, are evidence only and do not identify the math.
CREATE FUNCTION math_candidate_expression(node jsonb, depth integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
DECLARE
    kind text := node->>'kind';
    lhs jsonb;
    rhs jsonb;
BEGIN
    IF depth > 32 THEN
        RETURN NULL;
    END IF;
    CASE
        WHEN kind = 'integer' AND jsonb_typeof(node->'value') = 'number' THEN
            RETURN jsonb_build_object('kind', kind, 'value', trim_scale((node->>'value')::numeric));
        WHEN kind = 'fraction' AND jsonb_typeof(node->'numerator') = 'number'
                               AND jsonb_typeof(node->'denominator') = 'number' THEN
            RETURN jsonb_build_object('kind', kind, 'numerator', trim_scale((node->>'numerator')::numeric),
                                      'denominator', trim_scale((node->>'denominator')::numeric));
        WHEN kind = 'variable' AND jsonb_typeof(node->'name') = 'string' THEN
            RETURN jsonb_build_object('kind', kind, 'name', node->'name');
        WHEN kind IN ('add', 'subtract', 'multiply', 'divide', 'power', 'equation') THEN
            lhs := math_candidate_expression(node->'left', depth + 1);
            rhs := math_candidate_expression(node->'right', depth + 1);
            IF lhs IS NOT NULL AND rhs IS NOT NULL THEN
                RETURN jsonb_build_object('kind', kind, 'left', lhs, 'right', rhs);
            END IF;
        ELSE RETURN NULL;
    END CASE;
    RETURN NULL;
END;
$$;

CREATE FUNCTION math_candidate_content_hash(spec jsonb) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
    SELECT encode(sha256(convert_to(jsonb_build_array(spec->'family', expression)::text, 'UTF8')), 'hex')
      FROM math_candidate_expression(spec->'expression') expression
     WHERE expression IS NOT NULL AND spec->>'family' IN
           ('fraction_addition', 'percentage_of_quantity', 'ratio', 'linear_equation',
            'rectangle_area', 'triangle_third_angle');
$$;

CREATE TABLE ai_generation_candidate (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    request_id uuid NOT NULL REFERENCES ai_generation_request (id) ON DELETE RESTRICT,
    canonical_spec jsonb NOT NULL,
    content_hash text NOT NULL UNIQUE CHECK (length(btrim(content_hash)) > 0),
    approved_content_hash text,
    -- Historical rows and failed outcomes can lack a validated presentation.
    prompt_blocks jsonb CHECK (jsonb_typeof(prompt_blocks) = 'array'),
    choices jsonb CHECK (jsonb_typeof(choices) = 'array'),
    solution_blocks jsonb CHECK (jsonb_typeof(solution_blocks) = 'array'),
    CONSTRAINT ai_generation_candidate_presentation CHECK (
        num_nonnulls(prompt_blocks, choices, solution_blocks) IN (0, 3)
    ),
    raw_response jsonb,
    validator_reports jsonb,
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'approved', 'rejected', 'regeneration_requested')),
    reviewer_subject text,
    reviewed_at timestamptz,
    test_version_id uuid REFERENCES test_version (id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION enforce_math_candidate_transition() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'draft' THEN
            RAISE EXCEPTION 'invalid candidate status transition to %', NEW.status USING ERRCODE = 'check_violation';
        END IF;
    ELSIF NEW.status <> OLD.status AND NOT (
        (OLD.status = 'draft' AND NEW.status IN ('in_review', 'rejected')) OR
        (OLD.status = 'in_review' AND NEW.status IN ('approved', 'rejected', 'regeneration_requested')) OR
        (OLD.status = 'regeneration_requested' AND NEW.status = 'draft')
    ) THEN
        RAISE EXCEPTION 'invalid candidate status transition from % to %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER ai_generation_candidate_transition
    BEFORE INSERT OR UPDATE OF status ON ai_generation_candidate
    FOR EACH ROW EXECUTE FUNCTION enforce_math_candidate_transition();

-- Review decisions are written by both the standalone repository and the HTTP
-- audit transaction. Enforce ownership and release rejected problems for both.
CREATE FUNCTION apply_math_candidate_review_identity() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status = 'rejected' THEN
        NEW.content_hash := 'failure:' || NEW.id::text;
    ELSIF NEW.status = 'approved' AND NEW.validator_reports #> '{validation,valid}' = 'true'::jsonb
          AND NEW.content_hash IS DISTINCT FROM math_candidate_content_hash(NEW.canonical_spec) THEN
        RAISE EXCEPTION 'candidate does not own its canonical math identity' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER ai_generation_candidate_review_identity
    BEFORE UPDATE OF status ON ai_generation_candidate
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION apply_math_candidate_review_identity();

-- The deduplication hash identifies the expression. Approval also covers the
-- source, full spec, rendered choices, prompt, and solution the reviewer saw.
CREATE FUNCTION math_candidate_review_hash(c ai_generation_candidate) RETURNS text
LANGUAGE sql STABLE STRICT PARALLEL SAFE AS $$
    SELECT encode(sha256(convert_to(jsonb_build_array(c.request_id, c.canonical_spec,
           c.prompt_blocks, c.choices, c.solution_blocks)::text, 'UTF8')), 'hex');
$$;

CREATE FUNCTION record_math_candidate_approval() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.approved_content_hash := math_candidate_review_hash(NEW);
    RETURN NEW;
END;
$$;

CREATE TRIGGER ai_generation_candidate_approval
    BEFORE UPDATE OF status ON ai_generation_candidate
    FOR EACH ROW WHEN (NEW.status = 'approved' AND OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION record_math_candidate_approval();

CREATE TABLE question_math (
    question_id uuid PRIMARY KEY REFERENCES question (id) ON DELETE CASCADE,
    source_candidate_id uuid REFERENCES ai_generation_candidate (id) ON DELETE RESTRICT,
    canonical_spec jsonb NOT NULL,
    answer_spec jsonb NOT NULL,
    solution_blocks jsonb NOT NULL,
    after_test_solution_hash bytea,
    verification_version text NOT NULL,
    content_hash text NOT NULL
);

-- Check both parents on UPDATE to prevent moving metadata into or out of a
-- published version by changing question_id.
CREATE FUNCTION reject_published_math_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM question q JOIN test_version tv ON tv.id = q.test_version_id
        WHERE tv.published_at IS NOT NULL AND
          (q.id = CASE WHEN TG_OP <> 'INSERT' THEN OLD.question_id END OR
           q.id = CASE WHEN TG_OP <> 'DELETE' THEN NEW.question_id END)
    ) THEN
        RAISE EXCEPTION 'math content belongs to a published version and is immutable (% on %)', TG_OP, TG_TABLE_NAME
            USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER question_math_immutable
    BEFORE INSERT OR UPDATE OR DELETE ON question_math
    FOR EACH ROW EXECUTE FUNCTION reject_published_math_change();

CREATE FUNCTION math_question_solution_hash(q question, solution jsonb) RETURNS bytea
LANGUAGE sql STABLE STRICT PARALLEL SAFE AS $$
    SELECT sha256(convert_to(jsonb_build_array(q.prompt, q.prompt_blocks, q.type,
               (SELECT jsonb_agg(jsonb_build_array(c.label, c.label_blocks, c.image_svg, c.is_correct)
                                 ORDER BY c.ordinal) FROM choice c WHERE c.question_id = q.id),
               solution)::text, 'UTF8'));
$$;

-- Migration 1018 (quiz authoring), mirrored from packages/db/migrations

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
  

-- =====================================================================
-- Assignment. Read by the library, the brief, attempt start and the offline
-- bundle when test.visibility = 'assigned'; never when resuming an attempt. Offline
-- sync may adopt a new attempt only for a visible quiz or an issued bundle. due_date is a calendar day, shown and never enforced.
-- assigned_by is the admin subject (a claim, not a foreign key).
-- =====================================================================

CREATE TABLE test_assignment (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    test_id      uuid        NOT NULL REFERENCES test (id) ON DELETE CASCADE,
    student_id   uuid        NOT NULL REFERENCES student (id) ON DELETE CASCADE,
    due_date     date,
    assigned_by  text        NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT test_assignment_unique UNIQUE (test_id, student_id),
    CONSTRAINT test_assignment_assigned_by_not_blank CHECK (length(btrim(assigned_by)) > 0)
);
CREATE INDEX test_assignment_student_idx ON test_assignment (student_id);

-- An offline bundle handed to a learner for one test version. Written only
-- after the visibility check passes; lets that learner's offline attempt be
-- adopted on sync even if the quiz is hidden from them in the meantime.
CREATE TABLE offline_bundle_issue (
    student_id       uuid        NOT NULL REFERENCES student (id) ON DELETE CASCADE,
    test_version_id  uuid        NOT NULL REFERENCES test_version (id) ON DELETE CASCADE,
    issued_at        timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (student_id, test_version_id)
);
