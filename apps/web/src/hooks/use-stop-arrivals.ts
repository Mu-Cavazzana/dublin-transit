'use client';

import { useCallback, useEffect, useState } from 'react';
import { ApiError, getArrivals } from '@/lib/api';
import { isSaved } from '@/lib/favourites';
import { keepLastArrivals, readLastArrivals, type LastArrivals } from '@/lib/last-arrivals';

/** How often to ask the API for fresh arrivals while the page is visible. */
export const REFRESH_MS = 30_000;

/** How many arrivals to list when there are many. */
export const LIST_COUNT = 15;
/** The most that the API gives: more than the busiest stops have in the next two hours. */
export const EVERY_ARRIVAL = 200;

export type ArrivalsState =
  | { status: 'loading' }
  | { status: 'not-found' }
  | { status: 'error' }
  | ({
      status: 'ready';
      /** True when the last refresh failed and older data is shown. */
      stale: boolean;
    } & LastArrivals);

/**
 * Loads the arrivals of a stop and refreshes them every 30 seconds while the page is visible,
 * and straight away when the page becomes visible again or the connection comes back. Without a
 * connection, a saved stop starts with the last arrivals that this device got.
 */
export function useStopArrivals(
  stopId: string,
  limit = LIST_COUNT,
): { state: ArrivalsState; retry: () => void } {
  const [state, setState] = useState<ArrivalsState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let controller: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = () => {
      clearTimeout(timer);
      if (document.visibilityState === 'visible') {
        timer = setTimeout(() => void load(), REFRESH_MS);
      }
    };

    const load = async () => {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      const sentAt = Date.now();
      try {
        const data = await getArrivals(stopId, limit, current.signal);
        const receivedAt = Date.now();
        // The server's clock read the time about halfway through the request.
        const clockOffsetMs = Date.parse(data.generatedAt) - (sentAt + receivedAt) / 2;
        const last: LastArrivals = { data, receivedAt, clockOffsetMs };
        setState({ status: 'ready', ...last, stale: false });
        if (isSaved(stopId)) {
          keepLastArrivals(stopId, last);
        }
      } catch (error) {
        if (current.signal.aborted) {
          return;
        }
        // A stop can also be missing for a moment, while the API loads a new timetable: keep
        // what is on the page and keep asking.
        const missing = error instanceof ApiError && error.status === 404;
        const last = missing ? null : readLastArrivals(stopId);
        setState((previous) => {
          if (previous.status === 'ready') return { ...previous, stale: true };
          if (last) return { status: 'ready', ...last, stale: true };
          return { status: missing ? 'not-found' : 'error' };
        });
      }
      schedule();
    };

    const onChange = () => {
      if (document.visibilityState === 'visible') {
        void load();
      } else {
        clearTimeout(timer);
      }
    };

    void load();
    document.addEventListener('visibilitychange', onChange);
    window.addEventListener('online', onChange);
    return () => {
      document.removeEventListener('visibilitychange', onChange);
      window.removeEventListener('online', onChange);
      clearTimeout(timer);
      controller?.abort();
    };
  }, [stopId, limit, attempt]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((value) => value + 1);
  }, []);

  return { state, retry };
}
