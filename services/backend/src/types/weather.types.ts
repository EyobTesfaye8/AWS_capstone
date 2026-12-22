export interface WeatherSnapshotOk {
  status: 'ok';
  provider: string;
  temperature_c: number;
  relative_humidity_pct: number;
  precipitation_probability_pct: number;
  rainfall_mm_current: number;
  forecast_summary: string;
  latitude: number;
  longitude: number;
  fetched_at: string;
}

export interface WeatherSnapshotUnavailable {
  status: 'unavailable';
  provider: string;
  error: string;
  latitude: number;
  longitude: number;
  fetched_at: string;
}

export type WeatherSnapshot = WeatherSnapshotOk | WeatherSnapshotUnavailable;
