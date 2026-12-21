import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ArrivalsModule } from './arrivals/arrivals.module';
import { validateEnv } from './config/env.validation';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { RealtimeModule } from './realtime/realtime.module';
import { RedisModule } from './redis/redis.module';
import { StopsModule } from './stops/stops.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // The .env file lives at the repository root, shared with docker-compose.yml.
      envFilePath: [resolve(__dirname, '../../../.env')],
      validate: validateEnv,
    }),
    PrismaModule,
    RedisModule,
    HealthModule,
    RealtimeModule,
    StopsModule,
    ArrivalsModule,
  ],
})
export class AppModule {}
