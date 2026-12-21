/** Base URL of the Dublin Transit API. Set NEXT_PUBLIC_API_URL to point at another server. */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

export type LuasLine = 'red' | 'green';
export type LuasDirection = 'inbound' | 'outbound';

export interface StopSummary {
  id: string;
  code: string | null;
  name: string;
  lat: number;
  lon: number;
  isStation: boolean;
  /** Set for a Luas stop, which groups the platforms of both directions. */
  luas: { code: string; line: LuasLine } | null;
}

export interface StopList {
  stops: StopSummary[];
  truncated: boolean;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Gives up on a request that has no answer after this long. */
export const REQUEST_TIMEOUT_MS = 15_000;

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  // The request ends when the caller gives up or when the time is over. AbortSignal.any() does
  // the same, but Safari only has it since version 17.4.
  const controller = new AbortController();
  const onAbort = () => controller.abort(signal?.reason);
  signal?.addEventListener('abort', onAbort);
  const timer = setTimeout(
    () => controller.abort(new Error(`The API did not answer in time for ${path}`)),
    REQUEST_TIMEOUT_MS,
  );
  try {
    const response = await fetch(`${API_URL}${path}`, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
    });
    if (!response.ok) {
      throw new ApiError(response.status, `The API answered ${response.status} for ${path}`);
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Stops inside an area of the map, closest to its centre first. */
export function stopsInArea(bbox: string, signal?: AbortSignal): Promise<StopList> {
  const params = new URLSearchParams({ bbox, limit: '300' });
  return getJson<StopList>(`/stops?${params}`, signal);
}

/** Stops whose name or number matches the query. */
export function searchStops(query: string, signal?: AbortSignal): Promise<StopList> {
  const params = new URLSearchParams({ q: query, limit: '10' });
  return getJson<StopList>(`/stops?${params}`, signal);
}

export type ArrivalStatus = 'realtime' | 'scheduled' | 'canceled' | 'skipped';

export interface Arrival {
  /** Null for a live Luas forecast, which does not name the trip. */
  tripId: string | null;
  route: { id: string; shortName: string | null; longName: string | null; type: number };
  headsign: string | null;
  /** Inbound (towards the city centre) or outbound, for a live Luas forecast. */
  direction: LuasDirection | null;
  status: ArrivalStatus;
  /** Null for a live Luas forecast, which has no timetable behind it. */
  scheduledArrival: string | null;
  expectedArrival: string;
  /** Seconds late (positive) or early (negative), or null without realtime data. */
  delaySeconds: number | null;
  minutes: number;
}

export interface StopArrivals {
  stop: { id: string; code: string | null; name: string; lat: number; lon: number };
  /**
   * Set at a Luas stop. `source` tells whether the trams come from the live forecast or, when it
   * is unavailable, from the timetable. `message` is the line's service message.
   */
  luas: {
    code: string;
    line: LuasLine;
    source: 'forecast' | 'timetable';
    message: string | null;
  } | null;
  generatedAt: string;
  realtimeUpdatedAt: string | null;
  arrivals: Arrival[];
}

/** A key that tells arrivals in one response apart. */
export function arrivalKey(arrival: Arrival): string {
  return [
    arrival.tripId ?? arrival.direction ?? '',
    arrival.headsign ?? '',
    arrival.scheduledArrival ?? arrival.expectedArrival,
  ].join('|');
}

/** Next arrivals at a stop, with realtime predictions where the feed has them. */
export function getArrivals(stopId: string, signal?: AbortSignal): Promise<StopArrivals> {
  return getJson<StopArrivals>(`/stops/${encodeURIComponent(stopId)}/arrivals?limit=15`, signal);
}
