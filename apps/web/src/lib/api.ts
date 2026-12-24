import type {
  Alert,
  AlertKey,
  Arrival,
  NewAlert,
  StopArrivals,
  StopList,
} from '@dublin-transit/contract';

/** Base URL of the Dublin Transit API. Set NEXT_PUBLIC_API_URL to point at another server. */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

export type {
  AlertMessage,
  Arrival,
  LuasDirection,
  LuasLine,
  NewAlert,
  NewBusAlert,
  NewTramAlert,
  NextScheduled,
  StopArrivals,
  StopList,
  StopSummary,
} from '@dublin-transit/contract';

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

interface ApiRequest {
  method?: 'GET' | 'POST' | 'DELETE';
  /** Sent as JSON. */
  body?: unknown;
  signal?: AbortSignal;
}

async function callApi<T>(
  path: string,
  { method = 'GET', body, signal }: ApiRequest = {},
): Promise<T> {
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
      method,
      signal: controller.signal,
      headers: {
        accept: 'application/json',
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      // An error from a proxy in front of the API has no JSON.
      const { message = `The API answered ${response.status} for ${path}` } = (await response
        .json()
        .catch(() => ({}))) as { message?: string };
      throw new ApiError(response.status, message);
    }
    return (response.status === 204 ? undefined : await response.json()) as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Stops inside an area of the map, closest to its centre first. */
export function stopsInArea(bbox: string, signal?: AbortSignal): Promise<StopList> {
  const params = new URLSearchParams({ bbox, limit: '300' });
  return callApi(`/stops?${params}`, { signal });
}

/** Stops whose name or number matches the query. */
export function searchStops(query: string, signal?: AbortSignal): Promise<StopList> {
  const params = new URLSearchParams({ q: query, limit: '10' });
  return callApi(`/stops?${params}`, { signal });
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
export function getArrivals(
  stopId: string,
  limit: number,
  signal?: AbortSignal,
): Promise<StopArrivals> {
  return callApi(`/stops/${encodeURIComponent(stopId)}/arrivals?limit=${limit}`, { signal });
}

/** The key that the browser needs to subscribe to the notifications of this server. */
export function getAlertKey(): Promise<AlertKey> {
  return callApi('/alerts/key');
}

/** Asks for a notification when it is time to leave for a bus or a tram. */
export function createAlert(alert: NewAlert): Promise<Alert> {
  return callApi('/alerts', { method: 'POST', body: alert });
}

/** When the bus or tram of an alert arrives now. Fails with a 404 once the alert is over. */
export function getAlert(id: string): Promise<Alert> {
  return callApi(`/alerts/${encodeURIComponent(id)}`);
}

export function cancelAlert(id: string): Promise<void> {
  return callApi(`/alerts/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
