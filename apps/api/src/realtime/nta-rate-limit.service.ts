import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constants';

/** Exists in Redis while it is too early to call the NTA again. */
export const NTA_CALL_KEY = 'gtfsr:last-call';
/**
 * The NTA allows one call every 60 seconds for each key:
 * https://developer.nationaltransport.ie/usagepolicy
 * The extra second is for a call that takes less time to get there than the one before it.
 */
export const NTA_CALL_SPACING_MS = 61_000;

/**
 * Keeps the calls to the NTA apart. The time of the last one is in Redis, so the limit also holds
 * when the API restarts, or when two of them share the same Redis.
 */
@Injectable()
export class NtaRateLimitService {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  /**
   * Asks to call the NTA now. Returns 0 when it is allowed, which also starts the wait for the
   * next call, or how many milliseconds to wait before asking again.
   */
  async claim(): Promise<number> {
    const claimed = await this.redis.set(
      NTA_CALL_KEY,
      new Date().toISOString(),
      'PX',
      NTA_CALL_SPACING_MS,
      'NX',
    );
    if (claimed) {
      return 0;
    }
    // The wait can end between the two commands, and then there is no time left to read.
    return Math.max(await this.redis.pttl(NTA_CALL_KEY), 1000);
  }
}
