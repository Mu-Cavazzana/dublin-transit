import type { RealtimeStopTimeUpdate, RealtimeTripUpdate } from '../realtime/gtfs-realtime-decoder';
import type { LastPrediction } from '../realtime/realtime-cache.service';
import {
  isListed,
  type KnownArrival,
  NO_SIGNAL_LISTED_SECONDS,
  SIGNAL_GRACE_SECONDS,
  withoutLiveTime,
} from './live-signal';

const minutes = (count: number) => count * 60;

/** The fifth stop of a trip, due at 08:00. */
const DUE = Date.parse('2026-12-28T08:00:00Z') / 1000;
const stop = { stopSequence: 5, stopId: 'S5', scheduledTime: DUE };
/** When the trip leaves its first stop. */
const START = DUE - minutes(35);

const stopUpdate = (overrides: Partial<RealtimeStopTimeUpdate>): RealtimeStopTimeUpdate => ({
  stopSequence: 5,
  stopId: null,
  arrival: null,
  departure: null,
  scheduleRelationship: 'SCHEDULED',
  ...overrides,
});

/** What the feed last said about the trip: a delay at one of its stops. */
const seen = (
  seenAt: number,
  delay: number,
  overrides: Partial<RealtimeStopTimeUpdate> = {},
): LastPrediction => {
  const update: RealtimeTripUpdate = {
    tripId: 'T1',
    routeId: null,
    startDate: '20261228',
    scheduleRelationship: 'SCHEDULED',
    delay: null,
    timestamp: null,
    stopTimeUpdates: [stopUpdate({ arrival: { delay, time: null }, ...overrides })],
  };
  return { seenAt, update };
};

const scheduled: KnownArrival = {
  status: 'scheduled',
  expectedTime: DUE,
  delay: null,
  noSignal: null,
};
const neverSeen: KnownArrival = { ...scheduled, noSignal: { lastSeenAt: null, delay: null } };

describe('withoutLiveTime', () => {
  it('only has the timetable for a trip that has not started', () => {
    expect(withoutLiveTime(stop, null, START, DUE - minutes(40))).toEqual(scheduled);
    // The feed can have it for a while before it starts.
    const last = seen(DUE - minutes(50), minutes(2));
    expect(withoutLiveTime(stop, last, START, DUE - minutes(40))).toEqual(scheduled);
  });

  it('warns three minutes after the start about a trip that never had a live time', () => {
    const late = START + SIGNAL_GRACE_SECONDS;

    expect(withoutLiveTime(stop, null, START, late - 1)).toEqual(scheduled);
    expect(withoutLiveTime(stop, null, START, late)).toEqual(neverSeen);
    expect(withoutLiveTime(stop, null, null, DUE - 1)).toEqual(scheduled);
    expect(withoutLiveTime(stop, null, null, DUE)).toEqual(neverSeen);
  });

  it('does not take the timetable, which the feed repeats until the start, for a signal', () => {
    // The feed drops the bus two minutes after its trip should have started.
    const seenAt = START + minutes(2);
    const later = START + minutes(6);

    expect(withoutLiveTime(stop, seen(seenAt, 0), START, later)).toEqual(neverSeen);
    expect(withoutLiveTime(stop, seen(seenAt, -30), START, later)).toEqual(neverSeen);
    // It did not pass this stop either, however close to the first one.
    const near = { ...stop, scheduledTime: START + minutes(1) };
    expect(withoutLiveTime(near, seen(seenAt, 0), START, later)?.noSignal).toEqual(
      neverSeen.noSignal,
    );

    // Until then it is a bus of the timetable, not a live one.
    expect(withoutLiveTime(stop, seen(seenAt, 0), START, seenAt + 30)).toEqual(scheduled);

    // With a delay, or later on, it did have one.
    expect(withoutLiveTime(stop, seen(seenAt, 60), START, later)?.noSignal).toEqual({
      lastSeenAt: seenAt,
      delay: 60,
    });
    expect(withoutLiveTime(stop, seen(later, 0), START, later + minutes(4))?.noSignal).toEqual({
      lastSeenAt: later,
      delay: 0,
    });
  });

  it('trusts the last live time for three minutes, then warns', () => {
    const seenAt = DUE - minutes(20);
    const last = seen(seenAt, minutes(5));

    expect(withoutLiveTime(stop, last, START, seenAt + SIGNAL_GRACE_SECONDS)).toEqual({
      status: 'realtime',
      expectedTime: DUE + minutes(5),
      delay: minutes(5),
      noSignal: null,
    });
    expect(withoutLiveTime(stop, last, START, seenAt + SIGNAL_GRACE_SECONDS + 1)).toEqual({
      ...scheduled,
      noSignal: { lastSeenAt: seenAt, delay: minutes(5) },
    });
  });

  it('carries the last delay from an earlier stop', () => {
    const last = seen(DUE - minutes(20), minutes(-4), { stopSequence: 3 });

    expect(withoutLiveTime(stop, last, START, DUE - minutes(10))?.noSignal).toEqual({
      lastSeenAt: DUE - minutes(20),
      delay: minutes(-4),
    });
  });

  it('knows that a bus with live times only for later stops has passed', () => {
    const last = seen(DUE - minutes(1), minutes(-6), { stopSequence: 6 });

    expect(withoutLiveTime(stop, last, START, DUE - minutes(1))).toBeNull();
    // Not yet at its first stop: the feed may leave out where it is waiting.
    const soon = DUE - minutes(3);
    expect(withoutLiveTime(stop, last, soon, DUE - minutes(1))).toEqual(scheduled);
  });

  it('takes a bus that was about to arrive when its live times ended for one that did', () => {
    // Early, and near the end of its trip: due at 07:52, last seen at 07:50.
    const last = seen(DUE - minutes(10), minutes(-8));

    const soon = withoutLiveTime(stop, last, START, DUE - minutes(9));
    expect(soon).toMatchObject({ status: 'realtime', expectedTime: DUE - minutes(8) });
    expect(withoutLiveTime(stop, last, START, DUE - minutes(6))).toBeNull();
  });

  it('still knows that the bus will not stop here', () => {
    const last = seen(DUE - minutes(30), 0, {
      arrival: null,
      scheduleRelationship: 'SKIPPED',
    });

    expect(withoutLiveTime(stop, last, START, DUE - minutes(5))).toEqual({
      ...scheduled,
      status: 'skipped',
    });
  });

  it('has no last delay when the live times had nothing for this stop', () => {
    const last = seen(DUE - minutes(30), 0, { arrival: null, scheduleRelationship: 'NO_DATA' });

    expect(withoutLiveTime(stop, last, START, DUE - minutes(5))?.noSignal).toEqual({
      lastSeenAt: null,
      delay: null,
    });
  });
});

describe('isListed', () => {
  const lost = (delay: number | null): KnownArrival => ({
    ...scheduled,
    noSignal: { lastSeenAt: null, delay },
  });

  it.each([
    ['a bus that is due now', scheduled, DUE],
    ['a bus without a signal, after the timetable', lost(null), DUE + NO_SIGNAL_LISTED_SECONDS],
    ['one that was early', lost(minutes(-10)), DUE + NO_SIGNAL_LISTED_SECONDS],
    ['one that was late', lost(minutes(8)), DUE + minutes(8) + NO_SIGNAL_LISTED_SECONDS],
  ])('lists %s, but not a second later', (_label, arrival, last) => {
    expect(isListed(arrival, last)).toBe(true);
    expect(isListed(arrival, last + 1)).toBe(false);
  });
});
