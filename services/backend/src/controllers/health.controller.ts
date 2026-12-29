import type { Request, Response } from 'express';
import { env } from '../config/env';
import { servicesConfig } from '../config/services';
import { checkDatabaseHealth } from '../db/pool';
import { fetchWithTimeout } from '../utils/http-client.util';

export type DependencyStatus = 'up' | 'down' | 'not_configured';

export async function probeHttpDependency(
  baseUrl: string,
  serviceName: string,
  isConfigured: boolean,
  options?: { requireLoadedCvModel?: boolean },
): Promise<DependencyStatus> {
  if (!isConfigured) {
    return 'not_configured';
  }
  try {
    const res = await fetchWithTimeout(`${baseUrl}/health`, {
      method: 'GET',
      timeoutMs: env.HEALTH_PROBE_TIMEOUT_MS,
      serviceName,
    });
    if (!res.ok) {
      return 'down';
    }
    if (options?.requireLoadedCvModel) {
      try {
        const payload = (await res.json()) as {
          yolo_loaded?: unknown;
          classifier_loaded?: unknown;
        };
        if (payload?.yolo_loaded === false && payload?.classifier_loaded === false) {
          return 'down';
        }
      } catch {
        // Non-JSON 2xx health payload stays treated as up for compatibility.
      }
    }
    return 'up';
  } catch {
    return 'down';
  }
}

export async function getDependenciesHealth(): Promise<{
  database: DependencyStatus;
  cv_service: DependencyStatus;
  agent_service: DependencyStatus;
  rag_service: DependencyStatus;
}> {
  const [database, cv_service, agent_service, rag_service] = await Promise.all([
    checkDatabaseHealth(),
    probeHttpDependency(
      servicesConfig.cv.baseUrl,
      servicesConfig.cv.name,
      servicesConfig.cv.isConfigured,
      { requireLoadedCvModel: true },
    ),
    probeHttpDependency(
      servicesConfig.agent.baseUrl,
      servicesConfig.agent.name,
      servicesConfig.agent.isConfigured,
    ),
    probeHttpDependency(
      servicesConfig.rag.baseUrl,
      servicesConfig.rag.name,
      servicesConfig.rag.isConfigured,
    ),
  ]);

  return { database, cv_service, agent_service, rag_service };
}

export function livenessHandler(_req: Request, res: Response): void {
  res.status(200).json({
    status: 'ok',
    uptime_seconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
}

export async function readinessHandler(_req: Request, res: Response): Promise<void> {
  const dependencies = await getDependenciesHealth();
  const isDbReady = dependencies.database === 'up';

  res.status(isDbReady ? 200 : 503).json({
    status: isDbReady ? 'ready' : 'not_ready',
    timestamp: new Date().toISOString(),
    dependencies,
  });
}
