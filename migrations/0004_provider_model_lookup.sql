CREATE INDEX IF NOT EXISTS idx_provider_models_model
  ON provider_models(model_id, enabled, provider_id);
