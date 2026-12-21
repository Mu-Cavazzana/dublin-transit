'use client';

import { useEffect, useState } from 'react';
import { stopsInArea, type StopSummary } from '@/lib/api';
import { MIN_STOPS_ZOOM, toBboxParam } from '@/lib/geo';
import type { MapView } from '@/components/stops-map';

/** Waits this long after the map stops moving before loading its stops. */
export const AREA_DELAY_MS = 300;

export type AreaStops =
  | { status: 'idle' }
  | { status: 'zoom-in' }
  | { status: 'loading'; stops: StopSummary[] }
  | { status: 'ready'; stops: StopSummary[]; truncated: boolean }
  | { status: 'error'; stops: StopSummary[] };

/** The stops in the part of the map on screen, closest to its centre first. */
export function useStopsInArea(view: MapView | null): AreaStops {
  const [state, setState] = useState<AreaStops>({ status: 'idle' });
  const bbox =
    view && view.zoom >= MIN_STOPS_ZOOM ? toBboxParam(view.southWest, view.northEast) : null;

  useEffect(() => {
    if (!bbox) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setState((previous) => ({
        status: 'loading',
        stops: 'stops' in previous ? previous.stops : [],
      }));
      stopsInArea(bbox, controller.signal)
        .then(({ stops, truncated }) => setState({ status: 'ready', stops, truncated }))
        .catch(() => {
          if (!controller.signal.aborted) {
            setState((previous) => ({
              status: 'error',
              stops: 'stops' in previous ? previous.stops : [],
            }));
          }
        });
    }, AREA_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [bbox]);

  if (!view) return { status: 'idle' };
  if (!bbox) return { status: 'zoom-in' };
  return state;
}
