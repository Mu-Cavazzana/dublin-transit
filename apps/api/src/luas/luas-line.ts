import type { LuasLine } from '@dublin-transit/contract';

/** Reads the line from a name such as "Green", "Luas Red Line" or null, in the GTFS or the Luas API. */
export function lineOf(name: string | null): LuasLine | null {
  const lower = (name ?? '').toLowerCase();
  if (lower.includes('red')) return 'red';
  if (lower.includes('green')) return 'green';
  return null;
}
