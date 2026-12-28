import { env, isConfiguredUrl, isTestingValue } from './env';

export const servicesConfig = {
  cv: {
    name: 'cv-service',
    baseUrl: env.CV_SERVICE_URL.replace(/\/+$/, ''),
    apiKey: isTestingValue(env.CV_API_KEY) ? '' : env.CV_API_KEY,
    timeoutMs: env.CV_SERVICE_TIMEOUT_MS,
    isConfigured: isConfiguredUrl(env.CV_SERVICE_URL),
  },
  agent: {
    name: 'agent-service',
    baseUrl: env.AGENT_SERVICE_URL.replace(/\/+$/, ''),
    timeoutMs: env.AGENT_SERVICE_TIMEOUT_MS,
    isConfigured: isConfiguredUrl(env.AGENT_SERVICE_URL),
  },
  rag: {
    name: 'rag-service',
    baseUrl: env.RAG_SERVICE_URL.replace(/\/+$/, ''),
    apiKey: isTestingValue(env.RAG_API_KEY) ? '' : env.RAG_API_KEY,
    timeoutMs: env.RAG_SERVICE_TIMEOUT_MS,
    ingestTimeoutMs: env.RAG_INGEST_TIMEOUT_MS,
    isConfigured: isConfiguredUrl(env.RAG_SERVICE_URL),
  },
  weather: {
    provider: env.WEATHER_PROVIDER,
    baseUrl: env.WEATHER_API_BASE_URL,
    timeoutMs: env.WEATHER_TIMEOUT_MS,
  },
} as const;
