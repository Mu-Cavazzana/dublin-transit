import { Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { NtaRealtimeClient } from '../realtime/nta-realtime.client';
import { CACHE_TTL_SECONDS, RealtimeCacheService } from '../realtime/realtime-cache.service';

/**
 * Warns when the live bus times get old. It is never down, because the API still works: it
 * answers with the timetable.
 */
@Injectable()
export class RealtimeHealthIndicator {
  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,
    private readonly client: NtaRealtimeClient,
    private readonly cache: RealtimeCacheService,
  ) {}

  check<const TKey extends string>(key: TKey) {
    const session = this.healthIndicatorService.check(key);
    if (!this.client.isConfigured) {
      return session.up('Off: NTA_API_KEY is not set');
    }
    return session
      .attempt(() => this.findUpdate())
      .withSuccessData((updatedAt) => ({ updatedAt }))
      .withTimeout(1000)
      .degradedOnFailure();
  }

  /** When the cached feed was generated, or an error when it is too old to use. */
  private async findUpdate(): Promise<Date> {
    // The cache forgets a feed when it gets too old.
    const timestamp = await this.cache.getFeedTimestamp();
    if (timestamp === null) {
      throw new Error(`No live bus times from the last ${CACHE_TTL_SECONDS / 60} minutes`);
    }
    return new Date(timestamp * 1000);
  }
}
