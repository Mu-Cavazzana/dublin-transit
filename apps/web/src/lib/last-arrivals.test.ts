import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  forgetLastArrivals,
  keepLastArrivals,
  readLastArrivals,
  type LastArrivals,
} from './last-arrivals';

const last: LastArrivals = {
  data: {
    stop: {
      id: '8220DB000319',
      code: '319',
      name: 'Westmoreland Street',
      lat: 53.34622,
      lon: -6.25929,
      isStation: false,
    },
    luas: null,
    generatedAt: '2026-12-21T22:40:00Z',
    realtimeUpdatedAt: null,
    arrivals: [],
    nextScheduled: null,
  },
  receivedAt: Date.parse('2026-12-21T22:40:00Z'),
  clockOffsetMs: -250,
};

describe('last arrivals', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('keeps the last arrivals of each stop until they are forgotten', () => {
    keepLastArrivals('A', last);
    keepLastArrivals('B', { ...last, clockOffsetMs: 0 });
    keepLastArrivals('A', { ...last, clockOffsetMs: 100 });

    expect(readLastArrivals('A')).toEqual({ ...last, clockOffsetMs: 100 });

    forgetLastArrivals('A');
    expect(readLastArrivals('A')).toBeNull();
    expect(readLastArrivals('B')).toEqual({ ...last, clockOffsetMs: 0 });
  });

  it.each(['{', 'null', '[]', '{"data":{}}', '{"data":{"arrivals":[]},"receivedAt":"now"}'])(
    'ignores damaged data: %s',
    (raw) => {
      keepLastArrivals('A', last);
      localStorage.setItem(localStorage.key(0)!, raw);

      expect(readLastArrivals('A')).toBeNull();
    },
  );

  it('does without them when the browser blocks its storage', () => {
    const blocked = () => {
      throw new DOMException('Blocked', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);

    expect(() => keepLastArrivals('A', last)).not.toThrow();
    expect(() => forgetLastArrivals('A')).not.toThrow();
    expect(readLastArrivals('A')).toBeNull();
  });
});
