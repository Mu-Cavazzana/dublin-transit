import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { RealtimeModule } from '../realtime/realtime.module';
import { HealthController } from './health.controller';
import { RealtimeHealthIndicator } from './realtime.health';
import { RedisHealthIndicator } from './redis.health';
import { TimetableHealthIndicator } from './timetable.health';

@Module({
  imports: [TerminusModule, RealtimeModule],
  controllers: [HealthController],
  providers: [RedisHealthIndicator, TimetableHealthIndicator, RealtimeHealthIndicator],
})
export class HealthModule {}
