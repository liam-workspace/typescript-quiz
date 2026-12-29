/* eslint-disable camelcase, typescript/no-unsafe-call, typescript/no-unsafe-member-access */
exports.shorthands = undefined

// Personal API tokens for the MCP gateway and scripts. Only a SHA-256 of each
// token is stored: the token is 256 random bits, so a fast hash is enough.
exports.up = (pgm) => {
  pgm.sql(`
CREATE TABLE api_token (
    id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_sub    text        NOT NULL,
    name         text        NOT NULL,
    token_hash   text        NOT NULL UNIQUE,
    created_at   timestamptz NOT NULL,
    expires_at   timestamptz NOT NULL,
    last_used_at timestamptz,
    revoked_at   timestamptz,

    CONSTRAINT api_token_owner_not_blank CHECK (length(btrim(owner_sub)) > 0),
    CONSTRAINT api_token_name_length CHECK (length(btrim(name)) BETWEEN 1 AND 100),
    CONSTRAINT api_token_hash_shape CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT api_token_lifetime CHECK (expires_at > created_at)
);

CREATE INDEX api_token_owner_idx ON api_token (owner_sub, created_at DESC);
  `)
}

exports.down = (pgm) => {
  pgm.sql(`DROP TABLE api_token;`)
}
