import { z } from 'zod';
import { servicesConfig } from '../config/services';
import type { WeatherSnapshot } from '../types/weather.types';
import { fetchJsonValidated } from '../utils/http-client.util';
import { logger } from '../utils/logger.util';

const openMeteoResponseSchema = z.object({
  current: z.object({
    temperature_2m: z.number().finite(),
    relative_humidity_2m: z.number().finite(),
    precipitation: z.number().finite(),
  }),
  hourly: z
    .object({
      precipitation_probability: z.array(z.number().finite().nullable()).optional(),
    })
    .optional(),
});

export async function fetchWeatherSnapshot(
  latitude: number,
  longitude: number,
): Promise<WeatherSnapshot> {
  try {
    const url = new URL(servicesConfig.weather.baseUrl);
    url.searchParams.set('latitude', String(latitude));
    url.searchParams.set('longitude', String(longitude));
    url.searchParams.set('current', 'temperature_2m,relative_humidity_2m,precipitation');
    url.searchParams.set('hourly', 'precipitation_probability');
    url.searchParams.set('forecast_days', '1');

    const data = await fetchJsonValidated(url.toString(), openMeteoResponseSchema, {
      method: 'GET',
      timeoutMs: servicesConfig.weather.timeoutMs,
      serviceName: servicesConfig.weather.provider,
    });

    const probabilities = (data.hourly?.precipitation_probability ?? []).filter(
      (value): value is number => typeof value === 'number' && Number.isFinite(value),
    );
    const precipitationProbabilityPct =
      probabilities.length > 0 ? Math.max(...probabilities) : 0;

    const forecastSummary = `${data.current.temperature_2m.toFixed(1)}°C, ${Math.round(
      data.current.relative_humidity_2m,
    )}% humidity, ${data.current.precipitation.toFixed(1)}mm rain, up to ${Math.round(
      precipitationProbabilityPct,
    )}% precipitation probability today`;

    return {
      status: 'ok',
      provider: servicesConfig.weather.provider,
      temperature_c: data.current.temperature_2m,
      relative_humidity_pct: data.current.relative_humidity_2m,
      precipitation_probability_pct: precipitationProbabilityPct,
      rainfall_mm_current: data.current.precipitation,
      forecast_summary: forecastSummary,
      latitude,
      longitude,
      fetched_at: new Date().toISOString(),
    };
  } catch (err) {
    logger.warn(
      { err, latitude, longitude, provider: servicesConfig.weather.provider },
      'Weather upstream request failed; returning unavailable snapshot',
    );
    return {
      status: 'unavailable',
      provider: servicesConfig.weather.provider,
      error: 'WEATHER_UPSTREAM_FAILED',
      latitude,
      longitude,
      fetched_at: new Date().toISOString(),
    };
  }
}
