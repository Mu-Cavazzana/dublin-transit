import { Logger } from '@nestjs/common';
import type Redis from 'ioredis';
import type { LuasClient } from './luas.client';
import { LuasRequestError, LuasUnreachableError } from './luas.client';
import {
  FORECAST_TTL_SECONDS,
  forecastKey,
  LuasForecastService,
  UNAVAILABLE_TTL_SECONDS,
  UNREACHABLE_KEY,
} from './luas-forecast.service';
import type { LuasForecast } from './luas-xml';

const NOW = Date.parse('2026-12-21T18:00:00Z');

const forecast: LuasForecast = {
  stopCode: 'RAN',
  stopName: 'Ranelagh',
  message: 'Green Line services operating normally',
  trams: [{ direction: 'inbound', destination: 'Broombridge', dueMinutes: 2 }],
};

/** A Redis stand-in for MGET and SET ... EX. */
function createRedis() {
  const values = new Map<string, string>();
  return {
    values,
    mget: jest.fn((...keys: string[]) =>
      Promise.resolve(keys.map((key) => values.get(key) ?? null)),
    ),
    set: jest.fn((key: string, value: string) => {
      values.set(key, value);
      return Promise.resolve('OK');
    }),
  };
}

function createService(fetchForecast: jest.Mock) {
  const redis = createRedis();
  const service = new LuasForecastService(
    redis as unknown as Redis,
    { fetchForecast } as unknown as LuasClient,
  );
  return { service, redis };
}

describe('LuasForecastService', () => {
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    // Keep the test output clean: failures are logged on purpose.
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('downloads a forecast and caches it with the time it was fetched', async () => {
    const fetchForecast = jest.fn().mockResolvedValue(forecast);
    const { service, redis } = createService(fetchForecast);

    const result = await service.getForecast('RAN');

    expect(result).toEqual({ ...forecast, fetchedAt: NOW / 1000 });
    expect(fetchForecast).toHaveBeenCalledWith('RAN');
    expect(redis.set).toHaveBeenCalledWith(
      forecastKey('RAN'),
      JSON.stringify(result),
      'EX',
      FORECAST_TTL_SECONDS,
    );
  });

  it('answers from the cache while the forecast is fresh', async () => {
    const fetchForecast = jest.fn().mockResolvedValue(forecast);
    const { service } = createService(fetchForecast);

    await service.getForecast('RAN');
    const second = await service.getForecast('RAN');

    expect(second?.trams).toEqual(forecast.trams);
    expect(fetchForecast).toHaveBeenCalledTimes(1);
  });

  it('makes one call for simultaneous requests', async () => {
    const fetchForecast = jest.fn().mockResolvedValue(forecast);
    const { service } = createService(fetchForecast);

    await Promise.all([service.getForecast('RAN'), service.getForecast('RAN')]);

    expect(fetchForecast).toHaveBeenCalledTimes(1);
  });

  it('waits before trying any stop again when the API cannot be reached', async () => {
    const fetchForecast = jest.fn().mockRejectedValue(new LuasUnreachableError('timeout'));
    const { service, redis } = createService(fetchForecast);

    expect(await service.getForecast('RAN')).toBeNull();
    expect(await service.getForecast('STS')).toBeNull();

    expect(fetchForecast).toHaveBeenCalledTimes(1);
    expect(redis.set).toHaveBeenCalledWith(
      UNREACHABLE_KEY,
      expect.any(String),
      'EX',
      UNAVAILABLE_TTL_SECONDS,
    );
  });

  it('still answers from the cache while the API cannot be reached', async () => {
    const fetchForecast = jest
      .fn()
      .mockResolvedValueOnce(forecast)
      .mockRejectedValueOnce(new LuasUnreachableError('timeout'));
    const { service } = createService(fetchForecast);

    await service.getForecast('RAN');
    await service.getForecast('STS');

    expect((await service.getForecast('RAN'))?.trams).toEqual(forecast.trams);
  });

  it('asks the API directly while Redis is down', async () => {
    const fetchForecast = jest.fn().mockResolvedValue(forecast);
    const { service, redis } = createService(fetchForecast);
    redis.mget.mockRejectedValue(new Error('Connection is closed.'));
    redis.set.mockRejectedValue(new Error('Connection is closed.'));

    expect((await service.getForecast('RAN'))?.trams).toEqual(forecast.trams);
  });

  it('returns null when both Redis and the API are down', async () => {
    const fetchForecast = jest.fn().mockRejectedValue(new LuasUnreachableError('timeout'));
    const { service, redis } = createService(fetchForecast);
    redis.mget.mockRejectedValue(new Error('Connection is closed.'));
    redis.set.mockRejectedValue(new Error('Connection is closed.'));

    expect(await service.getForecast('RAN')).toBeNull();
  });

  it('waits before trying a stop again when the API answers with an error for it', async () => {
    const fetchForecast = jest.fn().mockRejectedValue(new LuasRequestError('down'));
    const { service, redis } = createService(fetchForecast);

    expect(await service.getForecast('RAN')).toBeNull();
    expect(await service.getForecast('RAN')).toBeNull();
    expect(fetchForecast).toHaveBeenCalledTimes(1);
    await service.getForecast('STS');
    expect(fetchForecast).toHaveBeenCalledTimes(2);

    expect(redis.set).toHaveBeenCalledWith(
      forecastKey('RAN'),
      'unavailable',
      'EX',
      UNAVAILABLE_TTL_SECONDS,
    );
  });

  it('does not hide unexpected errors', async () => {
    const fetchForecast = jest.fn().mockRejectedValue(new TypeError('bug'));
    const { service } = createService(fetchForecast);

    await expect(service.getForecast('RAN')).rejects.toThrow('bug');
  });
});
