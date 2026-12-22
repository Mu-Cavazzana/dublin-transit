import { HealthIndicatorService } from '@nestjs/terminus';
import type { NtaRealtimeClient } from '../realtime/nta-realtime.client';
import type { RealtimeCacheService } from '../realtime/realtime-cache.service';
import { RealtimeHealthIndicator } from './realtime.health';

describe('RealtimeHealthIndicator', () => {
  const getFeedTimestamp = jest.fn<Promise<number | null>, []>();
  const check = async (isConfigured = true) => {
    const indicator = new RealtimeHealthIndicator(
      new HealthIndicatorService(),
      { isConfigured } as NtaRealtimeClient,
      { getFeedTimestamp } as unknown as RealtimeCacheService,
    );
    return (await indicator.check('realtime')).realtime;
  };

  beforeEach(() => getFeedTimestamp.mockReset());

  it('is up with a recent feed', async () => {
    getFeedTimestamp.mockResolvedValue(Date.parse('2026-12-22T12:00:00Z') / 1000);

    expect(await check()).toMatchObject({
      status: 'up',
      updatedAt: new Date('2026-12-22T12:00:00Z'),
    });
  });

  it('is degraded when the last feed is too old to use', async () => {
    getFeedTimestamp.mockResolvedValue(null);

    expect(await check()).toMatchObject({
      status: 'degraded',
      message: 'No live bus times from the last 5 minutes',
    });
  });

  it('is up without a key, because live times are off on purpose', async () => {
    expect(await check(false)).toEqual({ status: 'up', message: 'Off: NTA_API_KEY is not set' });
    expect(getFeedTimestamp).not.toHaveBeenCalled();
  });

  it('is degraded, not down, when Redis fails', async () => {
    getFeedTimestamp.mockRejectedValue(new Error('connection refused'));

    expect(await check()).toMatchObject({ status: 'degraded', message: 'connection refused' });
  });
});
