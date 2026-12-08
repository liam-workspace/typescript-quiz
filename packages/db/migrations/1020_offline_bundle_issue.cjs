/* eslint-disable camelcase, typescript/no-unsafe-call, typescript/no-unsafe-member-access */
exports.shorthands = undefined

exports.up = (pgm) => {
  pgm.sql(`
-- An offline bundle handed to a learner for one test version. Written only
-- after the visibility check passes; lets that learner's offline attempt be
-- adopted on sync even if the quiz is hidden from them in the meantime.
CREATE TABLE offline_bundle_issue (
    student_id       uuid        NOT NULL REFERENCES student (id) ON DELETE CASCADE,
    test_version_id  uuid        NOT NULL REFERENCES test_version (id) ON DELETE CASCADE,
    issued_at        timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (student_id, test_version_id)
);
  `)
}

exports.down = (pgm) => {
  pgm.sql(`
DROP TABLE offline_bundle_issue;
  `)
}
