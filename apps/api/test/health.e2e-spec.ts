import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type Redis from 'ioredis';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { NtaRealtimeClient } from '../src/realtime/nta-realtime.client';
import { FEED_TIMESTAMP_KEY } from '../src/realtime/realtime-cache.service';
import { REDIS_CLIENT } from '../src/redis/redis.constants';

// Needs PostgreSQL and Redis running (`docker compose up -d`).
// Replaces the list of imports, so it runs on the test database only (see test-env.ts).
describe('GET /health (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: Redis;

  const clean = async () => {
    await prisma.gtfsImport.deleteMany();
    await redis.del(FEED_TIMESTAMP_KEY);
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(NtaRealtimeClient)
      .useValue({ isConfigured: true })
      .compile();
    app = moduleRef.createNestApplication();
    app.enableShutdownHooks();
    await app.init();
    prisma = app.get(PrismaService);
    redis = app.get(REDIS_CLIENT);
  });

  beforeEach(clean);

  afterAll(async () => {
    await clean();
    await app.close();
  });

  it('is ok while everything works and the data is recent', async () => {
    const now = new Date();
    await prisma.gtfsImport.create({
      data: { source: 'fixture', status: 'SUCCEEDED', startedAt: now, checkedAt: now },
    });
    await redis.set(FEED_TIMESTAMP_KEY, 1_797_940_800);

    const response = await request(app.getHttpServer()).get('/health').expect(200);

    expect(response.body).toMatchObject({
      status: 'ok',
      info: {
        database: { status: 'up' },
        redis: { status: 'up' },
        timetable: { status: 'up', importedAt: now.toISOString(), checkedAt: now.toISOString() },
        realtime: { status: 'up', updatedAt: '2026-12-22T12:00:00.000Z' },
      },
    });
  });

  // Docker asks this address whether the API works, so old data must not answer 503.
  it('warns about old data and still answers 200', async () => {
    const response = await request(app.getHttpServer()).get('/health').expect(200);

    expect(response.body).toMatchObject({
      status: 'degraded',
      info: {
        database: { status: 'up' },
        redis: { status: 'up' },
        timetable: { status: 'degraded', message: 'No timetable was imported yet' },
        realtime: { status: 'degraded', message: 'No live bus times from the last 5 minutes' },
      },
    });
  });
});
