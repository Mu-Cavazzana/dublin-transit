/** Base URL of the Dublin Transit API. Set NEXT_PUBLIC_API_URL to point at another server. */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

export interface StopSummary {
  id: string;
  code: string | null;
  name: string;
  lat: number;
  lon: number;
  isStation: boolean;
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

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    signal,
    headers: { accept: 'application/json' },
  });
  if (!response.ok) {
    throw new ApiError(response.status, `The API answered ${response.status} for ${path}`);
  }
  return (await response.json()) as T;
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
  tripId: string;
  route: { id: string; shortName: string | null; longName: string | null; type: number };
  headsign: string | null;
  status: ArrivalStatus;
  scheduledArrival: string;
  expectedArrival: string;
  /** Seconds late (positive) or early (negative), or null without realtime data. */
  delaySeconds: number | null;
  minutes: number;
}

export interface StopArrivals {
  stop: { id: string; code: string | null; name: string; lat: number; lon: number };
  generatedAt: string;
  realtimeUpdatedAt: string | null;
  arrivals: Arrival[];
}

/** Next arrivals at a stop, with realtime predictions where the feed has them. */
export function getArrivals(stopId: string, signal?: AbortSignal): Promise<StopArrivals> {
  return getJson<StopArrivals>(`/stops/${encodeURIComponent(stopId)}/arrivals?limit=15`, signal);
}
