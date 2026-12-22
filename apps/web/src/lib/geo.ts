/** A point as [longitude, latitude], the order MapLibre and GeoJSON use. */
export type LngLat = [number, number];

/**
 * Free OpenStreetMap vector tiles, no key needed. Positron is a quiet, light grey style. Browsers
 * may only load the map from this server: see security-headers.ts.
 */
export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';

/** O'Connell Bridge, the middle of Dublin. */
export const DUBLIN_CENTRE: LngLat = [-6.2592, 53.3472];
export const DEFAULT_ZOOM = 15;
/** Below this zoom the map shows too much ground to list stops. */
export const MIN_STOPS_ZOOM = 14;

/** Average walking speed, in metres per minute (about 4.8 km/h). */
const WALK_METRES_PER_MINUTE = 80;
const EARTH_RADIUS_METRES = 6_371_000;

/** Distance between two points along the ground, in metres (haversine formula). */
export function distanceMetres([lon1, lat1]: LngLat, [lon2, lat2]: LngLat): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METRES * Math.asin(Math.sqrt(a));
}

/** "3 min walk", or a distance when it is too far to walk. */
export function formatWalk(metres: number): string {
  if (metres > 3000) {
    return `${(metres / 1000).toFixed(1)} km away`;
  }
  return `${Math.max(1, Math.round(metres / WALK_METRES_PER_MINUTE))} min walk`;
}

/** The `bbox` query parameter of GET /stops: minLon,minLat,maxLon,maxLat. */
export function toBboxParam(southWest: LngLat, northEast: LngLat): string {
  return [southWest[0], southWest[1], northEast[0], northEast[1]]
    .map((value) => value.toFixed(5))
    .join(',');
}
