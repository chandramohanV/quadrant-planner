-- The owner's own sign-in, replacing the shared password, and its sessions (signed-in devices and AI-assistant tokens).
-- Only SHA-256 hashes of tokens are stored.
CREATE TABLE account (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_iterations INTEGER NOT NULL,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('app', 'token')),
  label TEXT NOT NULL,
  created INTEGER NOT NULL,
  expires INTEGER
);
