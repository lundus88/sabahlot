-- Local/controlled preview schema only. Do not apply remotely in this sprint.
-- OAuth handshake secret is short-lived, server-side, single-use. Session tokens
-- are never stored in plaintext and never returned to the JavaScript client.
CREATE TABLE preview_oauth_attempts (
  state_hash TEXT PRIMARY KEY CHECK (length(state_hash) = 43),
  browser_hash TEXT NOT NULL CHECK (length(browser_hash) = 43),
  verifier TEXT NOT NULL CHECK (length(verifier) = 43),
  nonce TEXT NOT NULL CHECK (length(nonce) = 43),
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX preview_oauth_expiry ON preview_oauth_attempts(expires_at);
CREATE TABLE preview_sessions (
  token_hash TEXT PRIMARY KEY CHECK (length(token_hash) = 43),
  owner_id TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 160),
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX preview_sessions_expiry ON preview_sessions(expires_at);
