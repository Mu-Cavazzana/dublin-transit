import { Module } from '@nestjs/common';
import { NtaRealtimeClient } from './nta-realtime.client';
import { RealtimeCacheService } from './realtime-cache.service';
import { RealtimePollerService } from './realtime-poller.service';

@Module({
  providers: [NtaRealtimeClient, RealtimeCacheService, RealtimePollerService],
  exports: [NtaRealtimeClient, RealtimeCacheService],
})
export class RealtimeModule {}
