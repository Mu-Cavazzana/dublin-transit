import { BadRequestException } from '@nestjs/common';

/** An area of the map, in WGS84 degrees. */
export interface BoundingBox {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}

export const SEARCH_DEFAULT_LIMIT = 10;
export const SEARCH_MAX_LIMIT = 50;
export const BBOX_DEFAULT_LIMIT = 200;
export const BBOX_MAX_LIMIT = 500;
const MAX_QUERY_LENGTH = 100;

/**
 * Checks a stop search term. A number (a stop code) can be any length; a name needs at least
 * two characters, so one letter does not list half of the country.
 */
export function parseSearchQuery(raw: string): string {
  const query = raw.trim();
  if (query.length > MAX_QUERY_LENGTH) {
    throw new BadRequestException(`q must be at most ${MAX_QUERY_LENGTH} characters`);
  }
  if (query.length < 2 && !/^\d+$/.test(query)) {
    throw new BadRequestException('q must be a stop number or at least 2 characters');
  }
  return query;
}

/** Parses `minLon,minLat,maxLon,maxLat`, the order used by GeoJSON and most map libraries. */
export function parseBoundingBox(raw: string): BoundingBox {
  const parts = raw.split(',');
  const numbers = parts.map((part) => (part.trim() === '' ? NaN : Number(part)));
  if (parts.length !== 4 || numbers.some((value) => !Number.isFinite(value))) {
    throw new BadRequestException('bbox must be four numbers: minLon,minLat,maxLon,maxLat');
  }
  const [minLon, minLat, maxLon, maxLat] = numbers;
  if (minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90) {
    throw new BadRequestException('bbox is outside the valid longitude and latitude range');
  }
  if (minLon >= maxLon || minLat >= maxLat) {
    throw new BadRequestException('bbox minimums must be smaller than its maximums');
  }
  return { minLon, minLat, maxLon, maxLat };
}

/** Escapes the LIKE wildcards in user input, so `%` and `_` match themselves. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function checkLimit(limit: number, max: number): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > max) {
    throw new BadRequestException(`limit must be between 1 and ${max}`);
  }
  return limit;
}
