import { describe, expect, it } from 'vitest';
import type { Arrival } from './api';
import {
  describeStatus,
  explainNoSignal,
  formatAge,
  formatClock,
  formatCountdown,
  formatDay,
  formatDue,
  formatLeave,
  formatWhen,
  isNormalService,
  stopKind,
} from './format';

const arrival = (overrides: Partial<Arrival>): Arrival => ({
  tripId: 'T1',
  route: { id: 'R1', shortName: '46A', longName: null, type: 3 },
  headsign: 'Dún Laoghaire',
  direction: null,
  status: 'realtime',
  scheduledArrival: '2026-12-21T10:00:00.000Z',
  expectedArrival: '2026-12-21T10:02:00.000Z',
  delaySeconds: 120,
  minutes: 2,
  noSignal: null,
  ...overrides,
});

describe('formatCountdown', () => {
  it.each([
    [237, '3:57'],
    [65.9, '1:05'],
    [0, '0:00'],
    [-5, '0:00'],
  ])('%p s → %s', (seconds, expected) => {
    expect(formatCountdown(seconds)).toBe(expected);
  });
});

describe('formatWhen', () => {
  const expected = '2026-12-21T23:45:00Z';

  it('shows "Due" under a minute', () => {
    expect(formatWhen(59, expected)).toEqual({ value: 'Due', unit: '' });
  });

  it('rounds down to whole minutes within the hour', () => {
    expect(formatWhen(359, expected)).toEqual({ value: '5', unit: 'min' });
    expect(formatWhen(3599, expected)).toEqual({ value: '59', unit: 'min' });
  });

  it('shows the clock time an hour or more ahead', () => {
    expect(formatWhen(3600, expected)).toEqual({ value: '23:45', unit: '' });
  });
});

describe('formatDay', () => {
  const now = Date.parse('2026-12-24T23:30:00Z');

  it.each([
    ['2026-12-24T23:59:00Z', 'Today'],
    ['2026-12-25T05:30:00Z', 'Tomorrow'],
    ['2026-12-26T09:05:00Z', 'Sat 26 Dec'],
    ['2027-01-04T07:25:00Z', 'Mon 4 Jan'],
  ])('%s → %s', (iso, expected) => {
    expect(formatDay(iso, now)).toBe(expected);
  });

  it('uses the days of Dublin, which start an hour earlier in summer', () => {
    const evening = Date.parse('2026-07-01T22:30:00Z');

    expect(formatDay('2026-07-01T22:50:00Z', evening)).toBe('Today');
    expect(formatDay('2026-07-01T23:10:00Z', evening)).toBe('Tomorrow');
  });

  it('knows tomorrow in the nights when the clocks change', () => {
    // 25 October 2026 has 25 hours in Dublin, and 28 March 2027 has 23.
    expect(formatDay('2026-10-26T06:00:00Z', Date.parse('2026-10-24T23:10:00Z'))).toBe('Tomorrow');
    expect(formatDay('2027-03-28T23:10:00Z', Date.parse('2027-03-27T23:50:00Z'))).toBe(
      'Mon 29 Mar',
    );
  });
});

describe('formatClock', () => {
  it('uses Dublin time, which is GMT in winter and GMT+1 in summer', () => {
    expect(formatClock('2026-12-21T22:59:00Z')).toBe('22:59');
    expect(formatClock('2026-07-01T22:59:00Z')).toBe('23:59');
  });
});

describe('describeStatus', () => {
  it.each([
    [{ delaySeconds: 120 }, 'Live · 2 min late', 'live'],
    [{ delaySeconds: -60 }, 'Live · 1 min early', 'live'],
    [{ delaySeconds: 20 }, 'Live · on time', 'live'],
    [{ delaySeconds: null, scheduledArrival: null }, 'Live', 'live'],
    [{ status: 'scheduled', delaySeconds: null }, 'Scheduled', 'scheduled'],
    [
      {
        status: 'scheduled',
        delaySeconds: null,
        noSignal: { lastSeenAt: null, delaySeconds: null },
      },
      'No live signal',
      'problem',
    ],
    [
      {
        status: 'scheduled',
        delaySeconds: null,
        noSignal: { lastSeenAt: '2026-12-21T09:50:00.000Z', delaySeconds: 120 },
      },
      'No live signal · was 2 min late',
      'problem',
    ],
    [{ status: 'canceled' }, 'Cancelled', 'problem'],
    [{ status: 'skipped' }, 'Not stopping here', 'problem'],
  ] as const)('%o → %s', (overrides, label, tone) => {
    expect(describeStatus(arrival(overrides))).toEqual({ label, tone });
  });

  it.each([
    ['a late bus', { delaySeconds: 120 }, 'Last known · 2 min late', 'scheduled'],
    ['a tram', { delaySeconds: null }, 'Last known', 'scheduled'],
    ['the timetable', { status: 'scheduled' }, 'Scheduled', 'scheduled'],
    ['a cancelled bus', { status: 'canceled' }, 'Cancelled', 'problem'],
  ] as const)('does not call old data live: %s', (_label, overrides, label, tone) => {
    expect(describeStatus(arrival(overrides), true)).toEqual({ label, tone });
  });
});

describe('explainNoSignal', () => {
  // 08:00 in the timetable.
  const due = '2026-12-28T08:00:00.000Z';
  const explain = (time: string, noSignal: Arrival['noSignal']) => {
    const now = Date.parse(`2026-12-28T${time}Z`);
    const { known, doubt } = explainNoSignal(
      arrival({ status: 'scheduled', expectedArrival: due, delaySeconds: null, noSignal }),
      now,
    );
    return doubt ? `${known} ${doubt}` : known;
  };
  const seen = (time: string, delaySeconds: number) => ({
    lastSeenAt: `2026-12-28T${time}.000Z`,
    delaySeconds,
  });

  it.each([
    ['07:49:00', seen('07:45:00', -600), 'Last signal 4 min ago: 10 min early, so around 07:50.'],
    [
      '07:51:00',
      seen('07:45:00', -600),
      'Last signal 6 min ago: 10 min early. It may have already passed.',
    ],
    ['08:02:00', seen('07:59:00', 300), 'Last signal 3 min ago: 5 min late, so around 08:05.'],
    ['07:55:00', seen('07:50:00', 10), 'Last signal 5 min ago: on time.'],
    [
      '08:05:00',
      seen('07:53:00', 0),
      'Last signal 12 min ago: on time. It may have passed, or it is not running.',
    ],
    [
      '07:55:00',
      { lastSeenAt: null, delaySeconds: null },
      'It should be on its way, but it is sending no signal. It may not come.',
    ],
  ])('at %s, for %o → %s', (time, noSignal, expected) => {
    expect(explain(time, noSignal)).toBe(expected);
  });
});

describe('formatDue', () => {
  it('gives the time of the timetable, then how long ago that was', () => {
    const due = '2026-12-28T08:00:00.000Z';

    expect(formatDue(120, due)).toEqual({ value: '08:00', unit: 'timetable' });
    expect(formatDue(-300, due)).toEqual({ value: '08:00', unit: '5 min ago' });
  });
});

describe('formatAge', () => {
  it.each([
    [12, '12 s ago'],
    [185, '3 min ago'],
    [3_600, '1 h ago'],
    [47 * 3_600, '47 h ago'],
    [50 * 3_600, '2 days ago'],
  ])('%p s → %s', (seconds, expected) => {
    expect(formatAge(seconds)).toBe(expected);
  });
});

describe('stopKind', () => {
  it.each([
    [{ code: '319', isStation: false, luas: null }, 'Stop 319'],
    [{ code: null, isStation: false, luas: null }, 'Stop'],
    [{ code: null, isStation: true, luas: null }, 'Station'],
    [{ code: '998027', isStation: true, luas: { line: 'green' } }, 'Luas · Green line'],
    [{ code: null, isStation: true, luas: { line: 'red' } }, 'Luas · Red line'],
  ] as const)('%o → %s', (stop, label) => {
    expect(stopKind(stop)).toBe(label);
  });
});

describe('isNormalService', () => {
  it('tells the everyday message from a disruption', () => {
    expect(isNormalService('Green Line services operating normally')).toBe(true);
    expect(isNormalService('No Red Line service between Heuston and The Point')).toBe(false);
  });
});

describe('formatLeave', () => {
  const leaveAt = Date.parse('2026-12-21T22:47:40Z');

  it.each([
    [leaveAt - 1, 'Leave at 22:47'],
    [leaveAt, 'Time to leave'],
  ])('at %i → %s', (now, expected) => {
    expect(formatLeave(leaveAt, now)).toBe(expected);
  });
});
