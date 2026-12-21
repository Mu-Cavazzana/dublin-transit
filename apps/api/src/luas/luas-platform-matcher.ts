import type { LuasLine } from '@dublin-transit/contract';
import type { LuasStopData } from './luas-xml';

/** A GTFS stop served by a Luas route. */
export interface TramPlatform {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** The line of the routes that serve it, or null when the route name does not say. */
  line: LuasLine | null;
}

export interface PlatformMatch {
  links: { stopId: string; luasCode: string }[];
  /** Platforms with no Luas stop close enough. */
  unmatchedPlatforms: TramPlatform[];
  /** Luas stops that got no platform. */
  stopsWithoutPlatforms: string[];
}

/** A platform this close to a Luas stop of the same line belongs to it. */
export const MAX_DISTANCE_METRES = 250;
/** A platform with the same name as a Luas stop still has to be this close to it. */
export const MAX_NAME_MATCH_METRES = 1000;

const EARTH_RADIUS_METRES = 6_371_000;

/** Distance between two points, accurate enough at the scale of a city. */
export function distanceMetres(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const toRadians = Math.PI / 180;
  const x = (b.lon - a.lon) * toRadians * Math.cos(((a.lat + b.lat) / 2) * toRadians);
  const y = (b.lat - a.lat) * toRadians;
  return Math.hypot(x, y) * EARTH_RADIUS_METRES;
}

/** "St. Stephen's Green" and "St Stephens Green" compare equal. */
export function normaliseName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Links each tram platform in the GTFS to a Luas stop of the same line: the one with the same
 * name, or else the closest one. Close stops of different lines, such as Abbey Street (Red)
 * and Marlborough (Green), are about 80 metres apart, so the line has to match too.
 */
export function matchPlatforms(
  luasStops: LuasStopData[],
  platforms: TramPlatform[],
): PlatformMatch {
  const links: PlatformMatch['links'] = [];
  const unmatchedPlatforms: TramPlatform[] = [];

  for (const platform of platforms) {
    const candidates = luasStops
      .filter((stop) => platform.line === null || stop.line === platform.line)
      .map((stop) => ({ stop, distance: distanceMetres(platform, stop) }))
      .sort((a, b) => a.distance - b.distance);

    const name = normaliseName(platform.name);
    const match =
      candidates.find(
        ({ stop, distance }) =>
          distance <= MAX_NAME_MATCH_METRES && normaliseName(stop.name) === name,
      ) ?? candidates.find(({ distance }) => distance <= MAX_DISTANCE_METRES);

    if (match) {
      links.push({ stopId: platform.id, luasCode: match.stop.code });
    } else {
      unmatchedPlatforms.push(platform);
    }
  }

  const linked = new Set(links.map((link) => link.luasCode));
  const stopsWithoutPlatforms = luasStops
    .map((stop) => stop.code)
    .filter((code) => !linked.has(code));

  return { links, unmatchedPlatforms, stopsWithoutPlatforms };
}
