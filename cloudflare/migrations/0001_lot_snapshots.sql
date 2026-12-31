-- D1 foundation: synthetic local QA only until auth/API gates are approved.
-- D1 does not enforce Postgres RLS. The Worker must supply its verified owner
-- for EVERY statement, and never expose D1 or HTTP owner overrides to browsers.
CREATE TABLE lot_snapshots (
  owner_id TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 160),
  id TEXT NOT NULL CHECK (length(id) = 36),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  payload TEXT NOT NULL CHECK (json_valid(payload) AND length(payload) <= 180000),
  mutation_id TEXT NOT NULL CHECK (length(mutation_id) = 36),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT,
  PRIMARY KEY (owner_id, id)
) WITHOUT ROWID;
CREATE INDEX lot_snapshots_owner_updated ON lot_snapshots(owner_id, updated_at DESC, id);
