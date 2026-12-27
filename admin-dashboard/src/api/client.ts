import axios, { AxiosError, type AxiosInstance } from 'axios';
import { loadSettings } from './settingsStorage';

export const AUTH_TOKEN_KEY = 'farmprint_admin_token';

export function isAuthProxyEnabled(): boolean {
  return import.meta.env.VITE_USE_AUTH_PROXY?.trim().toLowerCase() === 'true';
}

export const apiClient = axios.create({
  timeout: 60000,
  headers: {
    Accept: 'application/json',
  },
});

export const adminApiClient = axios.create({
  baseURL: '/api/admin/proxy',
  timeout: 180000,
  withCredentials: true,
  headers: {
    Accept: 'application/json',
  },
});

// Pass the target FastAPI path via __proxy_path query param so standalone Vite
// Vercel Serverless Functions work reliably without catch-all/rewrite quirks.
adminApiClient.interceptors.request.use((config) => {
  const rawUrl = config.url || '/';
  const [pathPart, queryPart] = rawUrl.split('?', 2);
  const normalizedPath = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  const extraParams = queryPart ? Object.fromEntries(new URLSearchParams(queryPart).entries()) : {};
  config.url = '';
  config.params = {
    ...extraParams,
    ...(config.params || {}),
    __proxy_path: normalizedPath,
  };
  return config;
});

apiClient.interceptors.request.use((config) => {
  const settings = loadSettings();
  config.baseURL = settings.api_base_url;

  const token = window.localStorage.getItem(AUTH_TOKEN_KEY);
  if (token && token !== 'demo-session-placeholder') {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

function attachErrorInterceptor(instance: AxiosInstance) {
  instance.interceptors.response.use(
    (response) => response,
    (error: AxiosError<{ detail?: string; message?: string; error?: string }>) => {
      const message = extractApiErrorMessage(error);
      return Promise.reject(new Error(message));
    },
  );
}

attachErrorInterceptor(apiClient);
attachErrorInterceptor(adminApiClient);

/**
 * Use same-origin Vercel serverless proxy (/api/admin/*) for admin-protected
 * write/delete operations when VITE_USE_AUTH_PROXY=true so ADMIN_API_KEY
 * never enters the browser bundle.
 */
export function getAdminClient(): AxiosInstance {
  return isAuthProxyEnabled() ? adminApiClient : apiClient;
}

export function resolveBackendUrl(path?: string | null): string | undefined {
  if (!path) return undefined;
  if (
    path.startsWith('http://') ||
    path.startsWith('https://') ||
    path.startsWith('blob:') ||
    path.startsWith('data:')
  ) {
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
      return isAuthProxyEnabled()
        ? 'Admin session expired or unauthorized (401). Please sign in again.'
        : 'Unauthorized (401). Enable the server-side admin proxy (VITE_USE_AUTH_PROXY=true) or verify backend authentication.';
    }
    if (error.response?.status === 403) {
      return 'Forbidden (403). This operation is not permitted.';
    }
    if (error.response?.status === 413) {
      return 'File is too large for the upload limit (413).';
    }
    if (error.response?.status === 502 || error.response?.status === 503) {
      return 'Backend service or proxy is temporarily unavailable. Check server health and configuration.';
    }
    if (error.code === 'ECONNABORTED') {
      return 'Request timed out while waiting for the FastAPI backend.';
    }
    if (!error.response) {
      return `Cannot reach FastAPI backend at ${loadSettings().api_base_url}. Ensure the server is running with HTTPS and CORS enabled, or switch to Mock API mode in Settings.`;
    }
    return `Server error (${error.response.status}).`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return 'An unexpected error occurred.';
}
