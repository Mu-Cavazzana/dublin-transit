import { Module } from '@nestjs/common';
import { NtaRateLimitService } from './nta-rate-limit.service';
import { NtaRealtimeClient } from './nta-realtime.client';
import { RealtimeCacheService } from './realtime-cache.service';
import { RealtimePollerService } from './realtime-poller.service';

@Module({
  providers: [NtaRealtimeClient, NtaRateLimitService, RealtimeCacheService, RealtimePollerService],
  exports: [NtaRealtimeClient, RealtimeCacheService],
})
export class RealtimeModule {}
