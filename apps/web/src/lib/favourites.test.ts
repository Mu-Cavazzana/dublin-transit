import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isSaved,
  readFavourites,
  removeFavourite,
  saveFavourite,
  STORAGE_KEY,
  subscribeFavourites,
} from './favourites';
import { keepLastArrivals, readLastArrivals, type LastArrivals } from './last-arrivals';

const westmoreland = {
  id: '8220DB000319',
  code: '319',
  name: 'Westmoreland Street',
  lat: 53.34622,
  lon: -6.25929,
};
const heuston = {
  id: '8220B10995',
  code: '10995',
  name: 'Heuston Station',
  lat: 53.3459,
  lon: -6.2937,
};

describe('favourites', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('starts empty', () => {
    expect(readFavourites()).toEqual([]);
  });

  it('saves stops in order, once each', () => {
    saveFavourite(westmoreland);
    saveFavourite(heuston);
    saveFavourite(westmoreland);

    expect(readFavourites().map((stop) => stop.id)).toEqual([westmoreland.id, heuston.id]);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toHaveLength(2);
    expect(isSaved(heuston.id)).toBe(true);
  });

  it('keeps only the fields it needs', () => {
    saveFavourite({ ...westmoreland, isStation: false } as typeof westmoreland);

    expect(readFavourites()[0]).toEqual(westmoreland);
  });

  it('removes a stop', () => {
    saveFavourite(westmoreland);
    saveFavourite(heuston);

    removeFavourite(westmoreland.id);

    expect(readFavourites()).toEqual([heuston]);
    expect(isSaved(westmoreland.id)).toBe(false);
  });

  it('forgets the last arrivals of a stop that is removed', () => {
    const last = { data: { arrivals: [] }, receivedAt: 0, clockOffsetMs: 0 };
    for (const { id } of [westmoreland, heuston]) {
      keepLastArrivals(id, last as unknown as LastArrivals);
    }

    removeFavourite(westmoreland.id);

    expect(readLastArrivals(westmoreland.id)).toBeNull();
    expect(readLastArrivals(heuston.id)).toEqual(last);
  });

  it('returns the same array until the favourites change', () => {
    saveFavourite(westmoreland);
    const first = readFavourites();

    expect(readFavourites()).toBe(first);
    saveFavourite(heuston);
    expect(readFavourites()).not.toBe(first);
  });

  it('ignores damaged data', () => {
    localStorage.setItem(STORAGE_KEY, '{not json');
    expect(readFavourites()).toEqual([]);

    localStorage.setItem(STORAGE_KEY, JSON.stringify([westmoreland, { id: 3 }, 'x']));
    expect(readFavourites()).toEqual([westmoreland]);
  });

  it('keeps changes on the page while the storage is full, then saves them', () => {
    saveFavourite(westmoreland);
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });

    saveFavourite(heuston);
    expect(readFavourites()).toEqual([westmoreland, heuston]);
    expect(readFavourites()).toBe(readFavourites());

    setItem.mockRestore();
    removeFavourite(westmoreland.id);
    expect(readFavourites()).toEqual([heuston]);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual([heuston]);
  });

  it('keeps changes on the page when the storage is blocked', () => {
    const blocked = () => {
      throw new DOMException('Access is denied.', 'SecurityError');
    };
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);

    saveFavourite(westmoreland);
    expect(isSaved(westmoreland.id)).toBe(true);

    getItem.mockRestore();
    setItem.mockRestore();
    removeFavourite(westmoreland.id);
    expect(readFavourites()).toEqual([]);
  });

  it('tells subscribers about changes', () => {
    const onChange = vi.fn();
    const unsubscribe = subscribeFavourites(onChange);

    saveFavourite(westmoreland);
    removeFavourite(westmoreland.id);
    unsubscribe();
    saveFavourite(heuston);

    expect(onChange).toHaveBeenCalledTimes(2);
  });
});
