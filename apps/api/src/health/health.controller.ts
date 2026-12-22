import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService, PrismaHealthIndicator } from '@nestjs/terminus';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeHealthIndicator } from './realtime.health';
import { RedisHealthIndicator } from './redis.health';
import { TimetableHealthIndicator } from './timetable.health';

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly prismaHealth: PrismaHealthIndicator,
    private readonly redisHealth: RedisHealthIndicator,
    private readonly timetableHealth: TimetableHealthIndicator,
    private readonly realtimeHealth: RealtimeHealthIndicator,
    private readonly prisma: PrismaService,
  ) {}

  /** Answers 503 when PostgreSQL or Redis is down, but 200 when the data is only old. */
  @Get()
  @HealthCheck()
  check() {
    return this.health.check([
      () => this.prismaHealth.pingCheck('database', this.prisma, { timeout: 1000 }),
      () => this.redisHealth.pingCheck('redis'),
      () => this.timetableHealth.check('timetable'),
      () => this.realtimeHealth.check('realtime'),
    ]);
  }
}
