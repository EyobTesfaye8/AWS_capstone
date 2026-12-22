CREATE TABLE IF NOT EXISTS expert_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id UUID NOT NULL UNIQUE REFERENCES scans(id) ON DELETE CASCADE,
  agronomist_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  decision VARCHAR(20) NOT NULL CHECK (decision IN ('confirmed', 'corrected')),
  verified_diagnosis VARCHAR(150) NOT NULL CHECK (char_length(trim(verified_diagnosis)) >= 2),
  notes TEXT NOT NULL CHECK (char_length(trim(notes)) >= 5),
  resolved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expert_reviews_agronomist
  ON expert_reviews (agronomist_id);
