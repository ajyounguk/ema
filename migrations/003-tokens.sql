-- 003-tokens: named, scoped MCP tokens, one per client. Created and revoked in the UI only.
-- The secret is shown once at creation; only its SHA-256 is stored (it is 32 random bytes, so a fast hash is enough).

CREATE TABLE token (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,          -- the actor in the activity log, e.g. films
  hash         TEXT NOT NULL UNIQUE,   -- hex SHA-256 of the secret
  hint         TEXT NOT NULL,          -- the secret's last 4 characters, to tell tokens apart
  access       TEXT NOT NULL CHECK (access IN ('read', 'write', 'config')), -- each level includes the ones before
  boards       TEXT,                   -- JSON array of board ids; NULL = every board
  created_at   TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at   TEXT
);
-- One live token per name; a revoked token's name can be used again (same client, new secret).
CREATE UNIQUE INDEX token_name_live ON token(name) WHERE revoked_at IS NULL;
