/**
 * What the API answers, as the web app reads it. Types only: there is nothing to build or run.
 * Dates are ISO 8601 text in UTC.
 */

export type LuasLine = 'red' | 'green';

/** Inbound is towards the city centre. */
export type LuasDirection = 'inbound' | 'outbound';

/** A stop, wherever the API names one. */
export interface Stop {
  /** GTFS stop_id. */
  id: string;
  /** The number on the stop's sign. */
  code: string | null;
  name: string;
  lat: number;
  lon: number;
  /** A station or a Luas stop: it groups several platforms, and its arrivals include them all. */
  isStation: boolean;
}

/** A stop in the answer to `GET /stops`. */
export interface StopSummary extends Stop {
  /** Set at a Luas stop. */
  luas: { code: string; line: LuasLine } | null;
}

/** The answer to `GET /stops`. */
export interface StopList {
  stops: StopSummary[];
  /** True when more stops matched than the limit allowed. */
  truncated: boolean;
}

export interface ArrivalRoute {
  id: string;
  shortName: string | null;
  longName: string | null;
  /** GTFS route_type: 0 is a tram, 3 is a bus. */
  type: number;
}

/**
 * - `realtime`: there is a live prediction.
 * - `scheduled`: only the timetable is known.
 * - `canceled`: the trip will not run.
 * - `skipped`: the bus will not stop here.
 */
export type ArrivalStatus = 'realtime' | 'scheduled' | 'canceled' | 'skipped';

export interface Arrival {
  /** Null for a live Luas forecast, which does not name the trip. */
  tripId: string | null;
  route: ArrivalRoute;
  headsign: string | null;
  /** Set for a live Luas forecast. */
  direction: LuasDirection | null;
  status: ArrivalStatus;
  /** Null for a live Luas forecast, which has no timetable behind it. */
  scheduledArrival: string | null;
  expectedArrival: string;
  /** Seconds late (positive) or early (negative), or null without realtime data. */
  delaySeconds: number | null;
  /** Whole minutes from `generatedAt` until the expected arrival. */
  minutes: number;
}

/** The answer to `GET /stops/:id/arrivals`. */
export interface StopArrivals {
  stop: Stop;
  /** Set at a Luas stop. */
  luas: {
    code: string;
    line: LuasLine;
    /** Where the arrivals come from: the timetable while the live forecast is unavailable. */
    source: 'forecast' | 'timetable';
    /** The line's service message, or null when the forecast has none or is unavailable. */
    message: string | null;
  } | null;
  /** When this response was computed. */
  generatedAt: string;
  /** When the realtime feed or Luas forecast used here was generated, or null when there is none. */
  realtimeUpdatedAt: string | null;
  arrivals: Arrival[];
}
