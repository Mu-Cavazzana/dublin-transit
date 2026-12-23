import { Logger } from '@nestjs/common';
import type { CachedForecast, LuasForecastService } from '../luas/luas-forecast.service';
import type { RealtimeTripUpdate } from '../realtime/gtfs-realtime-decoder';
import type { RealtimeCacheService } from '../realtime/realtime-cache.service';
import { AlertPredictor, type AlertRun, type TramRun } from './alert-predictor.service';

const SCHEDULED = Date.parse('2026-12-17T10:10:00Z') / 1000;

const run = (delaySeconds: number | null = null): AlertRun => ({
  tripId: 'T1',
  serviceDate: '20261217',
  stopId: 'S1',
  stopSequence: 5,
  luasCode: null,
  scheduledArrival: new Date(SCHEDULED * 1000),
  delaySeconds,
});

const tripUpdate = (update: Partial<RealtimeTripUpdate>): RealtimeTripUpdate => ({
  tripId: 'T1',
  routeId: null,
  startDate: '20261217',
  scheduleRelationship: 'SCHEDULED',
  delay: null,
  timestamp: null,
  stopTimeUpdates: [],
  ...update,
});

describe('AlertPredictor', () => {
  const getTripUpdates = jest.fn<Promise<(RealtimeTripUpdate | null)[]>, unknown[]>();
  const getForecast = jest.fn<Promise<CachedForecast | null>, [string]>();
  const predictor = new AlertPredictor(
    { getTripUpdates } as unknown as RealtimeCacheService,
    { getForecast } as unknown as LuasForecastService,
  );

  const predict = async (alert: AlertRun, update: RealtimeTripUpdate | null) => {
    getTripUpdates.mockResolvedValue([update]);
    const [prediction] = await predictor.predict([alert]);
    return prediction;
  };

  beforeEach(() => {
    getTripUpdates.mockReset().mockResolvedValue([]);
    getForecast.mockReset().mockResolvedValue(null);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('follows the live times', async () => {
    expect(await predict(run(60), tripUpdate({ delay: 120 }))).toEqual({
      status: 'realtime',
      expectedTime: SCHEDULED + 120,
      delay: 120,
    });
  });

  it('uses the timetable for a bus that never had live times', async () => {
    expect(await predict(run(), null)).toEqual({
      status: 'scheduled',
      expectedTime: SCHEDULED,
      delay: null,
    });
  });

  // Back on the timetable, a late bus would seem to be gone already.
  it('keeps the last delay when the live times stop', async () => {
    expect(await predict(run(900), null)).toEqual({
      status: 'scheduled',
      expectedTime: SCHEDULED + 900,
      delay: 900,
    });
  });

  it('keeps it for a late bus that is canceled too', async () => {
    const canceled = tripUpdate({ scheduleRelationship: 'CANCELED' });

    expect(await predict(run(900), canceled)).toEqual({
      status: 'canceled',
      expectedTime: SCHEDULED + 900,
      delay: 900,
    });
  });

  it('works without Redis', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    getTripUpdates.mockRejectedValue(new Error('Connection is closed.'));

    const predictions = await predictor.predict([run(), run(300)]);

    expect(predictions.map(({ expectedTime }) => expectedTime)).toEqual([
      SCHEDULED,
      SCHEDULED + 300,
    ]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Connection is closed.'));
  });

  describe('for trams', () => {
    const tram = (delaySeconds: number | null = null, luasCode = 'RAN'): TramRun => ({
      luasCode,
      direction: 'outbound',
      headsign: 'Brides Glen',
      scheduledArrival: new Date(SCHEDULED * 1000),
      delaySeconds,
    });

    /** A forecast with a tram to Brides Glen, this many seconds after the time of the alert. */
    const forecast = (seconds: number): CachedForecast => ({
      stopCode: 'RAN',
      stopName: 'Ranelagh',
      message: null,
      trams: [{ direction: 'outbound', destination: 'Brides Glen', dueMinutes: 10 }],
      fetchedAt: SCHEDULED + seconds - 600,
    });

    it('follows the live forecast', async () => {
      // The time of a forecast has decimals, and the database keeps the delay in whole seconds.
      getForecast.mockResolvedValue(forecast(90.4));

      expect(await predictor.predict([tram()])).toEqual([
        { status: 'realtime', expectedTime: SCHEDULED + 90, delay: 90 },
      ]);
    });

    it('starts from where the tram was the last time', async () => {
      getForecast.mockResolvedValue(forecast(600));

      expect(await predictor.predict([tram(480)])).toEqual([
        { status: 'realtime', expectedTime: SCHEDULED + 600, delay: 600 },
      ]);
    });

    it.each([
      ['the Luas API is down', null],
      ['the forecast leaves the tram out', { ...forecast(0), trams: [] }],
    ])('keeps the last time that is known while %s', async (_case, value) => {
      getForecast.mockResolvedValue(value);

      expect(await predictor.predict([tram(120)])).toEqual([
        { status: 'scheduled', expectedTime: SCHEDULED + 120, delay: 120 },
      ]);
    });

    it('asks for each stop once, and mixes well with buses', async () => {
      getForecast.mockImplementation((code) =>
        Promise.resolve(code === 'RAN' ? forecast(60) : null),
      );
      getTripUpdates.mockResolvedValue([tripUpdate({ delay: 30 })]);

      const predictions = await predictor.predict([tram(), run(), tram(), tram(120, 'ABB')]);

      expect(predictions.map(({ delay }) => delay)).toEqual([60, 30, 60, 120]);
      expect(getForecast.mock.calls).toEqual([['RAN'], ['ABB']]);
      expect(getTripUpdates).toHaveBeenCalledWith([run()]);
    });
  });
});
