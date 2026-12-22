import type Redis from 'ioredis';
import { NTA_CALL_SPACING_MS, NtaRateLimitService } from './nta-rate-limit.service';

/** A stand-in for Redis that knows only the commands of the limit, with its own clock. */
function createRedis() {
  let now = 0;
  const expiries = new Map<string, number>();
  const ttl = (key: string) => (expiries.get(key) ?? -Infinity) - now;
  return {
    advance: (ms: number) => (now += ms),
    set: jest.fn((key: string, _value: string, _px: 'PX', ms: number, _nx: 'NX') => {
      if (ttl(key) > 0) return Promise.resolve(null);
      expiries.set(key, now + ms);
      return Promise.resolve('OK');
    }),
    pttl: jest.fn((key: string) => Promise.resolve(ttl(key) > 0 ? ttl(key) : -2)),
  };
}

describe('NtaRateLimitService', () => {
  it('allows a call when there was none in the last minute', async () => {
    const limit = new NtaRateLimitService(createRedis() as unknown as Redis);

    await expect(limit.claim()).resolves.toBe(0);
  });

  it('does not allow another call in the 60 seconds that the NTA asks for', async () => {
    const redis = createRedis();
    const limit = new NtaRateLimitService(redis as unknown as Redis);
    await limit.claim();

    redis.advance(60_000);

    await expect(limit.claim()).resolves.toBeGreaterThan(0);
  });

  it('says how long to wait after a call, also to an API that has just started', async () => {
    const redis = createRedis();
    await new NtaRateLimitService(redis as unknown as Redis).claim();
    redis.advance(20_000);

    const restarted = new NtaRateLimitService(redis as unknown as Redis);
    const waitMs = await restarted.claim();

    expect(waitMs).toBe(NTA_CALL_SPACING_MS - 20_000);
    redis.advance(waitMs);
    await expect(restarted.claim()).resolves.toBe(0);
  });

  it('never answers "now" for a call it did not allow', async () => {
    const redis = createRedis();
    const limit = new NtaRateLimitService(redis as unknown as Redis);
    await limit.claim();
    // The time ran out between the two commands.
    redis.pttl.mockResolvedValueOnce(-2);

    await expect(limit.claim()).resolves.toBeGreaterThan(0);
  });

  it('fails when Redis does, so nobody calls the NTA without knowing', async () => {
    const redis = createRedis();
    redis.set.mockRejectedValue(new Error('Connection is closed.'));

    await expect(new NtaRateLimitService(redis as unknown as Redis).claim()).rejects.toThrow(
      'Connection is closed.',
    );
  });
});
