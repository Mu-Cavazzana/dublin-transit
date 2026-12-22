import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation';
import type { RealtimeFeed } from './gtfs-realtime-decoder';
import type { NtaRateLimitService } from './nta-rate-limit.service';
import type { NtaRealtimeClient } from './nta-realtime.client';
import type { RealtimeCacheService } from './realtime-cache.service';
import { RealtimePollerService } from './realtime-poller.service';

const feed: RealtimeFeed = { timestamp: 1_797_436_800, tripUpdates: [] };

function createPoller(env: Partial<Env> = {}, isConfigured = true) {
  const values: Partial<Env> = { NODE_ENV: 'development', GTFSR_POLL_INTERVAL_SECONDS: 60, ...env };
  const config = { get: (key: keyof Env) => values[key] } as ConfigService<Env, true>;
  const client = { isConfigured, fetchTripUpdates: jest.fn().mockResolvedValue(feed) };
  const rateLimit = { claim: jest.fn().mockResolvedValue(0) };
  const cache = { saveFeed: jest.fn().mockResolvedValue(true) };
  const poller = new RealtimePollerService(
    config,
    client as unknown as NtaRealtimeClient,
    rateLimit as unknown as NtaRateLimitService,
    cache as unknown as RealtimeCacheService,
  );
  return { poller, client, rateLimit, cache };
}

describe('RealtimePollerService', () => {
  let logError: jest.SpyInstance;
  let logWarning: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    // Keep the test output clean: failed polls are logged on purpose.
    logError = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    logWarning = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    jest.spyOn(Logger.prototype, 'debug').mockImplementation();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);

  it('fetches the feed right away and caches it, then again after every interval', async () => {
    const { poller, client, cache } = createPoller({ GTFSR_POLL_INTERVAL_SECONDS: 90 });

    poller.onApplicationBootstrap();
    await advance(0);
    expect(client.fetchTripUpdates).toHaveBeenCalledTimes(1);
    expect(cache.saveFeed).toHaveBeenCalledWith(feed);

    await advance(89_999);
    expect(client.fetchTripUpdates).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(client.fetchTripUpdates).toHaveBeenCalledTimes(2);
  });

  it('waits until the NTA allows a call, for example after a restart', async () => {
    const { poller, client, rateLimit } = createPoller();
    rateLimit.claim.mockResolvedValueOnce(42_000);

    poller.onApplicationBootstrap();
    await advance(41_999);
    expect(client.fetchTripUpdates).not.toHaveBeenCalled();

    await advance(1);
    expect(client.fetchTripUpdates).toHaveBeenCalledTimes(1);
  });

  it('counts the interval from the end of a slow call', async () => {
    const { poller, client } = createPoller();
    client.fetchTripUpdates.mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(() => resolve(feed), 15_000)),
    );

    poller.onApplicationBootstrap();
    await advance(74_999);
    expect(client.fetchTripUpdates).toHaveBeenCalledTimes(1);

    await advance(1);
    expect(client.fetchTripUpdates).toHaveBeenCalledTimes(2);
  });

  it('logs a failed fetch, keeps the cache as it was and tries again after the interval', async () => {
    const { poller, client, cache } = createPoller();
    client.fetchTripUpdates.mockRejectedValueOnce(new Error('NTA API answered 503'));

    poller.onApplicationBootstrap();
    await advance(0);
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('NTA API answered 503'));
    expect(cache.saveFeed).not.toHaveBeenCalled();

    await advance(60_000);
    expect(cache.saveFeed).toHaveBeenCalledTimes(1);
  });

  it('does not call the NTA while Redis cannot tell when the last call was', async () => {
    const { poller, client, rateLimit } = createPoller();
    rateLimit.claim.mockRejectedValueOnce(new Error('Connection is closed.'));

    poller.onApplicationBootstrap();
    await advance(0);
    expect(client.fetchTripUpdates).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('Connection is closed.'));

    await advance(60_000);
    expect(client.fetchTripUpdates).toHaveBeenCalledTimes(1);
  });

  it('warns when the NTA keeps sending an old feed', async () => {
    const { poller, cache } = createPoller();
    cache.saveFeed.mockResolvedValue(false);

    poller.onApplicationBootstrap();
    await advance(0);

    expect(logWarning).toHaveBeenCalledWith(expect.stringContaining('2026-12-16T'));
  });

  it('stops with the app, also during a call', async () => {
    const { poller, client } = createPoller();
    let finish: (value: RealtimeFeed) => void = () => undefined;
    client.fetchTripUpdates.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));

    poller.onApplicationBootstrap();
    await advance(0);
    poller.onApplicationShutdown();
    finish(feed);
    await advance(120_000);

    expect(client.fetchTripUpdates).toHaveBeenCalledTimes(1);
  });

  it('stays off without an API key', async () => {
    const { poller, rateLimit, client } = createPoller({}, false);

    poller.onApplicationBootstrap();
    await advance(120_000);

    expect(rateLimit.claim).not.toHaveBeenCalled();
    expect(client.fetchTripUpdates).not.toHaveBeenCalled();
  });

  it('stays off in tests', async () => {
    const { poller, rateLimit, client } = createPoller({ NODE_ENV: 'test' });

    poller.onApplicationBootstrap();
    await advance(120_000);

    expect(rateLimit.claim).not.toHaveBeenCalled();
    expect(client.fetchTripUpdates).not.toHaveBeenCalled();
  });
});
