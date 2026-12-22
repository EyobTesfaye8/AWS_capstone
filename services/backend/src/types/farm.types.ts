export type PlantingStage =
  | 'seedling'
  | 'vegetative'
  | 'flowering'
  | 'fruiting'
  | 'harvest'
  | 'dormant';

export interface FarmRecord {
  id: string;
  user_id: string;
  farm_name: string;
  region: string;
  latitude: number;
  longitude: number;
  crop_type: string;
  planting_stage: PlantingStage | null;
  created_at: string;
  updated_at: string;
}
