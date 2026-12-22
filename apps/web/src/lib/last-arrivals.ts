import type { StopArrivals } from './api';

/**
 * The last answer of the API for each saved stop, kept in this browser's localStorage. It is what
 * the app shows when it opens without a connection.
 */

export interface LastArrivals {
  data: StopArrivals;
  /** When the data arrived, in epoch milliseconds. */
  receivedAt: number;
  /** Server clock minus this device's clock, so countdowns match the API. */
  clockOffsetMs: number;
}

const storageKey = (stopId: string) => `dublin-transit:arrivals:${stopId}`;

function isLastArrivals(value: unknown): value is LastArrivals {
  if (typeof value !== 'object' || value === null) return false;
  const { data, receivedAt, clockOffsetMs } = value as Partial<LastArrivals>;
  return (
    Array.isArray(data?.arrivals) &&
    typeof receivedAt === 'number' &&
    typeof clockOffsetMs === 'number'
  );
}

export function readLastArrivals(stopId: string): LastArrivals | null {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(storageKey(stopId)) ?? 'null');
    return isLastArrivals(value) ? value : null;
  } catch {
    // Damaged data, or storage that the browser blocks.
    return null;
  }
}

export function keepLastArrivals(stopId: string, last: LastArrivals): void {
  try {
    window.localStorage.setItem(storageKey(stopId), JSON.stringify(last));
  } catch {
    // Full or blocked storage: the app only loses what it shows without a connection.
  }
}

export function forgetLastArrivals(stopId: string): void {
  try {
    window.localStorage.removeItem(storageKey(stopId));
  } catch {
    // Blocked storage has nothing to forget.
  }
}
