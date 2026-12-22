import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type Redis from 'ioredis';
import { AppModule } from '../src/app.module';
import {
  NTA_CALL_KEY,
  NTA_CALL_SPACING_MS,
  NtaRateLimitService,
} from '../src/realtime/nta-rate-limit.service';
import { REDIS_CLIENT } from '../src/redis/redis.constants';

async function startApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return app;
}

// Needs PostgreSQL and Redis running (`docker compose up -d`).
describe('Limit of calls to the NTA (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    app = await startApp();
    await app.get<Redis>(REDIS_CLIENT).del(NTA_CALL_KEY);
  });

  afterEach(async () => {
    await app.get<Redis>(REDIS_CLIENT).del(NTA_CALL_KEY);
    await app.close();
  });

  it('still counts the last call after the API restarts', async () => {
    await expect(app.get(NtaRateLimitService).claim()).resolves.toBe(0);

    await app.close();
    app = await startApp();
    const waitMs = await app.get(NtaRateLimitService).claim();

    expect(waitMs).toBeGreaterThan(NTA_CALL_SPACING_MS - 10_000);
    expect(waitMs).toBeLessThanOrEqual(NTA_CALL_SPACING_MS);
  });

  it('allows one call when two copies of the API ask at the same time', async () => {
    const other = await startApp();
    try {
      const waits = await Promise.all(
        [app, other].map((instance) => instance.get(NtaRateLimitService).claim()),
      );

      expect(waits.filter((waitMs) => waitMs === 0)).toHaveLength(1);
    } finally {
      await other.close();
    }
  });

  it('allows the next call when the time is over', async () => {
    const limit = app.get(NtaRateLimitService);
    await limit.claim();
    await app.get<Redis>(REDIS_CLIENT).pexpire(NTA_CALL_KEY, 1);
    await new Promise((resolve) => setTimeout(resolve, 20));

    await expect(limit.claim()).resolves.toBe(0);
  });
});
