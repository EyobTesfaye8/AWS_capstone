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

CREATE INDEX IF NOT EXISTS idx_farms_user_id
  ON farms (user_id);

CREATE INDEX IF NOT EXISTS idx_farms_region_lower
  ON farms (LOWER(region));
