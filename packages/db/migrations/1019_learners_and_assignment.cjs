/* eslint-disable camelcase, typescript/no-unsafe-call, typescript/no-unsafe-member-access */
exports.shorthands = undefined

exports.up = (pgm) => {
  pgm.sql(`
-- A paused learner (NULL = active): the quiz API refuses every learner route.
ALTER TABLE student ADD COLUMN disabled_at timestamptz;

-- 'assigned' hides the quiz from every learner without a test_assignment row.
ALTER TABLE test
    ADD COLUMN visibility text NOT NULL DEFAULT 'everyone',
    ADD CONSTRAINT test_visibility_known CHECK (visibility IN ('everyone', 'assigned'));

-- due_date is a calendar day: shown to the learner, never enforced.
-- assigned_by is the admin subject (a claim, not a foreign key).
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
  `)
}

exports.down = (pgm) => {
  pgm.sql(`
DROP TABLE test_assignment;
ALTER TABLE test DROP CONSTRAINT test_visibility_known, DROP COLUMN visibility;
ALTER TABLE student DROP COLUMN disabled_at;
  `)
}
