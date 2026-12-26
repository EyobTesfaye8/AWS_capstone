import type { WeatherSnapshot } from './weather.types';

export type CvCategory =
  | 'fungal'
  | 'bacterial'
  | 'viral'
  | 'pest'
  | 'nutrient_deficiency'
  | 'healthy'
  | 'unknown';

export type ScanStatus = 'completed' | 'escalated' | 'resolved';

export interface CvPrediction {
  label: string;
  category: CvCategory;
  confidence: number;
  bbox: [number, number, number, number];
}

export interface CvQualityMetrics {
  width: number;
  height: number;
  blur_laplacian: number;
  mean_brightness: number;
  file_size_bytes: number;
}

export interface CvServiceResponse {
  quality_passed: boolean;
  quality_issue: string | null;
  crop: string | null;
  severity_pct?: number;
  needs_expert_escalation?: boolean;
  model_mode?: string;
  metrics?: CvQualityMetrics | null;
  predictions: CvPrediction[];
}

export interface Citation {
  source_title: string;
  source_url: string;
}

export interface TreatmentPlan {
  diagnosis_summary: string;
  treatment_steps: string[];
  dosage_and_timing: string | null;
  preventive_measures: string[];
  uncertainty_notice: string | null;
  withheld_reason?: string | null;
}

export interface AgentDiagnosisResponse {
  diagnosis_summary: string;
  needs_expert_escalation: boolean;
  treatment_steps: string[];
  dosage_and_timing: string | null;
  preventive_measures: string[];
  uncertainty_notice: string | null;
  citations: Citation[];
}

export interface AgentChatResponse {
  reply: string;
  citations: Citation[];
  refused: boolean;
  refusal_reason: string | null;
}

export interface ExpertReviewSummary {
  id: string;
  decision: 'confirmed' | 'corrected';
  verified_diagnosis: string;
  notes: string;
  resolved_at: string;
  agronomist_name: string | null;
}

export interface ScanRecord {
  id: string;
  farm_id: string;
  image_key: string;
  image_url: string | null;
  cv_label: string;
  cv_category: CvCategory;
  detected_crop: string | null;
  confidence: number;
  bounding_boxes_json: CvPrediction[];
  weather_json: WeatherSnapshot;
  treatment_plan_json: TreatmentPlan;
  citations_json: Citation[];
  farmer_notes: string | null;
  needs_expert_escalation: boolean;
  status: ScanStatus;
  created_at: string;
  updated_at: string;
}

export interface ScanWithReview extends ScanRecord {
  expert_review: ExpertReviewSummary | null;
}

export interface ScanDto extends Omit<ScanWithReview, 'image_key'> {
  advisory_disclaimer: string;
}

export interface ChatMessageRecord {
  id: string;
  scan_id: string;
  sender: 'user' | 'assistant';
  message_text: string;
  citations_json: Citation[];
  is_refusal: boolean;
  created_at: string;
}

export const ADVISORY_DISCLAIMER =
  'This output is an advisory decision-support aid and does not replace certified agronomic inspection. Follow product label instructions and local agricultural extension guidance.';
