import { describe, expect, it } from 'vitest';
import type { Arrival, StopArrivals } from './api';
import {
  canBoard,
  canCountOn,
  emptyMessage,
  findRide,
  lastExpected,
  laterArrival,
  linesOf,
  rideOf,
  stillExpected,
} from './arrivals';

const NOW = Date.parse('2026-12-21T22:40:00Z');

const arrival = (overrides: Partial<Arrival>): Arrival => ({
  tripId: 'T1',
  route: { id: 'R46A', shortName: '46A', longName: null, type: 3 },
  headsign: 'Dún Laoghaire',
  direction: null,
  status: 'realtime',
  scheduledArrival: null,
  expectedArrival: new Date(NOW).toISOString(),
  delaySeconds: null,
  minutes: 0,
  noSignal: null,
  ...overrides,
});
const dueAt = (seconds: number) => new Date(NOW + seconds * 1000).toISOString();

/** A bus of the timetable that lost its live signal, or never had one. */
const lost = (seconds: number, delaySeconds: number | null = null): Arrival =>
  arrival({
    status: 'scheduled',
    expectedArrival: dueAt(seconds),
    noSignal: { lastSeenAt: delaySeconds === null ? null : dueAt(-300), delaySeconds },
  });
/** As this device kept it from version 1.1 of the app. */
const fromOldVersion = (overrides: Partial<Arrival>): Arrival => {
  const kept = arrival(overrides);
  Reflect.deleteProperty(kept, 'noSignal');
  return kept;
};

describe('stillExpected', () => {
  it.each([
    ['a bus in a minute', arrival({ expectedArrival: dueAt(60) }), true],
    ['a bus due 29 s ago', arrival({ expectedArrival: dueAt(-29) }), true],
    ['a bus due 30 s ago', arrival({ expectedArrival: dueAt(-30) }), false],
    // A forecast in whole minutes can be 20 s old, and the page asks again after 30 s.
    ['a tram due 59 s ago', arrival({ direction: 'inbound', expectedArrival: dueAt(-59) }), true],
    ['a tram due 60 s ago', arrival({ direction: 'inbound', expectedArrival: dueAt(-60) }), false],
    ['a bus without a signal due 9:59 ago', lost(-599), true],
    ['a bus without a signal due 10:00 ago', lost(-600), false],
    ['one that was early, due 9:59 ago', lost(-599, -300), true],
    ['one that was 5 min late, due 14:59 ago', lost(-899, 300), true],
    ['one that was 5 min late, due 15:00 ago', lost(-900, 300), false],
    ['a kept bus due 30 s ago', fromOldVersion({ expectedArrival: dueAt(-30) }), false],
  ])('%s → %s', (_label, value, expected) => {
    expect(stillExpected([value], NOW)).toEqual(expected ? [value] : []);
  });
});

describe('canBoard', () => {
  it.each([
    ['realtime', true],
    ['scheduled', true],
    ['canceled', false],
    ['skipped', false],
  ] as const)('%s → %s', (status, expected) => {
    expect(canBoard(arrival({ status }))).toBe(expected);
  });
});

describe('canCountOn', () => {
  it.each([
    ['a live bus', arrival({}), true],
    ['a bus of the timetable', arrival({ status: 'scheduled' }), true],
    ['a kept bus', fromOldVersion({ status: 'scheduled' }), true],
    ['a bus without a signal', lost(300), false],
    ['a cancelled bus', arrival({ status: 'canceled' }), false],
  ])('%s → %s', (_label, value, expected) => {
    expect(canCountOn(value)).toBe(expected);
  });
});

describe('lastExpected', () => {
  it('adds the last known delay of a bus that lost its signal', () => {
    expect(lastExpected(lost(300, 120))).toBe(NOW + 420_000);
    expect(lastExpected(lost(300, -120))).toBe(NOW + 180_000);
    expect(lastExpected(lost(300))).toBe(NOW + 300_000);
    // The time of a live bus already has its delay.
    expect(lastExpected(arrival({ expectedArrival: dueAt(300), delaySeconds: 120 }))).toBe(
      NOW + 300_000,
    );
  });
});

const LUAS = { id: 'GREEN', shortName: 'Green', longName: null, type: 0 };
/** A tram of a live forecast. */
const tram = (seconds: number, overrides: Partial<Arrival> = {}): Arrival =>
  arrival({
    tripId: null,
    route: LUAS,
    headsign: 'Brides Glen',
    direction: 'outbound',
    expectedArrival: dueAt(seconds),
    ...overrides,
  });

describe('rideOf', () => {
  const scheduledArrival = dueAt(300);

  it('names a bus as an alert needs it', () => {
    expect(rideOf(arrival({ scheduledArrival }), 'S1')).toEqual({
      stopId: 'S1',
      tripId: 'T1',
      scheduledArrival,
    });
  });

  it('names a tram of a live forecast by where it goes and when it comes', () => {
    expect(rideOf(tram(300), 'S1')).toEqual({
      stopId: 'S1',
      direction: 'outbound',
      headsign: 'Brides Glen',
      expectedArrival: dueAt(300),
    });
  });

  it.each([
    ['a tram of the timetable', { route: LUAS, scheduledArrival }],
    ['a cancelled bus', { scheduledArrival, status: 'canceled' }],
    ['a bus that will not stop', { scheduledArrival, status: 'skipped' }],
  ] as const)('has no name for %s, which has no alerts', (_label, overrides) => {
    expect(rideOf(arrival(overrides), 'S1')).toBeNull();
  });
});

describe('findRide', () => {
  it('finds a bus by its trip and its day, however late it is', () => {
    const [today, tomorrow] = [300, 86_700].map((seconds) =>
      arrival({ scheduledArrival: dueAt(seconds), expectedArrival: dueAt(seconds + 900) }),
    );

    expect(findRide([tomorrow, today], rideOf(today, 'S1')!)).toBe(today);
  });

  it('finds a tram by its time, among the ones to the same place', () => {
    const wanted = rideOf(tram(600), 'S1')!;
    const [before, same, after] = [tram(400), tram(690), tram(780)];
    const others = [tram(600, { headsign: 'Sandyford' }), tram(600, { direction: 'inbound' })];

    expect(findRide([before, ...others, same, after], wanted)).toBe(same);
  });

  it.each([
    [180, true],
    [-180, true],
    [181, false],
    [-181, false],
  ])('takes a tram that is %i seconds off for the same one: %s', (change, expected) => {
    const moved = tram(600 + change);

    expect(findRide([moved], rideOf(tram(600), 'S1')!)).toBe(expected ? moved : undefined);
  });
});

describe('linesOf', () => {
  it('names each line once, in the order that people count', () => {
    const lines = ['E2', '16', '7', 'E1', '16', '46A', '145'].map((shortName) =>
      arrival({ route: { id: `R${shortName}`, shortName, longName: null, type: 3 } }),
    );

    expect(linesOf(lines)).toEqual(['7', '16', '46A', '145', 'E1', 'E2']);
  });

  it('uses the id of a route without a name', () => {
    const route = { id: 'R9', shortName: null, longName: 'Airport', type: 3 };

    expect(linesOf([arrival({ route })])).toEqual(['R9']);
  });
});

describe('laterArrival', () => {
  const nextScheduled = {
    route: { id: 'E1', shortName: 'E1', longName: null, type: 3 },
    headsign: 'Northwood',
    scheduledArrival: '2026-12-26T09:05:00Z',
  };
  const due = Date.parse(nextScheduled.scheduledArrival);

  it('is the next one of the timetable until it is gone', () => {
    expect(laterArrival({ nextScheduled }, due - 60_000)).toBe(nextScheduled);
    expect(laterArrival({ nextScheduled }, due + 60_000)).toBeNull();
  });

  it('is null in arrivals that a device kept before the API had it', () => {
    expect(laterArrival({}, due)).toBeNull();
  });
});

describe('emptyMessage', () => {
  const luas = (source: 'forecast' | 'timetable'): StopArrivals['luas'] => ({
    code: 'RAN',
    line: 'green',
    source,
    message: null,
  });

  it.each([
    ['a bus stop', null, false, 'No buses or trams in the next two hours.'],
    ['a Luas timetable', luas('timetable'), false, 'No buses or trams in the next two hours.'],
    ['a Luas forecast', luas('forecast'), false, 'No trams forecast.'],
    ['old data', null, true, 'No arrivals left from the last update.'],
    ['an old Luas forecast', luas('forecast'), true, 'No arrivals left from the last update.'],
  ])('%s', (_label, value, stale, expected) => {
    expect(emptyMessage(value, stale)).toBe(expected);
  });
});
