import axios, { AxiosError } from 'axios';
import { loadSettings } from './settingsStorage';

export const AUTH_TOKEN_KEY = 'linked_farm_admin_token';

export const apiClient = axios.create({
  timeout: 30000,
  headers: {
    Accept: 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const settings = loadSettings();
  config.baseURL = settings.api_base_url;

  const token = window.localStorage.getItem(AUTH_TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<{ detail?: string; message?: string; error?: string }>) => {
    const message = extractApiErrorMessage(error);
    return Promise.reject(new Error(message));
  },
);

export function resolveBackendUrl(path?: string | null): string | undefined {
  if (!path) return undefined;
  if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('blob:') || path.startsWith('data:')) {
    return path;
  }
  const base = loadSettings().api_base_url.replace(/\/+$/, '');
  return `${base}${path.startsWith('/') ? '' : '/'}${path}`;
}

export function extractApiErrorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as
      | { detail?: string; message?: string; error?: string }
      | undefined;
    if (data?.detail) return data.detail;
    if (data?.message) return data.message;
    if (data?.error) return data.error;

    if (error.response?.status === 404) {
      return 'Backend endpoint not found (404). Verify FastAPI routes are implemented and running.';
    }
    if (error.response?.status === 401) {
      return 'Unauthorized (401). Please sign in again.';
    }
    if (error.response?.status === 413) {
      return 'File is too large for the backend upload limit (413).';
    }
    if (error.code === 'ECONNABORTED') {
      return 'Request timed out while waiting for the FastAPI backend.';
    }
    if (!error.response) {
      return `Cannot reach FastAPI backend at ${loadSettings().api_base_url}. Ensure the server is running with CORS enabled, or switch to Mock API mode in Settings.`;
    }
    return `Server error (${error.response.status}).`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return 'An unexpected error occurred.';
}
