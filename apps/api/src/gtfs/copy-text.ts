import { GtfsParseError } from './gtfs-parsers';

export type CopyValue = string | number | boolean | Date | null | undefined;

const ESCAPES: Record<string, string> = { '\\': '\\\\', '\t': '\\t', '\n': '\\n', '\r': '\\r' };

function toText(value: CopyValue): string {
  if (value === null || value === undefined) return '\\N';
  if (typeof value === 'boolean') return value ? 't' : 'f';
  if (typeof value === 'number') return String(value);
  // Every date in the timetable is a day, without a time.
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (value.includes('\0')) {
    throw new GtfsParseError('Text with a null character');
  }
  return value.replace(/[\\\t\n\r]/g, (character) => ESCAPES[character]);
}

/**
 * One row in the text format of PostgreSQL's COPY.
 * Reference: https://www.postgresql.org/docs/current/sql-copy.html
 */
export function toCopyLine(values: CopyValue[]): string {
  return `${values.map(toText).join('\t')}\n`;
}
