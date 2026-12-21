/**
 * Pure helpers that convert raw GTFS CSV values into typed values.
 * Reference: https://gtfs.org/documentation/schedule/reference/#field-types
 */

/** A row of a GTFS file, as returned by the CSV parser (all values are strings). */
export type GtfsRow = Record<string, string | undefined>;

export class GtfsParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GtfsParseError';
  }
}

/** Returns the trimmed value, or `null` when the field is missing or empty. */
export function optional(row: GtfsRow, field: string): string | null {
  const value = row[field]?.trim();
  return value ? value : null;
}

/** Returns the trimmed value, or throws when the field is missing or empty. */
export function required(row: GtfsRow, field: string): string {
  const value = optional(row, field);
  if (value === null) {
    throw new GtfsParseError(`Missing required field "${field}"`);
  }
  return value;
}

/** The largest number that fits in a PostgreSQL INTEGER. */
const MAX_INTEGER = 2 ** 31 - 1;

export function parseInteger(value: string, field: string): number {
  if (!/^-?\d+$/.test(value) || Math.abs(Number(value)) > MAX_INTEGER) {
    throw new GtfsParseError(`Field "${field}" is not an integer: "${value}"`);
  }
  return Number(value);
}

export function parseOptionalInteger(row: GtfsRow, field: string): number | null {
  const value = optional(row, field);
  return value === null ? null : parseInteger(value, field);
}

export function parseFloatField(value: string, field: string): number {
  const number = Number(value);
  if (value === '' || !Number.isFinite(number)) {
    throw new GtfsParseError(`Field "${field}" is not a number: "${value}"`);
  }
  return number;
}

/**
 * Parses a GTFS time (HH:MM:SS) into seconds after midnight of the service day.
 * Hours can be 24 or more for trips that run past midnight, e.g. "25:10:00".
 * A single-digit hour ("8:05:00") is also valid.
 */
export function parseGtfsTime(value: string): number {
  const match = /^(\d{1,3}):([0-5]\d):([0-5]\d)$/.exec(value.trim());
  if (!match) {
    throw new GtfsParseError(`Invalid GTFS time: "${value}"`);
  }
  const [, hours, minutes, seconds] = match;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}

/** Parses a GTFS date (YYYYMMDD) into a UTC `Date` at midnight. */
export function parseGtfsDate(value: string): Date {
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(value.trim());
  if (!match) {
    throw new GtfsParseError(`Invalid GTFS date: "${value}"`);
  }
  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  // Rejects impossible dates such as 20270231, which Date would roll over.
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw new GtfsParseError(`Invalid GTFS date: "${value}"`);
  }
  return date;
}

/** Parses a GTFS boolean flag ("0" or "1"), as used in calendar.txt. */
export function parseFlag(value: string, field: string): boolean {
  if (value === '1') return true;
  if (value === '0') return false;
  throw new GtfsParseError(`Field "${field}" must be 0 or 1: "${value}"`);
}
