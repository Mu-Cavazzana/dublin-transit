import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constants';
import type { RealtimeFeed, RealtimeTripUpdate } from './gtfs-realtime-decoder';

/** Hash of trip_id -> trip update (JSON). */
export const TRIP_UPDATES_KEY = 'gtfsr:trip-updates';
/** When the cached feed was generated, in seconds since the Unix epoch. */
export const FEED_TIMESTAMP_KEY = 'gtfsr:feed-timestamp';
/**
 * Cached data expires on its own if the worker stops, so the API falls back to the
 * timetable instead of showing predictions that are several minutes old.
 */
export const CACHE_TTL_SECONDS = 5 * 60;

/** Stores the latest GTFS-Realtime trip updates in Redis. */
@Injectable()
export class RealtimeCacheService {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  /** Replaces the cached feed. Readers never see a half-written feed (MULTI is atomic). */
  async saveFeed(feed: RealtimeFeed): Promise<void> {
    const transaction = this.redis.multi().del(TRIP_UPDATES_KEY);
    if (feed.tripUpdates.length > 0) {
      const fields = Object.fromEntries(
        feed.tripUpdates.map((update) => [update.tripId, JSON.stringify(update)]),
      );
      transaction.hset(TRIP_UPDATES_KEY, fields).expire(TRIP_UPDATES_KEY, CACHE_TTL_SECONDS);
    }
    transaction.set(FEED_TIMESTAMP_KEY, feed.timestamp, 'EX', CACHE_TTL_SECONDS);

    const results = await transaction.exec();
    const failure = results?.find(([error]) => error !== null)?.[0];
    if (!results || failure) {
      throw failure ?? new Error('Redis transaction was aborted');
    }
  }

  /** Returns the cached updates for the given trips. Trips without an update are left out. */
  async getTripUpdates(tripIds: string[]): Promise<Map<string, RealtimeTripUpdate>> {
    const updates = new Map<string, RealtimeTripUpdate>();
    if (tripIds.length === 0) {
      return updates;
    }
    const values = await this.redis.hmget(TRIP_UPDATES_KEY, ...tripIds);
    values.forEach((value, index) => {
      if (value !== null) {
        updates.set(tripIds[index], JSON.parse(value) as RealtimeTripUpdate);
      }
    });
    return updates;
  }

  /** When the cached feed was generated, or null when there is no fresh feed. */
  async getFeedTimestamp(): Promise<number | null> {
    const value = await this.redis.get(FEED_TIMESTAMP_KEY);
    return value === null ? null : Number(value);
  }
}
