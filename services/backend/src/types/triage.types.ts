import type { CvCategory, CvPrediction, ExpertReviewSummary, ScanStatus } from './scan.types';
import type { WeatherSnapshot, WeatherSnapshotOk, WeatherSnapshotUnavailable } from './weather.types';

export type AnonymizedWeatherSnapshot =
  | Omit<WeatherSnapshotOk, 'latitude' | 'longitude'>
  | Omit<WeatherSnapshotUnavailable, 'latitude' | 'longitude'>;

export type ReviewDecision = 'confirmed' | 'corrected';

export interface TriageFarmContext {
  region: string;
  crop_type: string;
  planting_stage: string | null;
}

export interface TriageCaseRow {
  id: string;
  image_key: string;
  cv_label: string;
  cv_category: CvCategory;
  detected_crop: string | null;
  confidence: number;
  bounding_boxes_json: CvPrediction[];
  weather_json: WeatherSnapshot;
  farmer_notes: string | null;
  needs_expert_escalation: boolean;
  status: ScanStatus;
  created_at: string;
  updated_at: string;
  region: string;
  crop_type: string;
  planting_stage: string | null;
  review_id: string | null;
  review_decision: ReviewDecision | null;
  review_verified_diagnosis: string | null;
  review_notes: string | null;
  review_resolved_at: string | null;
  review_agronomist_name: string | null;
}

export interface TriageCaseDto {
  id: string;
  image_url: string | null;
  cv_label: string;
  cv_category: CvCategory;
  detected_crop: string | null;
  confidence: number;
  bounding_boxes_json: CvPrediction[];
  weather_json: AnonymizedWeatherSnapshot;
  farmer_notes: string | null;
  needs_expert_escalation: boolean;
  status: ScanStatus;
  created_at: string;
  updated_at: string;
  farm_context: TriageFarmContext;
  expert_review: ExpertReviewSummary | null;
}
