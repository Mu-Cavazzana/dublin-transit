import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LngLat } from './geo';
import { keepMapPlace, readMapPlace } from './map-place';

const KEY = 'dublin-transit:map-place';
const ranelagh: LngLat = [-6.2562, 53.3264];
const saoPaulo: LngLat = [-46.6333, -23.5505];

describe('the last place on the map', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('comes back as it was', () => {
    keepMapPlace({ centre: ranelagh, zoom: 16.5 });

    expect(readMapPlace()).toEqual({ centre: ranelagh, zoom: 16.5 });
  });

  it('is not known on the first visit', () => {
    expect(readMapPlace()).toBeNull();
  });

  it('comes back close enough to show stops', () => {
    keepMapPlace({ centre: ranelagh, zoom: 10 });

    expect(readMapPlace()).toEqual({ centre: ranelagh, zoom: 14 });
  });

  it('stays in Ireland when the map goes abroad', () => {
    keepMapPlace({ centre: ranelagh, zoom: 16 });
    keepMapPlace({ centre: saoPaulo, zoom: 16 });

    expect(readMapPlace()?.centre).toEqual(ranelagh);
  });

  it.each([
    'not json',
    '{}',
    '{"centre":[-6.2],"zoom":15}',
    '{"centre":["a","b"],"zoom":15}',
    '{"centre":[-6.2,53.3]}',
    JSON.stringify({ centre: saoPaulo, zoom: 15 }),
  ])('ignores damaged data: %s', (raw) => {
    localStorage.setItem(KEY, raw);

    expect(readMapPlace()).toBeNull();
  });

  it('does without storage when the browser blocks it', () => {
    const blocked = () => {
      throw new DOMException('Blocked', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);

    expect(() => keepMapPlace({ centre: ranelagh, zoom: 15 })).not.toThrow();
    expect(readMapPlace()).toBeNull();
  });
});
