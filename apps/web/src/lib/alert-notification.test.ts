import { describe, expect, it } from 'vitest';
import type { AlertMessage } from './api';
import { alertNotification } from './alert-notification';

const NOW = Date.parse('2026-12-21T22:40:00Z');

const message = (overrides: Partial<AlertMessage> = {}): AlertMessage => ({
  type: 'leave',
  alertId: 'a',
  stop: { id: '8220DB000319', name: 'Westmoreland Street' },
  route: '46A',
  headsign: 'Dún Laoghaire',
  expectedArrival: '2026-12-21T22:47:20Z',
  ...overrides,
});

describe('alertNotification', () => {
  it('says that it is time to leave, and how long the bus takes', () => {
    expect(alertNotification(message(), NOW)).toEqual({
      title: 'Time to leave: 46A in 7 min',
      body: '22:47 at Westmoreland Street, to Dún Laoghaire',
    });
  });

  it.each([
    ['2026-12-21T22:40:59Z', 'Time to leave: 46A is due'],
    // A phone that was offline can get it late.
    ['2026-12-21T22:39:00Z', 'Time to leave: 46A is due'],
  ])('does not count minutes for a bus that is about to arrive (%s)', (expectedArrival, title) => {
    expect(alertNotification(message({ expectedArrival }), NOW).title).toBe(title);
  });

  it('says that the bus was cancelled', () => {
    expect(alertNotification(message({ type: 'canceled' }), NOW)).toEqual({
      title: '46A cancelled',
      body: 'The one due at 22:47 at Westmoreland Street, to Dún Laoghaire, will not run.',
    });
  });

  it('says that the bus will not stop there', () => {
    expect(alertNotification(message({ type: 'skipped' }), NOW)).toEqual({
      title: '46A will not stop',
      body: 'The one due at 22:47, to Dún Laoghaire, will not stop at Westmoreland Street.',
    });
  });

  it('does without a destination that nobody knows', () => {
    const texts = (['leave', 'canceled', 'skipped'] as const).map(
      (type) => alertNotification(message({ type, headsign: null }), NOW).body,
    );
    expect(texts).toEqual([
      '22:47 at Westmoreland Street',
      'The one due at 22:47 at Westmoreland Street will not run.',
      'The one due at 22:47 will not stop at Westmoreland Street.',
    ]);
  });
});
