import axios from 'axios';

const BACKEND_URL_KEY = 'agri_backend_url';
const BACKEND_TOKEN_KEY = 'agri_backend_jwt';
const BACKEND_USER_KEY = 'agri_backend_user';

export interface BackendUser {
  id: string;
  name: string;
  email: string;
  role: 'farmer' | 'agronomist' | 'admin';
}

export interface BoundingBoxItem {
  label: string;
  category: string;
  confidence: number;
  bbox: [number, number, number, number];
}

export interface TriageCase {
  id: string;
  image_url: string | null;
  cv_label: string;
  cv_category: string;
  detected_crop: string | null;
  confidence: number;
  bounding_boxes_json: BoundingBoxItem[];
  weather_json: {
    temperature_c?: number | null;
    humidity_pct?: number | null;
    precip_prob_pct?: number | null;
    condition?: string | null;
  };
  farmer_notes: string | null;
  needs_expert_escalation: boolean;
  status: 'escalated' | 'resolved' | string;
  created_at: string;
  updated_at: string;
  farm_context: {
    region: string;
    crop_type: string;
    planting_stage: string | null;
  };
  expert_review: {
    id: string;
    decision: 'confirmed' | 'corrected';
    verified_diagnosis: string;
    notes: string;
    resolved_at: string;
    agronomist_name: string | null;
  } | null;
}

export interface DiseaseFrequencyItem {
  label: string;
  category: string;
  count: number;
  percentage: number;
  avg_confidence: number;
  escalated_count: number;
}

export interface OutbreakTrendPoint {
  period: string;
  label: string;
  region: string;
  count: number;
}

export interface RegionRiskSummary {
  region: string;
  total_scans: number;
  diseased_scans: number;
  escalated_scans: number;
  affected_farm_count: number;
  dominant_condition: string | null;
  avg_humidity_pct: number | null;
  risk_level: 'low' | 'moderate' | 'high';
}

export interface RiskAlert {
  type: 'pathogen_spike' | 'weather_risk';
  severity: 'moderate' | 'high';
  region: string;
  title: string;
  message: string;
  condition?: string;
  detected_at: string;
}

export function getBackendBaseUrl(): string {
  const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
  const proxyUrl = isHttps ? `${window.location.origin}/backend-api` : 'http://51.20.78.230:3000/api/v1';
  const stored = window.localStorage.getItem(BACKEND_URL_KEY)?.trim();
  const envUrl = (import.meta.env.VITE_BACKEND_API_URL as string | undefined)?.trim();

  // Auto-upgrade any stale/mixed-content HTTP URL when served over HTTPS (Vercel)
  if (isHttps && stored && stored.startsWith('http://')) {
    return proxyUrl;
  }
  if (isHttps && envUrl && envUrl.startsWith('http://')) {
    return proxyUrl;
  }
  return (stored || envUrl || proxyUrl).replace(/\/+$/, '');
}

export function setBackendBaseUrl(url: string): void {
  const cleaned = url.trim().replace(/\/+$/, '');
  const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
  if (isHttps && cleaned.startsWith('http://')) {
    window.localStorage.setItem(BACKEND_URL_KEY, `${window.location.origin}/backend-api`);
    return;
  }
  window.localStorage.setItem(BACKEND_URL_KEY, cleaned);
}

export function getBackendToken(): string | null {
  return window.localStorage.getItem(BACKEND_TOKEN_KEY);
}

export function getBackendUser(): BackendUser | null {
  try {
    const raw = window.localStorage.getItem(BACKEND_USER_KEY);
    return raw ? (JSON.parse(raw) as BackendUser) : null;
  } catch {
    return null;
  }
}

export function clearBackendSession(): void {
  window.localStorage.removeItem(BACKEND_TOKEN_KEY);
  window.localStorage.removeItem(BACKEND_USER_KEY);
}

function backendClient() {
  const token = getBackendToken();
  return axios.create({
    baseURL: getBackendBaseUrl(),
    timeout: 20000,
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
}

export async function backendLogin(email: string, password: string): Promise<BackendUser> {
  const { data } = await backendClient().post<{
    token?: string;
    access_token?: string;
    user?: BackendUser;
    data?: { token?: string; access_token?: string; user?: BackendUser };
  }>('/auth/login', { email: email.trim(), password });

  const payload = data.data ?? data;
  const token = payload.token || payload.access_token;
  if (!token || !payload.user) {
    throw new Error('Unexpected login response from backend API.');
  }
  window.localStorage.setItem(BACKEND_TOKEN_KEY, token);
  window.localStorage.setItem(BACKEND_USER_KEY, JSON.stringify(payload.user));
  return payload.user;
}

export async function fetchTriageQueue(status: 'escalated' | 'resolved' | 'all' = 'escalated') {
  const { data } = await backendClient().get<{
    data: TriageCase[];
    pagination: { page: number; limit: number; total: number; total_pages: number };
  }>('/triage', { params: { status, page: 1, limit: 50 } });
  return data;
}

export async function submitTriageReview(
  scanId: string,
  payload: {
    decision: 'confirmed' | 'corrected';
    verified_diagnosis: string;
    notes: string;
  },
): Promise<TriageCase> {
  const { data } = await backendClient().post<{ data?: TriageCase } & TriageCase>(
    `/triage/${scanId}/reviews`,
    payload,
  );
  return data.data ?? data;
}

export async function fetchAnalyticsOverview(windowDays = 14) {
  const client = backendClient();
  const [freqRes, trendRes, regionRes, alertRes] = await Promise.all([
    client.get<{ data?: { items?: DiseaseFrequencyItem[] } | DiseaseFrequencyItem[] }>(
      '/analytics/disease-frequency',
    ),
    client.get<{ data?: { points?: OutbreakTrendPoint[] } | OutbreakTrendPoint[] }>(
      '/analytics/trends',
    ),
    client.get<{ data?: { regions?: RegionRiskSummary[] } | RegionRiskSummary[] }>(
      '/analytics/regions',
    ),
    client.get<{
      data?: { alerts?: RiskAlert[]; window_days?: number; generated_at?: string };
      alerts?: RiskAlert[];
      window_days?: number;
      generated_at?: string;
    }>('/analytics/risk-alerts', { params: { window_days: windowDays } }),
  ]);

  const rawFreq = freqRes.data?.data;
  const diseaseFrequency = Array.isArray(rawFreq)
    ? rawFreq
    : Array.isArray(rawFreq?.items)
      ? rawFreq.items
      : [];

  const rawTrends = trendRes.data?.data;
  const trends = Array.isArray(rawTrends)
    ? rawTrends
    : Array.isArray(rawTrends?.points)
      ? rawTrends.points
      : [];

  const rawRegions = regionRes.data?.data;
  const regions = Array.isArray(rawRegions)
    ? rawRegions
    : Array.isArray(rawRegions?.regions)
      ? rawRegions.regions
      : [];

  const rawAlertsPayload = alertRes.data?.data ?? alertRes.data;
  const alerts = Array.isArray(rawAlertsPayload?.alerts) ? rawAlertsPayload.alerts : [];

  return {
    diseaseFrequency,
    trends,
    regions,
    alerts,
    windowDays: rawAlertsPayload?.window_days ?? windowDays,
  };
}

export async function translateWithAws(text: string, targetLanguage: string): Promise<string> {
  const { data } = await backendClient().post<{ translated_text: string }>('/localize/translate', {
    text,
    target_language: targetLanguage,
  });
  return data.translated_text;
}

export interface ManagedUser extends BackendUser {
  created_at?: string;
}

export async function fetchUsers(role?: 'farmer' | 'agronomist' | 'admin') {
  const { data } = await backendClient().get<{
    data: ManagedUser[];
    pagination: { page: number; limit: number; total: number; total_pages: number };
  }>('/users', { params: { page: 1, limit: 50, ...(role ? { role } : {}) } });
  return data.data ?? [];
}

export async function createBackendUser(payload: {
  name: string;
  email: string;
  password: string;
  role: 'agronomist' | 'admin' | 'farmer';
}): Promise<ManagedUser> {
  const { data } = await backendClient().post<{ data?: ManagedUser } & ManagedUser>(
    '/users',
    payload,
  );
  return data.data ?? data;
}

export async function deleteBackendUser(userId: string): Promise<void> {
  await backendClient().delete(`/users/${encodeURIComponent(userId)}`);
}
