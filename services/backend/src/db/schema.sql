-- Consolidated reference snapshot matching migrations/001..005_*.sql.
-- Source of truth: src/db/migrations/*.sql executed via `npm run db:migrate`.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL CHECK (char_length(trim(name)) >= 2),
  email VARCHAR(255) NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'farmer'
    CHECK (role IN ('farmer', 'agronomist', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower_unique
  ON users (LOWER(email));

CREATE TABLE IF NOT EXISTS farms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  farm_name VARCHAR(120) NOT NULL CHECK (char_length(trim(farm_name)) >= 2),
  region VARCHAR(100) NOT NULL CHECK (char_length(trim(region)) >= 2),
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  crop_type VARCHAR(60) NOT NULL CHECK (char_length(trim(crop_type)) >= 2),
  planting_stage VARCHAR(30) NULL
    CHECK (
      planting_stage IS NULL OR planting_stage IN (
        'seedling',
        'vegetative',
        'flowering',
        'fruiting',
        'harvest',
        'dormant'
      )
    ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_farms_user_id ON farms (user_id);
CREATE INDEX IF NOT EXISTS idx_farms_region_lower ON farms (LOWER(region));

CREATE TABLE IF NOT EXISTS scans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id UUID NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  image_key TEXT NOT NULL,
  image_url TEXT NULL,
  cv_label VARCHAR(120) NOT NULL,
  cv_category VARCHAR(30) NOT NULL
    CHECK (
      cv_category IN (
        'fungal',
        'bacterial',
        'viral',
        'pest',
        'nutrient_deficiency',
        'healthy',
        'unknown'
      )
    ),
  detected_crop VARCHAR(60) NULL,
  confidence NUMERIC(5, 4) NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  bounding_boxes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  weather_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  treatment_plan_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  citations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  farmer_notes TEXT NULL,
  needs_expert_escalation BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(20) NOT NULL DEFAULT 'completed'
    CHECK (status IN ('completed', 'escalated', 'resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scans_farm_created_desc ON scans (farm_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_scans_triage_queue
  ON scans (status, created_at ASC)
  WHERE needs_expert_escalation = TRUE;
CREATE INDEX IF NOT EXISTS idx_scans_created_label ON scans (created_at DESC, cv_label);

CREATE TABLE IF NOT EXISTS expert_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id UUID NOT NULL UNIQUE REFERENCES scans(id) ON DELETE CASCADE,
  agronomist_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  decision VARCHAR(20) NOT NULL CHECK (decision IN ('confirmed', 'corrected')),
  verified_diagnosis VARCHAR(150) NOT NULL CHECK (char_length(trim(verified_diagnosis)) >= 2),
  notes TEXT NOT NULL CHECK (char_length(trim(notes)) >= 5),
  resolved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expert_reviews_agronomist ON expert_reviews (agronomist_id);

CREATE TABLE IF NOT EXISTS chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id UUID NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
  sender VARCHAR(20) NOT NULL CHECK (sender IN ('user', 'assistant')),
  message_text TEXT NOT NULL CHECK (char_length(trim(message_text)) >= 1),
  citations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_refusal BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_scan_created_asc
  ON chat_messages (scan_id, created_at ASC);
