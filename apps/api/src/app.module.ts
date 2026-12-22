import { Module } from '@nestjs/common';
import { AlertsModule } from './alerts/alerts.module';
import { ArrivalsModule } from './arrivals/arrivals.module';
import { loadConfig } from './config/config.module';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { RealtimeModule } from './realtime/realtime.module';
import { RedisModule } from './redis/redis.module';
import { StopsModule } from './stops/stops.module';

@Module({
  imports: [
    loadConfig(),
    PrismaModule,
    RedisModule,
    HealthModule,
    RealtimeModule,
    StopsModule,
    ArrivalsModule,
    AlertsModule,
  ],
})
export class AppModule {}
