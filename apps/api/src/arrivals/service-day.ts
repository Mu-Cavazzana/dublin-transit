/**
 * Date and time helpers for GTFS service days.
 * GTFS times are seconds after "noon minus 12 hours" of the service day, in the
 * agency's time zone. That is midnight, except on the two days a year when the clocks
 * change. Reference: https://gtfs.org/documentation/schedule/reference/#field-types
 */

export const DUBLIN_TIME_ZONE = 'Europe/Dublin';

const SECONDS_PER_DAY = 86_400;
const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;

export type Weekday = (typeof WEEKDAYS)[number];

/** A calendar date with no time zone, such as a GTFS service date. */
export interface LocalDate {
  year: number;
  month: number;
  day: number;
}

function offsetSeconds(epochSeconds: number, timeZone: string): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(new Date(epochSeconds * 1000))
    .find((part) => part.type === 'timeZoneName')?.value;
  // "GMT" alone means UTC+0; otherwise "GMT+01:00" or "GMT-03:30".
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(name ?? '');
  if (!match) {
    return 0;
  }
  const seconds = Number(match[2]) * 3600 + Number(match[3]) * 60;
  return match[1] === '-' ? -seconds : seconds;
}

/** The calendar date in the given time zone at an instant. */
export function localDateAt(epochSeconds: number, timeZone = DUBLIN_TIME_ZONE): LocalDate {
  const local = new Date((epochSeconds + offsetSeconds(epochSeconds, timeZone)) * 1000);
  return {
    year: local.getUTCFullYear(),
    month: local.getUTCMonth() + 1,
    day: local.getUTCDate(),
  };
}

/** The date `days` days after (or before, when negative) the given one. */
export function addDays(date: LocalDate, days: number): LocalDate {
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

/** The instant GTFS times on this service day count from (noon minus 12 hours). */
export function serviceDayStart(date: LocalDate, timeZone = DUBLIN_TIME_ZONE): number {
  const noonUtc = Date.UTC(date.year, date.month - 1, date.day, 12) / 1000;
  return noonUtc - offsetSeconds(noonUtc, timeZone) - SECONDS_PER_DAY / 2;
}

/** The service day whose GTFS times count from this instant, or null when there is none. */
export function serviceDayStartingAt(epochSeconds: number): LocalDate | null {
  const date = localDateAt(epochSeconds + SECONDS_PER_DAY / 2);
  return serviceDayStart(date) === epochSeconds ? date : null;
}

/** The date as stored in a PostgreSQL `date` column by Prisma (midnight UTC). */
export function toDbDate(date: LocalDate): Date {
  return new Date(Date.UTC(date.year, date.month - 1, date.day));
}

/** The date in GTFS format, as used by GTFS-Realtime `start_date` (YYYYMMDD). */
export function toGtfsDate(date: LocalDate): string {
  return `${date.year}${String(date.month).padStart(2, '0')}${String(date.day).padStart(2, '0')}`;
}

export function weekdayOf(date: LocalDate): Weekday {
  return WEEKDAYS[new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay()];
}
