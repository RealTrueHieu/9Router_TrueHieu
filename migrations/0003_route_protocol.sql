PRAGMA foreign_keys = ON;

ALTER TABLE routes ADD COLUMN protocol TEXT NOT NULL DEFAULT 'chat'
  CHECK (protocol IN ('chat', 'responses', 'messages', 'embeddings'));

CREATE INDEX IF NOT EXISTS idx_routes_protocol ON routes(protocol, enabled);
