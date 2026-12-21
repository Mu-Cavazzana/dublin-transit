import { Inject, Injectable, Logger } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { LuasClient, LuasRequestError, LuasUnreachableError } from './luas.client';
import { type LuasForecast, LuasParseError } from './luas-xml';

/** A forecast is reused for this long, so riders on the same stop share one API call. */
export const FORECAST_TTL_SECONDS = 20;
/** After a failed call, the timetable is used for this long before trying again. */
export const UNAVAILABLE_TTL_SECONDS = 30;

const UNAVAILABLE = 'unavailable';
/** Holds a forecast, or UNAVAILABLE after the API answered with an error for this stop. */
export const forecastKey = (code: string) => `luas:forecast:${code}`;
/** Set while the API cannot be reached, so that riders at other stops do not wait for it. */
export const UNREACHABLE_KEY = 'luas:unreachable';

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
    const [cached, unreachable] = await this.readCache(forecastKey(code), UNREACHABLE_KEY);
    if (cached !== null && cached !== UNAVAILABLE) {
      return JSON.parse(cached) as CachedForecast;
    }
    if (cached === UNAVAILABLE || unreachable !== null) {
      return null;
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
      await this.writeCache(forecastKey(code), JSON.stringify(forecast), FORECAST_TTL_SECONDS);
      return forecast;
    } catch (error) {
      if (!(error instanceof LuasRequestError || error instanceof LuasParseError)) {
        throw error;
      }
      this.logger.warn(`No Luas forecast for ${code}: ${error.message}`);
      const key = error instanceof LuasUnreachableError ? UNREACHABLE_KEY : forecastKey(code);
      await this.writeCache(key, UNAVAILABLE, UNAVAILABLE_TTL_SECONDS);
      return null;
    }
  }

  /** Reads the cache. While Redis is down it is as good as empty. */
  private async readCache(...keys: string[]): Promise<(string | null)[]> {
    try {
      return await this.redis.mget(...keys);
    } catch (error) {
      this.logger.warn(`Could not read the Luas forecast cache: ${(error as Error).message}`);
      return keys.map(() => null);
    }
  }

  private async writeCache(key: string, value: string, ttlSeconds: number): Promise<void> {
    try {
      await this.redis.set(key, value, 'EX', ttlSeconds);
    } catch (error) {
      this.logger.warn(`Could not cache the Luas forecast: ${(error as Error).message}`);
    }
  }
}
