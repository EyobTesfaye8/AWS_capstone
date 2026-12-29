/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_RAG_API_URL?: string;
  readonly VITE_BACKEND_API_URL?: string;
  readonly VITE_USE_MOCK_API?: string;
  readonly VITE_MAX_UPLOAD_SIZE_MB?: string;
  readonly VITE_USE_AUTH_PROXY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
