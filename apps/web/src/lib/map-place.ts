import { type LngLat, MIN_STOPS_ZOOM } from './geo';

/** The part of the map that was on screen last, kept in this browser's localStorage. */
export interface MapPlace {
  centre: LngLat;
  zoom: number;
}

const STORAGE_KEY = 'dublin-transit:map-place';

/** The corners of a box around the island of Ireland. There are no stops outside it. */
const SOUTH_WEST: LngLat = [-10.8, 51.3];
const NORTH_EAST: LngLat = [-5.3, 55.5];

function isInIreland([lon, lat]: LngLat): boolean {
  return (
    lon >= SOUTH_WEST[0] && lon <= NORTH_EAST[0] && lat >= SOUTH_WEST[1] && lat <= NORTH_EAST[1]
  );
}

function isMapPlace(value: unknown): value is MapPlace {
  if (typeof value !== 'object' || value === null) return false;
  const { centre, zoom } = value as Partial<MapPlace>;
  return (
    Array.isArray(centre) &&
    centre.length === 2 &&
    centre.every((degrees) => typeof degrees === 'number') &&
    isInIreland(centre) &&
    typeof zoom === 'number'
  );
}

/** Where to open the map, close enough to show stops. Null on the first visit and on the server. */
export function readMapPlace(): MapPlace | null {
  if (typeof window === 'undefined') return null;
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (!isMapPlace(value)) return null;
    return { centre: value.centre, zoom: Math.max(value.zoom, MIN_STOPS_ZOOM) };
  } catch {
    // Damaged data, or storage that the browser blocks.
    return null;
  }
}

/** Nearby can move the map abroad: the app would then open where it has nothing to show. */
export function keepMapPlace({ centre, zoom }: MapPlace): void {
  if (!isInIreland(centre)) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ centre, zoom }));
  } catch {
    // Full or blocked storage: the map opens in the middle of Dublin the next time.
  }
}
