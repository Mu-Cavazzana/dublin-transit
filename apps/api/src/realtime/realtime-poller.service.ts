import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation';
import { NtaRateLimitService } from './nta-rate-limit.service';
import { NtaRealtimeClient } from './nta-realtime.client';
import { RealtimeCacheService } from './realtime-cache.service';

/**
 * Polls the NTA GTFS-Realtime feed on an interval and caches it in Redis.
 * It runs inside the API process and stays off when NTA_API_KEY is not set or in tests.
 */
@Injectable()
export class RealtimePollerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(RealtimePollerService.name);
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly client: NtaRealtimeClient,
    private readonly rateLimit: NtaRateLimitService,
    private readonly cache: RealtimeCacheService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') {
      return;
    }
    if (!this.client.isConfigured) {
      this.logger.warn('NTA_API_KEY is not set: realtime worker is off');
      return;
    }
    const intervalSeconds = this.config.get('GTFSR_POLL_INTERVAL_SECONDS', { infer: true });
    this.logger.log(`Polling GTFS-Realtime every ${intervalSeconds}s`);
    void this.run(intervalSeconds * 1000);
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  /**
   * Polls now, or as soon as the NTA allows it, then again after every interval. The interval
   * counts from the end of a poll, so a slow response never overlaps with the next one.
   */
  private async run(intervalMs: number): Promise<void> {
    const waitMs = await this.poll();
    if (!this.stopped) {
      this.timer = setTimeout(() => void this.run(intervalMs), waitMs || intervalMs);
    }
  }

  /**
   * Fetches the feed and caches it. Errors are logged, never thrown, so one failed poll does not
   * stop the next ones. Returns 0, or how many milliseconds are left until the NTA allows a call.
   */
  private async poll(): Promise<number> {
    try {
      const waitMs = await this.rateLimit.claim();
      if (waitMs > 0) {
        this.logger.debug(`The NTA allows the next call in ${Math.ceil(waitMs / 1000)}s`);
        return waitMs;
      }
      const feed = await this.client.fetchTripUpdates();
      if (await this.cache.saveFeed(feed)) {
        this.logger.debug(`Cached ${feed.tripUpdates.length} trip updates`);
      } else {
        const generatedAt = new Date(feed.timestamp * 1000).toISOString();
        this.logger.warn(`Ignored an old GTFS-Realtime feed, generated at ${generatedAt}`);
      }
    } catch (error) {
      this.logger.error(`GTFS-Realtime poll failed: ${(error as Error).message}`);
    }
    return 0;
  }
}
