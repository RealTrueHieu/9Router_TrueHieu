PRAGMA foreign_keys = ON;

ALTER TABLE provider_models ADD COLUMN base_url TEXT;

CREATE INDEX IF NOT EXISTS idx_provider_models_base_url ON provider_models(provider_id, base_url);
