import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constants';
import type { RealtimeFeed, RealtimeTripUpdate } from './gtfs-realtime-decoder';

/** One run of a trip: the same trip can run on several service days. */
export interface TripRun {
  tripId: string;
  /** Service day, as YYYYMMDD. */
  serviceDate: string;
}

/** Hash of trip and service day -> trip update (JSON). */
export const TRIP_UPDATES_KEY = 'gtfsr:trip-updates';
/** When the cached feed was generated, in seconds since the Unix epoch. */
export const FEED_TIMESTAMP_KEY = 'gtfsr:feed-timestamp';
/**
 * How old a feed can get before the API falls back to the timetable. It counts from when the
 * feed was generated, so it covers both a worker that stops and a feed that is no longer updated.
 */
export const CACHE_TTL_SECONDS = 5 * 60;

/** The field of a run in the hash. The service day is empty when the update does not name it. */
const runField = (tripId: string, serviceDate: string | null) => `${tripId}|${serviceDate ?? ''}`;

/** Stores the latest GTFS-Realtime trip updates in Redis. */
@Injectable()
export class RealtimeCacheService {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  /**
   * Replaces the cached feed. Readers never see a half-written feed (MULTI is atomic).
   * Returns false, and leaves the cache as it is, when the feed is already too old.
   */
  async saveFeed(feed: RealtimeFeed): Promise<boolean> {
    const age = Date.now() / 1000 - feed.timestamp;
    const ttl = Math.min(CACHE_TTL_SECONDS, Math.ceil(CACHE_TTL_SECONDS - age));
    if (ttl <= 0) {
      return false;
    }

    const transaction = this.redis.multi().del(TRIP_UPDATES_KEY);
    if (feed.tripUpdates.length > 0) {
      const fields = Object.fromEntries(
        feed.tripUpdates.map((update) => [
          runField(update.tripId, update.startDate),
          JSON.stringify(update),
        ]),
      );
      transaction.hset(TRIP_UPDATES_KEY, fields).expire(TRIP_UPDATES_KEY, ttl);
    }
    transaction.set(FEED_TIMESTAMP_KEY, feed.timestamp, 'EX', ttl);

    const results = await transaction.exec();
    const failure = results?.find(([error]) => error !== null)?.[0];
    if (!results || failure) {
      throw failure ?? new Error('Redis transaction was aborted');
    }
    return true;
  }

  /**
   * The cached update of each run, in the same order, or null when it has none. An update that
   * does not name its service day applies to any of them.
   */
  async getTripUpdates(runs: TripRun[]): Promise<(RealtimeTripUpdate | null)[]> {
    if (runs.length === 0) {
      return [];
    }
    const values = await this.redis.hmget(
      TRIP_UPDATES_KEY,
      ...runs.map((run) => runField(run.tripId, run.serviceDate)),
      ...runs.map((run) => runField(run.tripId, null)),
    );
    return runs.map((_run, index) => {
      const value = values[index] ?? values[runs.length + index];
      return value === null ? null : (JSON.parse(value) as RealtimeTripUpdate);
    });
  }

  /** When the cached feed was generated, or null when there is no fresh feed. */
  async getFeedTimestamp(): Promise<number | null> {
    const value = await this.redis.get(FEED_TIMESTAMP_KEY);
    return value === null ? null : Number(value);
  }
}
