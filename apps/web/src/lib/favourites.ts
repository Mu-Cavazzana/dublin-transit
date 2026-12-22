import { forgetLastArrivals } from './last-arrivals';

/**
 * Saved stops, kept in this browser's localStorage. There are no accounts: favourites stay on
 * the device they were saved on.
 */

export interface FavouriteStop {
  id: string;
  code: string | null;
  name: string;
  lat: number;
  lon: number;
}

export const STORAGE_KEY = 'dublin-transit:favourites';
/** Fired on window when favourites change in this tab (the `storage` event covers other tabs). */
const CHANGE_EVENT = 'dublin-transit:favourites-change';
const EMPTY: FavouriteStop[] = [];

let cachedRaw: string | null = null;
let cachedList: FavouriteStop[] = EMPTY;
/** The favourites while the browser refuses to store them, or null when they are stored. */
let unstored: FavouriteStop[] | null = null;

function isFavourite(value: unknown): value is FavouriteStop {
  if (typeof value !== 'object' || value === null) return false;
  const stop = value as Record<string, unknown>;
  return (
    typeof stop.id === 'string' &&
    typeof stop.name === 'string' &&
    (stop.code === null || typeof stop.code === 'string') &&
    typeof stop.lat === 'number' &&
    typeof stop.lon === 'number'
  );
}

function parse(raw: string | null): FavouriteStop[] {
  if (!raw) return EMPTY;
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter(isFavourite) : EMPTY;
  } catch {
    // Damaged data: start again rather than break the page.
    return EMPTY;
  }
}

/** The saved stops, in the order they were saved. The same array until they change. */
export function readFavourites(): FavouriteStop[] {
  if (unstored) return unstored;
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage can be blocked, for example in some private windows.
    return EMPTY;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedList = parse(raw);
  }
  return cachedList;
}

function write(list: FavouriteStop[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    unstored = null;
  } catch {
    // Full or blocked storage: the change only lasts until the page reloads.
    unstored = list;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function isSaved(id: string): boolean {
  return readFavourites().some((stop) => stop.id === id);
}

export function saveFavourite(stop: FavouriteStop): void {
  if (isSaved(stop.id)) return;
  const { id, code, name, lat, lon } = stop;
  write([...readFavourites(), { id, code, name, lat, lon }]);
}

export function removeFavourite(id: string): void {
  write(readFavourites().filter((stop) => stop.id !== id));
  forgetLastArrivals(id);
}

/** Calls `onChange` when favourites change in this tab or another one. */
export function subscribeFavourites(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** No favourites while rendering on the server: they only exist in the browser. */
export function serverFavourites(): FavouriteStop[] {
  return EMPTY;
}
