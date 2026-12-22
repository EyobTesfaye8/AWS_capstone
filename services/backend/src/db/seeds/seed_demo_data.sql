-- Idempotent local capstone demo fixtures (farms, scans, reviews, chat messages).
-- Users are seeded first by src/db/seed.ts with hashed local demo passwords.

INSERT INTO farms (id, user_id, farm_name, region, latitude, longitude, crop_type, planting_stage)
VALUES
  (
    '20000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    'Green Valley Tomato Plot',
    'oromia',
    8.9806,
    38.7578,
    'tomato',
    'flowering'
  ),
  (
    '20000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000001',
    'Highland Potato Field',
    'amhara',
    11.5936,
    37.3908,
    'potato',
    'vegetative'
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO scans (
  id, farm_id, image_key, cv_label, cv_category, detected_crop, confidence,
  bounding_boxes_json, weather_json, treatment_plan_json, citations_json,
  farmer_notes, needs_expert_escalation, status, created_at
)
VALUES
  (
    '30000000-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000001',
    'scans/20000000-0000-4000-8000-000000000001/demo-early-blight-1.jpg',
    'Early Blight',
    'fungal',
    'tomato',
    0.8900,
    '[{"label":"Early Blight","category":"fungal","confidence":0.89,"bbox":[120,85,340,290]}]'::jsonb,
    '{"status":"ok","provider":"open-meteo","temperature_c":23.4,"relative_humidity_pct":84,"precipitation_probability_pct":70,"rainfall_mm_current":0.2,"forecast_summary":"High rain probability (70%) in next 24h","latitude":8.9806,"longitude":38.7578,"fetched_at":"2026-12-21T08:00:00.000Z"}'::jsonb,
    '{"diagnosis_summary":"Early Blight (fungal) detected with 89% confidence.","treatment_steps":["Remove heavily infected lower leaves.","Apply a copper-based fungicide in early morning before rainfall."],"dosage_and_timing":"Follow label rate; reapply every 7-10 days during humid weather.","preventive_measures":["Improve canopy airflow and avoid overhead watering."],"uncertainty_notice":null}'::jsonb,
    '[{"source_title":"FAO Integrated Pest Management Guide - Tomato","source_url":"https://example.org/fao-tomato-ipm"}]'::jsonb,
    'Concentric dark rings noticed on lower leaves.',
    FALSE,
    'completed',
    NOW() - INTERVAL '2 days'
  ),
  (
    '30000000-0000-4000-8000-000000000002',
    '20000000-0000-4000-8000-000000000001',
    'scans/20000000-0000-4000-8000-000000000001/demo-early-blight-2.jpg',
    'Early Blight',
    'fungal',
    'tomato',
    0.8400,
    '[{"label":"Early Blight","category":"fungal","confidence":0.84,"bbox":[80,60,290,260]}]'::jsonb,
    '{"status":"ok","provider":"open-meteo","temperature_c":22.8,"relative_humidity_pct":86,"precipitation_probability_pct":75,"rainfall_mm_current":1.1,"forecast_summary":"Rain likely (75%) in next 24h","latitude":8.9806,"longitude":38.7578,"fetched_at":"2026-12-22T06:00:00.000Z"}'::jsonb,
    '{"diagnosis_summary":"Early Blight (fungal) detected with 84% confidence.","treatment_steps":["Prune affected foliage.","Apply copper fungicide once rain clears."],"dosage_and_timing":"Follow label rate every 7-10 days.","preventive_measures":["Mulch base to reduce soil splash."],"uncertainty_notice":null}'::jsonb,
    '[{"source_title":"FAO Integrated Pest Management Guide - Tomato","source_url":"https://example.org/fao-tomato-ipm"}]'::jsonb,
    'Spreading to adjacent row.',
    FALSE,
    'completed',
    NOW() - INTERVAL '1 day'
  ),
  (
    '30000000-0000-4000-8000-000000000003',
    '20000000-0000-4000-8000-000000000001',
    'scans/20000000-0000-4000-8000-000000000001/demo-early-blight-3.jpg',
    'Early Blight',
    'fungal',
    'tomato',
    0.8100,
    '[{"label":"Early Blight","category":"fungal","confidence":0.81,"bbox":[100,90,310,275]}]'::jsonb,
    '{"status":"ok","provider":"open-meteo","temperature_c":24.1,"relative_humidity_pct":82,"precipitation_probability_pct":65,"rainfall_mm_current":0.0,"forecast_summary":"Humid with showers possible (65%)","latitude":8.9806,"longitude":38.7578,"fetched_at":"2026-12-22T12:00:00.000Z"}'::jsonb,
    '{"diagnosis_summary":"Early Blight (fungal) detected with 81% confidence.","treatment_steps":["Isolate heavily spotted leaves."],"dosage_and_timing":"Follow label rate.","preventive_measures":["Rotate crops next season."],"uncertainty_notice":null}'::jsonb,
    '[{"source_title":"FAO Integrated Pest Management Guide - Tomato","source_url":"https://example.org/fao-tomato-ipm"}]'::jsonb,
    NULL,
    FALSE,
    'completed',
    NOW() - INTERVAL '6 hours'
  ),
  (
    '30000000-0000-4000-8000-000000000004',
    '20000000-0000-4000-8000-000000000002',
    'scans/20000000-0000-4000-8000-000000000002/demo-low-conf-escalated.jpg',
    'Unknown Lesion',
    'unknown',
    'potato',
    0.4200,
    '[{"label":"Unknown Lesion","category":"unknown","confidence":0.42,"bbox":[95,110,260,240]}]'::jsonb,
    '{"status":"ok","provider":"open-meteo","temperature_c":19.2,"relative_humidity_pct":62,"precipitation_probability_pct":20,"rainfall_mm_current":0.0,"forecast_summary":"Mild and dry","latitude":11.5936,"longitude":37.3908,"fetched_at":"2026-12-22T09:00:00.000Z"}'::jsonb,
    '{"diagnosis_summary":"Uncertain lesion (42% confidence). Escalated for agronomist review.","treatment_steps":[],"dosage_and_timing":null,"preventive_measures":[],"uncertainty_notice":"Confidence is below 70%. Automated chemical dosage advice has been withheld."}'::jsonb,
    '[]'::jsonb,
    'Looks pale around the edges after cold night.',
    TRUE,
    'escalated',
    NOW() - INTERVAL '10 hours'
  ),
  (
    '30000000-0000-4000-8000-000000000005',
    '20000000-0000-4000-8000-000000000002',
    'scans/20000000-0000-4000-8000-000000000002/demo-resolved.jpg',
    'Early Blight',
    'fungal',
    'potato',
    0.5800,
    '[{"label":"Early Blight","category":"fungal","confidence":0.58,"bbox":[60,50,240,220]}]'::jsonb,
    '{"status":"ok","provider":"open-meteo","temperature_c":18.5,"relative_humidity_pct":78,"precipitation_probability_pct":45,"rainfall_mm_current":0.0,"forecast_summary":"Overcast","latitude":11.5936,"longitude":37.3908,"fetched_at":"2026-12-19T08:00:00.000Z"}'::jsonb,
    '{"diagnosis_summary":"Uncertain fungal symptoms (58% confidence). Escalated for review.","treatment_steps":[],"dosage_and_timing":null,"preventive_measures":[],"uncertainty_notice":"Confidence is below 70%. Automated chemical dosage advice has been withheld."}'::jsonb,
    '[]'::jsonb,
    'Spots appeared after morning mist.',
    TRUE,
    'resolved',
    NOW() - INTERVAL '3 days'
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO expert_reviews (
  id, scan_id, agronomist_id, decision, verified_diagnosis, notes, resolved_at
)
VALUES (
  '40000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000005',
  '10000000-0000-4000-8000-000000000002',
  'corrected',
  'Late Blight',
  'Lesion margins and cool humid conditions match Late Blight rather than Early Blight. Remove infected foliage and consult local extension rate guidance.',
  NOW() - INTERVAL '2 days'
)
ON CONFLICT (scan_id) DO NOTHING;

INSERT INTO chat_messages (
  id, scan_id, sender, message_text, citations_json, is_refusal, created_at
)
VALUES
  (
    '50000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001',
    'user',
    'Is it safe to spray before rain tonight?',
    '[]'::jsonb,
    FALSE,
    NOW() - INTERVAL '1 day 23 hours'
  ),
  (
    '50000000-0000-4000-8000-000000000002',
    '30000000-0000-4000-8000-000000000001',
    'assistant',
    'Rain probability is 70% within 24 hours. Delay copper fungicide spraying until dry weather allows the spray to dry on leaves to prevent wash-off.',
    '[{"source_title":"FAO Integrated Pest Management Guide - Tomato","source_url":"https://example.org/fao-tomato-ipm"}]'::jsonb,
    FALSE,
    NOW() - INTERVAL '1 day 22 hours 59 minutes'
  )
ON CONFLICT (id) DO NOTHING;
