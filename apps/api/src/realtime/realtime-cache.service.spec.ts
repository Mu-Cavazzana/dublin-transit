import type Redis from 'ioredis';
import type { RealtimeTripUpdate } from './gtfs-realtime-decoder';
import {
  CACHE_TTL_SECONDS,
  FEED_TIMESTAMP_KEY,
  LAST_PREDICTION_PREFIX,
  LAST_PREDICTION_TTL_SECONDS,
  type LastPrediction,
  RealtimeCacheService,
  TRIP_UPDATES_KEY,
} from './realtime-cache.service';

const tripUpdate = (tripId: string, startDate: string | null = '20261217'): RealtimeTripUpdate => ({
  tripId,
  routeId: 'R1',
  startDate,
  scheduleRelationship: 'SCHEDULED',
  delay: null,
  timestamp: null,
  stopTimeUpdates: [
    {
      stopSequence: 1,
      stopId: 'S1',
      arrival: { delay: 120, time: null },
      departure: null,
      scheduleRelationship: 'SCHEDULED',
    },
  ],
});

/** Records the commands queued in a MULTI, in order. */
function createRedis(execResult: [Error | null, unknown][] | null = []) {
  const commands: unknown[][] = [];
  const transaction = {
    del: (...args: unknown[]) => (commands.push(['del', ...args]), transaction),
    hset: (...args: unknown[]) => (commands.push(['hset', ...args]), transaction),
    expire: (...args: unknown[]) => (commands.push(['expire', ...args]), transaction),
    set: (...args: unknown[]) => (commands.push(['set', ...args]), transaction),
    exec: jest.fn().mockResolvedValue(execResult),
  };
  const redis = {
    multi: () => transaction,
    hmget: jest.fn(),
    mget: jest.fn(),
    get: jest.fn(),
  };
  return { redis, commands, service: new RealtimeCacheService(redis as unknown as Redis) };
}

describe('RealtimeCacheService', () => {
  describe('saveFeed', () => {
    const now = 1_797_436_800;

    beforeEach(() => {
      jest.spyOn(Date, 'now').mockReturnValue(now * 1000);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('replaces the trip updates and the feed timestamp in one transaction', async () => {
      const { service, commands } = createRedis();

      await expect(
        service.saveFeed({ timestamp: now, tripUpdates: [tripUpdate('T1')] }),
      ).resolves.toBe(true);

      expect(commands).toEqual([
        ['del', TRIP_UPDATES_KEY],
        ['hset', TRIP_UPDATES_KEY, { 'T1|20261217': JSON.stringify(tripUpdate('T1')) }],
        ['expire', TRIP_UPDATES_KEY, CACHE_TTL_SECONDS],
        ['set', FEED_TIMESTAMP_KEY, now, 'EX', CACHE_TTL_SECONDS],
        [
          'set',
          `${LAST_PREDICTION_PREFIX}T1|20261217`,
          JSON.stringify({ seenAt: now, update: tripUpdate('T1') }),
          'EX',
          LAST_PREDICTION_TTL_SECONDS,
        ],
      ]);
    });

    it.each([
      ['a canceled trip', { scheduleRelationship: 'CANCELED' }],
      ['a trip without times', { stopTimeUpdates: [] }],
      [
        'a trip whose stops have no data',
        {
          stopTimeUpdates: [
            {
              stopSequence: 1,
              stopId: 'S1',
              arrival: null,
              departure: null,
              scheduleRelationship: 'NO_DATA',
            },
          ],
        },
      ],
    ] as const)(
      'does not put %s in the place of its last prediction',
      async (_label, overrides) => {
        const { service, commands } = createRedis();
        const update = { ...tripUpdate('T1'), ...overrides } as RealtimeTripUpdate;

        await service.saveFeed({ timestamp: now, tripUpdates: [update] });

        expect(commands.filter(([command]) => command === 'set')).toEqual([
          ['set', FEED_TIMESTAMP_KEY, now, 'EX', CACHE_TTL_SECONDS],
        ]);
      },
    );

    it('keeps the updates of a trip that runs on two service days apart', async () => {
      const { service, commands } = createRedis();
      const updates = [tripUpdate('T1', '20261216'), tripUpdate('T1', '20261217')];

      await service.saveFeed({ timestamp: now, tripUpdates: updates });

      expect(commands[1]).toEqual([
        'hset',
        TRIP_UPDATES_KEY,
        {
          'T1|20261216': JSON.stringify(updates[0]),
          'T1|20261217': JSON.stringify(updates[1]),
        },
      ]);
    });

    it('counts the expiry from when the feed was generated, not from when it was saved', async () => {
      const { service, commands } = createRedis();

      await service.saveFeed({ timestamp: now - 120, tripUpdates: [tripUpdate('T1')] });

      expect(commands).toContainEqual(['expire', TRIP_UPDATES_KEY, CACHE_TTL_SECONDS - 120]);
      expect(commands).toContainEqual([
        'set',
        FEED_TIMESTAMP_KEY,
        now - 120,
        'EX',
        CACHE_TTL_SECONDS - 120,
      ]);
    });

    it('never keeps a feed longer than the limit, even if its clock runs ahead', async () => {
      const { service, commands } = createRedis();

      await service.saveFeed({ timestamp: now + 600, tripUpdates: [tripUpdate('T1')] });

      expect(commands).toContainEqual(['expire', TRIP_UPDATES_KEY, CACHE_TTL_SECONDS]);
    });

    it('refuses a feed that is already too old', async () => {
      const { service, commands } = createRedis();

      await expect(
        service.saveFeed({ timestamp: now - CACHE_TTL_SECONDS, tripUpdates: [tripUpdate('T1')] }),
      ).resolves.toBe(false);

      expect(commands).toEqual([]);
    });

    it('clears the trip updates when the feed is empty', async () => {
      const { service, commands } = createRedis();

      await service.saveFeed({ timestamp: now, tripUpdates: [] });

      expect(commands.map(([command]) => command)).toEqual(['del', 'set']);
    });

    it('throws when a command in the transaction fails', async () => {
      const { service } = createRedis([
        [null, 1],
        [new Error('OOM'), null],
      ]);

      await expect(
        service.saveFeed({ timestamp: now, tripUpdates: [tripUpdate('T1')] }),
      ).rejects.toThrow('OOM');
    });

    it('throws when the transaction is aborted', async () => {
      const { service } = createRedis(null);

      await expect(service.saveFeed({ timestamp: now, tripUpdates: [] })).rejects.toThrow(
        'aborted',
      );
    });
  });

  describe('getTripUpdates', () => {
    const T1 = { tripId: 'T1', serviceDate: '20261217' };
    const T2 = { tripId: 'T2', serviceDate: '20261217' };
    /** Answers from a hash with these updates. */
    const store = (...updates: RealtimeTripUpdate[]) => {
      const { service, redis } = createRedis();
      const hash = new Map(
        updates.map((update) => [
          `${update.tripId}|${update.startDate ?? ''}`,
          JSON.stringify(update),
        ]),
      );
      redis.hmget.mockImplementation((_key: string, ...fields: string[]) =>
        Promise.resolve(fields.map((field) => hash.get(field) ?? null)),
      );
      return service;
    };

    it('returns the update of each run, or null when it has none', async () => {
      const service = store(tripUpdate('T1'));

      expect(await service.getTripUpdates([T1, T2])).toEqual([tripUpdate('T1'), null]);
    });

    it('does not give a run the update of another service day', async () => {
      const service = store(tripUpdate('T1', '20261216'));

      expect(await service.getTripUpdates([T1])).toEqual([null]);
    });

    it('uses an update that names no service day, unless there is one for the day', async () => {
      const undated = tripUpdate('T1', null);

      expect(await store(undated).getTripUpdates([T1])).toEqual([undated]);
      expect(await store(undated, tripUpdate('T1')).getTripUpdates([T1])).toEqual([
        tripUpdate('T1'),
      ]);
    });

    it('skips Redis when no trips are asked for', async () => {
      const { service, redis } = createRedis();

      expect(await service.getTripUpdates([])).toEqual([]);
      expect(redis.hmget).not.toHaveBeenCalled();
    });
  });

  describe('getLastPredictions', () => {
    const T1 = { tripId: 'T1', serviceDate: '20261217' };
    const T2 = { tripId: 'T2', serviceDate: '20261217' };
    const seen = (update: RealtimeTripUpdate): LastPrediction => ({ seenAt: 1000, update });
    /** Answers from keys with these predictions. */
    const store = (...predictions: LastPrediction[]) => {
      const { service, redis } = createRedis();
      const values = new Map(
        predictions.map((prediction) => [
          `${LAST_PREDICTION_PREFIX}${prediction.update.tripId}|${prediction.update.startDate ?? ''}`,
          JSON.stringify(prediction),
        ]),
      );
      redis.mget.mockImplementation((...keys: string[]) =>
        Promise.resolve(keys.map((key) => values.get(key) ?? null)),
      );
      return service;
    };

    it('returns the last prediction of each run, or null when it never had one', async () => {
      const service = store(seen(tripUpdate('T1')), seen(tripUpdate('T2', '20261216')));

      expect(await service.getLastPredictions([T2, T1])).toEqual([null, seen(tripUpdate('T1'))]);
    });

    it('uses one that names no service day, unless there is one for the day', async () => {
      const undated = seen(tripUpdate('T1', null));
      const dated = seen(tripUpdate('T1'));

      expect(await store(undated).getLastPredictions([T1])).toEqual([undated]);
      expect(await store(undated, dated).getLastPredictions([T1])).toEqual([dated]);
    });

    it('skips Redis when no trips are asked for', async () => {
      const { service, redis } = createRedis();

      expect(await service.getLastPredictions([])).toEqual([]);
      expect(redis.mget).not.toHaveBeenCalled();
    });
  });

  describe('getFeedTimestamp', () => {
    it('returns the cached timestamp as a number, or null', async () => {
      const { service, redis } = createRedis();
      redis.get.mockResolvedValueOnce('1797436800').mockResolvedValueOnce(null);

      expect(await service.getFeedTimestamp()).toBe(1_797_436_800);
      expect(await service.getFeedTimestamp()).toBeNull();
    });
  });
});
