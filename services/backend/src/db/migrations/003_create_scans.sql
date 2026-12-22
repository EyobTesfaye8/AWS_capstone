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

CREATE INDEX IF NOT EXISTS idx_scans_farm_created_desc
  ON scans (farm_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_scans_triage_queue
  ON scans (status, created_at ASC)
  WHERE needs_expert_escalation = TRUE;

CREATE INDEX IF NOT EXISTS idx_scans_created_label
  ON scans (created_at DESC, cv_label);
