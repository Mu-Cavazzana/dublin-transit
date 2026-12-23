import { describe, expect, it } from 'vitest';
import type { Arrival, StopArrivals } from './api';
import { busOf, canBoard, emptyMessage, stillExpected } from './arrivals';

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
  ...overrides,
});
const dueAt = (seconds: number) => new Date(NOW + seconds * 1000).toISOString();

describe('stillExpected', () => {
  it.each([
    ['a bus in a minute', arrival({ expectedArrival: dueAt(60) }), true],
    ['a bus due 29 s ago', arrival({ expectedArrival: dueAt(-29) }), true],
    ['a bus due 30 s ago', arrival({ expectedArrival: dueAt(-30) }), false],
    // A forecast in whole minutes can be 20 s old, and the page asks again after 30 s.
    ['a tram due 59 s ago', arrival({ direction: 'inbound', expectedArrival: dueAt(-59) }), true],
    ['a tram due 60 s ago', arrival({ direction: 'inbound', expectedArrival: dueAt(-60) }), false],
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

describe('busOf', () => {
  const scheduledArrival = dueAt(300);

  it('names a bus as an alert needs it', () => {
    expect(busOf(arrival({ scheduledArrival }), 'S1')).toEqual({
      stopId: 'S1',
      tripId: 'T1',
      scheduledArrival,
    });
  });

  const tram = { id: 'GREEN', shortName: 'Green', longName: null, type: 0 };
  it.each([
    ['a tram of a live forecast', { route: tram, tripId: null }],
    ['a tram of the timetable', { route: tram, scheduledArrival }],
    ['a cancelled bus', { scheduledArrival, status: 'canceled' }],
    ['a bus that will not stop', { scheduledArrival, status: 'skipped' }],
  ] as const)('has no name for %s, which has no alerts', (_label, overrides) => {
    expect(busOf(arrival(overrides), 'S1')).toBeNull();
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
