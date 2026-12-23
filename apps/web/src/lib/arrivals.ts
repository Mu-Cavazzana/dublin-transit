import type { Arrival, NewAlert, StopArrivals } from './api';

/** An arrival stays listed for this long after its expected time, in case the bus is late. */
const GRACE_MS = 30_000;
/**
 * A live Luas forecast counts in whole minutes, can be 20 seconds old, and is asked for every
 * 30 seconds. A tram that is due needs longer, or it would vanish and come back.
 */
const FORECAST_GRACE_MS = 60_000;

/** The arrivals that may still come. `serverNow` is in epoch milliseconds. */
export function stillExpected(arrivals: Arrival[], serverNow: number): Arrival[] {
  return arrivals.filter((arrival) => {
    const grace = arrival.direction === null ? GRACE_MS : FORECAST_GRACE_MS;
    return Date.parse(arrival.expectedArrival) > serverNow - grace;
  });
}

/** False when the bus is cancelled or will not stop here. */
export function canBoard(arrival: Arrival): boolean {
  return arrival.status === 'realtime' || arrival.status === 'scheduled';
}

/** GTFS route_type of a tram. */
const TRAM = 0;

/** How an alert names a bus: everything but the walk and the browser that waits for it. */
export type AlertBus = Pick<NewAlert, 'stopId' | 'tripId' | 'scheduledArrival'>;

/** The bus of an arrival, or null when it cannot have an alert: trams have none yet. */
export function busOf(arrival: Arrival, stopId: string): AlertBus | null {
  const { tripId, scheduledArrival, route } = arrival;
  if (tripId === null || scheduledArrival === null || route.type === TRAM || !canBoard(arrival)) {
    return null;
  }
  return { stopId, tripId, scheduledArrival };
}

/** What to say when no arrivals are left. `stale` means that the last refresh failed. */
export function emptyMessage(luas: StopArrivals['luas'], stale: boolean): string {
  if (stale) return 'No arrivals left from the last update.';
  if (luas?.source === 'forecast') return 'No trams forecast.';
  return 'No buses or trams in the next two hours.';
}
