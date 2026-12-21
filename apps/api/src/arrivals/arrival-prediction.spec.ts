import type { RealtimeStopTimeUpdate, RealtimeTripUpdate } from '../realtime/gtfs-realtime-decoder';
import { predictArrival, type ScheduledStop } from './arrival-prediction';

const stop: ScheduledStop = { stopSequence: 5, stopId: 'S5', scheduledTime: 10_000 };

const stopUpdate = (update: Partial<RealtimeStopTimeUpdate>): RealtimeStopTimeUpdate => ({
  stopSequence: null,
  stopId: null,
  arrival: null,
  departure: null,
  scheduleRelationship: 'SCHEDULED',
  ...update,
});

const trip = (update: Partial<RealtimeTripUpdate> = {}): RealtimeTripUpdate => ({
  tripId: 'T1',
  routeId: null,
  startDate: null,
  scheduleRelationship: 'SCHEDULED',
  delay: null,
  timestamp: null,
  stopTimeUpdates: [],
  ...update,
});

describe('predictArrival', () => {
  it('falls back to the timetable without a trip update', () => {
    expect(predictArrival(stop, undefined)).toEqual({
      status: 'scheduled',
      expectedTime: 10_000,
      delay: null,
    });
  });

  it('marks a canceled trip', () => {
    expect(predictArrival(stop, trip({ scheduleRelationship: 'CANCELED' })).status).toBe(
      'canceled',
    );
  });

  it('marks a skipped stop', () => {
    const update = trip({
      stopTimeUpdates: [stopUpdate({ stopSequence: 5, scheduleRelationship: 'SKIPPED' })],
    });

    expect(predictArrival(stop, update).status).toBe('skipped');
  });

  it('uses the arrival delay sent for this stop', () => {
    const update = trip({
      stopTimeUpdates: [stopUpdate({ stopSequence: 5, arrival: { delay: 120, time: null } })],
    });

    expect(predictArrival(stop, update)).toEqual({
      status: 'realtime',
      expectedTime: 10_120,
      delay: 120,
    });
  });

  it('prefers an absolute predicted time over a delay', () => {
    const update = trip({
      stopTimeUpdates: [stopUpdate({ stopSequence: 5, arrival: { delay: 120, time: 9_940 } })],
    });

    expect(predictArrival(stop, update)).toMatchObject({ expectedTime: 9_940, delay: -60 });
  });

  it('uses the departure when the arrival is missing', () => {
    const update = trip({
      stopTimeUpdates: [stopUpdate({ stopSequence: 5, departure: { delay: 30, time: null } })],
    });

    expect(predictArrival(stop, update).delay).toBe(30);
  });

  it('matches by stop_id when the update has no stop_sequence', () => {
    const update = trip({
      stopTimeUpdates: [stopUpdate({ stopId: 'S5', arrival: { delay: 45, time: null } })],
    });

    expect(predictArrival(stop, update).delay).toBe(45);
  });

  it('carries the delay of the closest earlier stop forward', () => {
    const update = trip({
      stopTimeUpdates: [
        stopUpdate({ stopSequence: 1, departure: { delay: 60, time: null } }),
        stopUpdate({ stopSequence: 3, arrival: { delay: 180, time: null } }),
        stopUpdate({ stopSequence: 8, arrival: { delay: 600, time: null } }),
      ],
    });

    expect(predictArrival(stop, update)).toMatchObject({ status: 'realtime', delay: 180 });
  });

  it('carries the departure delay of an earlier stop, which is more recent than its arrival', () => {
    const update = trip({
      stopTimeUpdates: [
        stopUpdate({
          stopSequence: 3,
          arrival: { delay: 60, time: null },
          departure: { delay: 600, time: null },
        }),
      ],
    });

    expect(predictArrival(stop, update).delay).toBe(600);
  });

  it('carries a delay past a skipped stop', () => {
    const update = trip({
      stopTimeUpdates: [
        stopUpdate({ stopSequence: 2, departure: { delay: 300, time: null } }),
        stopUpdate({ stopSequence: 4, scheduleRelationship: 'SKIPPED' }),
      ],
    });

    expect(predictArrival(stop, update).delay).toBe(300);
  });

  it('does not carry a delay past a stop that says NO_DATA', () => {
    const update = trip({
      delay: 240,
      stopTimeUpdates: [
        stopUpdate({ stopSequence: 1, departure: { delay: 300, time: null } }),
        stopUpdate({ stopSequence: 3, scheduleRelationship: 'NO_DATA' }),
      ],
    });

    expect(predictArrival(stop, update)).toEqual({
      status: 'scheduled',
      expectedTime: 10_000,
      delay: null,
    });
  });

  it('prefers the delay of an earlier stop over the trip-level delay', () => {
    const update = trip({
      delay: 240,
      stopTimeUpdates: [stopUpdate({ stopSequence: 3, departure: { delay: 60, time: null } })],
    });

    expect(predictArrival(stop, update).delay).toBe(60);
  });

  it('uses the trip-level delay when no stop update applies', () => {
    expect(predictArrival(stop, trip({ delay: 240 })).delay).toBe(240);
  });

  it('keeps the timetable when the stop says NO_DATA', () => {
    const update = trip({
      delay: 240,
      stopTimeUpdates: [stopUpdate({ stopSequence: 5, scheduleRelationship: 'NO_DATA' })],
    });

    expect(predictArrival(stop, update).status).toBe('scheduled');
  });
});
