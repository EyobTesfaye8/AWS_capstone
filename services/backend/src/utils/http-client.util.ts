import { z } from 'zod';
import {
  BadGatewayError,
  GatewayTimeoutError,
  ServiceUnavailableError,
} from './errors.util';

export interface HttpRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: NonNullable<Parameters<typeof fetch>[1]>['body'];
  timeoutMs: number;
  serviceName: string;
  requestId?: string;
}

export async function fetchWithTimeout(
  url: string,
  options: HttpRequestOptions,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);

  const headers: Record<string, string> = { ...options.headers };
  if (options.requestId) {
    headers['X-Request-Id'] = options.requestId;
  }

  try {
    return await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body,
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new GatewayTimeoutError(
        `${options.serviceName} request timed out after ${options.timeoutMs}ms`,
        'UPSTREAM_TIMEOUT',
      );
    }
    throw new ServiceUnavailableError(
      `${options.serviceName} is currently unreachable`,
      'UPSTREAM_UNAVAILABLE',
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJsonValidated<T>(
  url: string,
  schema: z.ZodType<T>,
  options: HttpRequestOptions,
): Promise<T> {
  const response = await fetchWithTimeout(url, options);

  if (!response.ok) {
    let snippet = '';
    try {
      snippet = (await response.text()).slice(0, 300);
    } catch {
      snippet = '';
    }
    if (response.status === 503) {
      throw new ServiceUnavailableError(
        `${options.serviceName} reported unavailable (${response.status})`,
        'UPSTREAM_UNAVAILABLE',
      );
    }
    if (response.status === 504) {
      throw new GatewayTimeoutError(
        `${options.serviceName} timed out (${response.status})`,
        'UPSTREAM_TIMEOUT',
      );
    }
    throw new BadGatewayError(
      `${options.serviceName} returned HTTP ${response.status}${snippet ? `: ${snippet}` : ''}`,
      'UPSTREAM_BAD_RESPONSE',
    );
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new BadGatewayError(
      `${options.serviceName} returned non-JSON response`,
      'UPSTREAM_BAD_RESPONSE',
    );
  }

  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new BadGatewayError(
      `${options.serviceName} response failed schema validation`,
      'UPSTREAM_BAD_RESPONSE',
    );
  }

  return parsed.data;
}
