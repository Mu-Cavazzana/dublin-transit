import { Logger } from '@nestjs/common';
import type { RealtimeTripUpdate } from '../realtime/gtfs-realtime-decoder';
import type { RealtimeCacheService } from '../realtime/realtime-cache.service';
import { AlertPredictor, type AlertRun } from './alert-predictor.service';

const SCHEDULED = Date.parse('2026-12-17T10:10:00Z') / 1000;

const run = (delaySeconds: number | null = null): AlertRun => ({
  tripId: 'T1',
  serviceDate: '20261217',
  stopId: 'S1',
  stopSequence: 5,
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
  const predictor = new AlertPredictor({ getTripUpdates } as unknown as RealtimeCacheService);

  const predict = async (alert: AlertRun, update: RealtimeTripUpdate | null) => {
    getTripUpdates.mockResolvedValue([update]);
    const [prediction] = await predictor.predict([alert]);
    return prediction;
  };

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
});
