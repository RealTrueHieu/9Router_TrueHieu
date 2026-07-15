PRAGMA foreign_keys = ON;

-- Add base_url column to provider_api_keys
ALTER TABLE provider_api_keys ADD COLUMN base_url TEXT;
