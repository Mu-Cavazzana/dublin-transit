'use client';

import { useCallback, useEffect, useState } from 'react';
import { ApiError, getArrivals, type StopArrivals } from '@/lib/api';

/** How often to ask the API for fresh arrivals while the page is visible. */
export const REFRESH_MS = 30_000;

export type ArrivalsState =
  | { status: 'loading' }
  | { status: 'not-found' }
  | { status: 'error' }
  | {
      status: 'ready';
      data: StopArrivals;
      /** When the data arrived, in epoch milliseconds. */
      receivedAt: number;
      /** Server clock minus this device's clock, so countdowns match the API. */
      clockOffsetMs: number;
      /** True when the last refresh failed and older data is shown. */
      stale: boolean;
    };

/**
 * Loads the arrivals of a stop and refreshes them every 30 seconds while the page is visible,
 * and straight away when the page becomes visible again or the connection comes back.
 */
export function useStopArrivals(stopId: string): { state: ArrivalsState; retry: () => void } {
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
        const data = await getArrivals(stopId, current.signal);
        const receivedAt = Date.now();
        // The server's clock read the time about halfway through the request.
        const clockOffsetMs = Date.parse(data.generatedAt) - (sentAt + receivedAt) / 2;
        setState({ status: 'ready', data, receivedAt, clockOffsetMs, stale: false });
      } catch (error) {
        if (current.signal.aborted) {
          return;
        }
        // A stop can also be missing for a moment, while the API loads a new timetable: keep
        // what is on the page and keep asking.
        const missing = error instanceof ApiError && error.status === 404;
        setState((previous) =>
          previous.status === 'ready'
            ? { ...previous, stale: true }
            : { status: missing ? 'not-found' : 'error' },
        );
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
  }, [stopId, attempt]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((value) => value + 1);
  }, []);

  return { state, retry };
}
