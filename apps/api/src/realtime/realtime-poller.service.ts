import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation';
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
  private running = false;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly client: NtaRealtimeClient,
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
    this.start(intervalSeconds * 1000);
    this.logger.log(`Polling GTFS-Realtime every ${intervalSeconds}s`);
  }

  onApplicationShutdown(): void {
    this.stop();
  }

  /** Polls once now, then on every interval. */
  start(intervalMs: number): void {
    this.stop();
    void this.poll();
    this.timer = setInterval(() => void this.poll(), intervalMs);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /**
   * Fetches the feed and caches it. Errors are logged, never thrown, so one failed
   * poll does not stop the next ones. Returns false when the poll was skipped or failed.
   */
  async poll(): Promise<boolean> {
    // A slow response must not overlap with the next poll.
    if (this.running) {
      this.logger.warn('Previous poll is still running: skipping this one');
      return false;
    }
    this.running = true;
    try {
      const feed = await this.client.fetchTripUpdates();
      if (!(await this.cache.saveFeed(feed))) {
        const generatedAt = new Date(feed.timestamp * 1000).toISOString();
        this.logger.warn(`Ignored an old GTFS-Realtime feed, generated at ${generatedAt}`);
        return false;
      }
      this.logger.debug(`Cached ${feed.tripUpdates.length} trip updates`);
      return true;
    } catch (error) {
      this.logger.error(`GTFS-Realtime poll failed: ${(error as Error).message}`);
      return false;
    } finally {
      this.running = false;
    }
  }
}
