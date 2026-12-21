import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation';
import type { RealtimeFeed } from './gtfs-realtime-decoder';
import type { NtaRealtimeClient } from './nta-realtime.client';
import type { RealtimeCacheService } from './realtime-cache.service';
import { RealtimePollerService } from './realtime-poller.service';

const feed: RealtimeFeed = { timestamp: 1_797_436_800, tripUpdates: [] };

function createPoller(env: Partial<Env> = {}, isConfigured = true) {
  const values: Partial<Env> = { NODE_ENV: 'development', GTFSR_POLL_INTERVAL_SECONDS: 60, ...env };
  const config = { get: (key: keyof Env) => values[key] } as ConfigService<Env, true>;
  const client = { isConfigured, fetchTripUpdates: jest.fn().mockResolvedValue(feed) };
  const cache = { saveFeed: jest.fn().mockResolvedValue(true) };
  const poller = new RealtimePollerService(
    config,
    client as unknown as NtaRealtimeClient,
    cache as unknown as RealtimeCacheService,
  );
  return { poller, client, cache };
}

describe('RealtimePollerService', () => {
  let logError: jest.SpyInstance;
  let logWarning: jest.SpyInstance;

  beforeEach(() => {
    // Keep the test output clean: failed polls are logged on purpose.
    logError = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    logWarning = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('poll', () => {
    it('fetches the feed and caches it', async () => {
      const { poller, cache } = createPoller();

      await expect(poller.poll()).resolves.toBe(true);

      expect(cache.saveFeed).toHaveBeenCalledWith(feed);
    });

    it('logs a failed fetch instead of throwing, and keeps the cache as it was', async () => {
      const { poller, client, cache } = createPoller();
      client.fetchTripUpdates.mockRejectedValue(new Error('NTA API answered 503'));

      await expect(poller.poll()).resolves.toBe(false);

      expect(cache.saveFeed).not.toHaveBeenCalled();
      expect(logError).toHaveBeenCalledWith(expect.stringContaining('NTA API answered 503'));
    });

    it('works again after a failed poll', async () => {
      const { poller, client, cache } = createPoller();
      client.fetchTripUpdates.mockRejectedValueOnce(new Error('NTA API answered 503'));

      await poller.poll();
      await expect(poller.poll()).resolves.toBe(true);

      expect(cache.saveFeed).toHaveBeenCalledTimes(1);
    });

    it('warns when the NTA keeps sending an old feed', async () => {
      const { poller, cache } = createPoller();
      cache.saveFeed.mockResolvedValue(false);

      await expect(poller.poll()).resolves.toBe(false);

      expect(logWarning).toHaveBeenCalledWith(expect.stringContaining('2026-12-16T'));
    });

    it('skips a poll while the previous one is still running', async () => {
      const { poller, client } = createPoller();
      let finish: (value: RealtimeFeed) => void = () => undefined;
      client.fetchTripUpdates.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));

      const first = poller.poll();
      await expect(poller.poll()).resolves.toBe(false);
      finish(feed);

      await expect(first).resolves.toBe(true);
      expect(client.fetchTripUpdates).toHaveBeenCalledTimes(1);
    });
  });

  describe('onApplicationBootstrap', () => {
    it('polls right away and then on every interval', async () => {
      jest.useFakeTimers();
      const { poller, client } = createPoller({ GTFSR_POLL_INTERVAL_SECONDS: 60 });

      poller.onApplicationBootstrap();
      await jest.advanceTimersByTimeAsync(0);
      expect(client.fetchTripUpdates).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(60_000);
      expect(client.fetchTripUpdates).toHaveBeenCalledTimes(2);

      poller.onApplicationShutdown();
      await jest.advanceTimersByTimeAsync(60_000);
      expect(client.fetchTripUpdates).toHaveBeenCalledTimes(2);
    });

    it('stays off without an API key', async () => {
      jest.useFakeTimers();
      const { poller, client } = createPoller({}, false);

      poller.onApplicationBootstrap();
      await jest.advanceTimersByTimeAsync(120_000);

      expect(client.fetchTripUpdates).not.toHaveBeenCalled();
    });

    it('stays off in tests', async () => {
      jest.useFakeTimers();
      const { poller, client } = createPoller({ NODE_ENV: 'test' });

      poller.onApplicationBootstrap();
      await jest.advanceTimersByTimeAsync(120_000);

      expect(client.fetchTripUpdates).not.toHaveBeenCalled();
    });
  });
});
