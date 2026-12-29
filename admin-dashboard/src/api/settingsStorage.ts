import type { AppSettings } from '../types/rag';

const SETTINGS_STORAGE_KEY = 'farmprint_admin_settings_v1';

function defaultRagBaseUrl(): string {
  const envBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim();
  if (envBaseUrl) return envBaseUrl.replace(/\/+$/, '');
  // Use same-origin Vercel proxy in HTTPS production to avoid CORS blocks from sslip.io
  if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
    return `${window.location.origin}/rag-api`;
  }
  return 'https://13-51-237-3.sslip.io';
}

export function getDefaultSettings(): AppSettings {
  const envUseMock =
    import.meta.env.VITE_USE_MOCK_API === undefined
      ? false
      : import.meta.env.VITE_USE_MOCK_API.toLowerCase() === 'true';
  const envMaxSize = Number(import.meta.env.VITE_MAX_UPLOAD_SIZE_MB || '50');

  return {
    api_base_url: defaultRagBaseUrl(),
    use_mock_api: envUseMock,
    chunk_size: 1000,
    chunk_overlap: 150,
    max_upload_size_mb: Number.isFinite(envMaxSize) && envMaxSize > 0 ? envMaxSize : 50,
    text_embedding_model: 'BAAI/bge-m3',
    image_embedding_model: 'google/siglip-base-patch16-224',
    vision_caption_model: 'Qwen2-VL / GPT-4o-mini (Backend VLM)',
  };
}

export function loadSettings(): AppSettings {
  const defaults = getDefaultSettings();
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const savedUrl = (parsed.api_base_url || '').replace(/\/+$/, '');
    const isHttpsProd = typeof window !== 'undefined' && window.location.protocol === 'https:';
    const isStaleOrBlocked =
      !savedUrl ||
      (import.meta.env.PROD && savedUrl.startsWith('http://localhost')) ||
      (isHttpsProd && savedUrl === 'https://13-51-237-3.sslip.io');
    return {
      ...defaults,
      ...parsed,
      api_base_url: (isStaleOrBlocked ? defaults.api_base_url : savedUrl).replace(/\/+$/, ''),
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(next: AppSettings): void {
  const normalized: AppSettings = {
    ...next,
    api_base_url: next.api_base_url.trim().replace(/\/+$/, '') || defaultRagBaseUrl(),
  };
  window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
}

export function resetSettings(): AppSettings {
  const defaults = getDefaultSettings();
  window.localStorage.removeItem(SETTINGS_STORAGE_KEY);
  return defaults;
}
