PRAGMA foreign_keys = ON;

-- Add columns for auto-failover and error tracking
ALTER TABLE provider_api_keys ADD COLUMN cooldown_until TEXT;
ALTER TABLE provider_api_keys ADD COLUMN last_error_code TEXT;
ALTER TABLE provider_api_keys ADD COLUMN last_error_at TEXT;
ALTER TABLE provider_api_keys ADD COLUMN priority INTEGER NOT NULL DEFAULT 100;
ALTER TABLE provider_api_keys ADD COLUMN consecutive_errors INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_provider_api_keys_cooldown ON provider_api_keys(cooldown_until);
CREATE INDEX IF NOT EXISTS idx_provider_api_keys_priority ON provider_api_keys(provider_id, priority, enabled);

-- Add trigger to update updated_at
CREATE TRIGGER IF NOT EXISTS trigger_provider_api_keys_updated_at
AFTER UPDATE ON provider_api_keys
BEGIN
  UPDATE provider_api_keys SET updated_at = CURRENT_TIMESTAMP WHERE id = NEW.id;
END;