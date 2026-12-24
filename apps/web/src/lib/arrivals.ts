import type { Arrival, NewBusAlert, NewTramAlert, NextScheduled, StopArrivals } from './api';

/** An arrival stays listed for this long after its expected time, in case the bus is late. */
const GRACE_MS = 30_000;
/**
 * A live Luas forecast counts in whole minutes, can be 20 seconds old, and is asked for every
 * 30 seconds. A tram that is due needs longer, or it would vanish and come back.
 */
const FORECAST_GRACE_MS = 60_000;
/** A bus without a live signal stays for longer, as in the API: it may only be late. */
const NO_SIGNAL_MS = 10 * 60_000;

/** The arrivals that may still come. `serverNow` is in epoch milliseconds. */
export function stillExpected(arrivals: Arrival[], serverNow: number): Arrival[] {
  return arrivals.filter((arrival) => {
    if (hasNoSignal(arrival)) {
      const latest = Math.max(Date.parse(arrival.expectedArrival), lastExpected(arrival));
      return latest > serverNow - NO_SIGNAL_MS;
    }
    const grace = arrival.direction === null ? GRACE_MS : FORECAST_GRACE_MS;
    return Date.parse(arrival.expectedArrival) > serverNow - grace;
  });
}

/** False when the bus is cancelled or will not stop here. */
export function canBoard(arrival: Arrival): boolean {
  return arrival.status === 'realtime' || arrival.status === 'scheduled';
}

/**
 * True for a bus that should be on its way while nobody knows where it is. Arrivals that this
 * device kept from an older version of the app do not say it.
 */
export function hasNoSignal({ noSignal }: Partial<Pick<Arrival, 'noSignal'>>): boolean {
  return Boolean(noSignal);
}

/** True for a bus or tram that the rider can wait for: it runs, and nothing suggests otherwise. */
export function canCountOn(arrival: Arrival): boolean {
  return canBoard(arrival) && !hasNoSignal(arrival);
}

/**
 * When it arrives as far as anybody knows, in epoch milliseconds. A bus without a live signal
 * shows its time of the timetable, but this one has its last known delay.
 */
export function lastExpected({
  expectedArrival,
  noSignal,
}: Pick<Arrival, 'expectedArrival'> & Partial<Pick<Arrival, 'noSignal'>>): number {
  return Date.parse(expectedArrival) + (noSignal?.delaySeconds ?? 0) * 1000;
}

/**
 * The first bus or tram of the timetable after hours without any, until it is gone. Arrivals that
 * this device kept from an older version of the app do not have it.
 */
export function laterArrival(
  { nextScheduled }: Partial<Pick<StopArrivals, 'nextScheduled'>>,
  serverNow: number,
): NextScheduled | null {
  const isAhead =
    nextScheduled && Date.parse(nextScheduled.scheduledArrival) > serverNow - GRACE_MS;
  return isAhead ? nextScheduled : null;
}

/** The line of a bus or tram, as riders know it: "46A", "Green". */
export function lineOf({ route }: Pick<Arrival, 'route'>): string {
  return route.shortName ?? route.id;
}

/** The lines of some arrivals and the chosen one, each one once: 7, 16, 46A, 145, E1. */
export function linesOf(arrivals: Arrival[], chosen: string | null = null): string[] {
  const lines = new Set(arrivals.map(lineOf));
  if (chosen !== null) lines.add(chosen);
  return [...lines].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/** GTFS route_type of a tram. */
const TRAM = 0;

/** How an alert names a bus: the timetable has its trip. */
type AlertBus = Pick<NewBusAlert, 'stopId' | 'tripId' | 'scheduledArrival'>;
/** How an alert names a tram of a live Luas forecast, which only has a direction and a time. */
type AlertTram = Pick<NewTramAlert, 'stopId' | 'direction' | 'headsign' | 'expectedArrival'>;
/** The bus or tram of an alert: everything but the walk and the browser that waits for it. */
export type AlertRide = AlertBus | AlertTram;

/** What an alert needs to know about an arrival, or null when it cannot have one. */
export function rideOf(arrival: Arrival, stopId: string): AlertRide | null {
  const { tripId, scheduledArrival, route, direction, headsign, expectedArrival } = arrival;
  if (!canBoard(arrival)) {
    return null;
  }
  if (direction !== null && headsign !== null) {
    return { stopId, direction, headsign, expectedArrival };
  }
  // The timetable stands in for the live forecast only for a moment, and has other times.
  if (tripId === null || scheduledArrival === null || route.type === TRAM) {
    return null;
  }
  return { stopId, tripId, scheduledArrival };
}

/** How much the time of a tram can change between two forecasts. The server uses the same. */
const MAX_CHANGE_MS = 3 * 60_000;

/**
 * Finds a bus or tram again in newer arrivals of its stop. A forecast does not name its trams, so
 * a tram is the one to the same place whose time is the closest, as on the server.
 */
export function findRide(arrivals: Arrival[], ride: AlertRide): Arrival | undefined {
  if ('tripId' in ride) {
    return arrivals.find(
      ({ tripId, scheduledArrival }) =>
        tripId === ride.tripId && scheduledArrival === ride.scheduledArrival,
    );
  }
  const changeOf = ({ expectedArrival }: Arrival) =>
    Math.abs(Date.parse(expectedArrival) - Date.parse(ride.expectedArrival));
  return arrivals
    .filter(({ direction, headsign }) => direction === ride.direction && headsign === ride.headsign)
    .filter((arrival) => changeOf(arrival) <= MAX_CHANGE_MS)
    .sort((a, b) => changeOf(a) - changeOf(b))
    .at(0);
}

/**
 * What to say when no arrivals are left. `stale` means that the last refresh failed, and `line` is
 * the only one on the page.
 */
export function emptyMessage(
  luas: StopArrivals['luas'],
  stale: boolean,
  line: string | null = null,
): string {
  if (stale) return 'No arrivals left from the last update.';
  if (line !== null) return `No ${line} in the next two hours.`;
  if (luas?.source === 'forecast') return 'No trams forecast.';
  return 'No buses or trams in the next two hours.';
}
