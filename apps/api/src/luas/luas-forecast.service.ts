import { Inject, Injectable, Logger } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { LuasClient, LuasRequestError } from './luas.client';
import { type LuasForecast, LuasParseError } from './luas-xml';

/** A forecast is reused for this long, so riders on the same stop share one API call. */
export const FORECAST_TTL_SECONDS = 20;
/** After a failed call, the stop falls back to the timetable for this long before trying again. */
export const UNAVAILABLE_TTL_SECONDS = 15;

const UNAVAILABLE = 'unavailable';
export const forecastKey = (code: string) => `luas:forecast:${code}`;

export interface CachedForecast extends LuasForecast {
  /** When the forecast was downloaded, in seconds since the Unix epoch. */
  fetchedAt: number;
}

/** Live Luas forecasts, cached in Redis for a few seconds. */
@Injectable()
export class LuasForecastService {
  private readonly logger = new Logger(LuasForecastService.name);
  /** Downloads in progress, so simultaneous requests for one stop make a single call. */
  private readonly inFlight = new Map<string, Promise<CachedForecast | null>>();

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly client: LuasClient,
  ) {}

  /** The latest forecast for a stop, or null while the Luas API is unavailable. */
  async getForecast(code: string): Promise<CachedForecast | null> {
    const cached = await this.redis.get(forecastKey(code));
    if (cached === UNAVAILABLE) {
      return null;
    }
    if (cached !== null) {
      return JSON.parse(cached) as CachedForecast;
    }

    let pending = this.inFlight.get(code);
    if (!pending) {
      pending = this.download(code).finally(() => this.inFlight.delete(code));
      this.inFlight.set(code, pending);
    }
    return pending;
  }

  private async download(code: string): Promise<CachedForecast | null> {
    try {
      const forecast: CachedForecast = {
        ...(await this.client.fetchForecast(code)),
        fetchedAt: Date.now() / 1000,
      };
      await this.redis.set(forecastKey(code), JSON.stringify(forecast), 'EX', FORECAST_TTL_SECONDS);
      return forecast;
    } catch (error) {
      if (!(error instanceof LuasRequestError || error instanceof LuasParseError)) {
        throw error;
      }
      this.logger.warn(`No Luas forecast for ${code}: ${error.message}`);
      await this.redis.set(forecastKey(code), UNAVAILABLE, 'EX', UNAVAILABLE_TTL_SECONDS);
      return null;
    }
  }
}
