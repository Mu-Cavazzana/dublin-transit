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

/** Stops whose name or number matches the query. */
export function searchStops(query: string, signal?: AbortSignal): Promise<StopList> {
  const params = new URLSearchParams({ q: query, limit: '10' });
  return getJson<StopList>(`/stops?${params}`, signal);
}
