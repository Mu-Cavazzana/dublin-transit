'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useGeolocation } from '@/hooks/use-geolocation';
import { useStopsInArea } from '@/hooks/use-stops-in-area';
import type { StopSummary } from '@/lib/api';
import { distanceMetres, formatWalk, type LngLat } from '@/lib/geo';
import { DataCredits } from './data-credits';
import { BusIcon, ChevronIcon, LocateIcon, SearchIcon, TramIcon } from './icons';
import { SavedStops } from './saved-stops';
import { StopPreview } from './stop-preview';
import { StopsMap, type CameraTarget, type MapView } from './stops-map';
import { BrandPill, RowIcon, StopKind } from './ui';

/** How many of the stops on screen the sheet lists. */
const LIST_COUNT = 6;
const NEARBY_ZOOM = 16;

/** "Stop 319 · 4 min walk", "Luas · Green line" and so on. */
function describeStop(stop: StopSummary, userPosition: LngLat | null) {
  const walk = userPosition
    ? formatWalk(distanceMetres(userPosition, [stop.lon, stop.lat]))
    : undefined;
  return <StopKind stop={stop} extra={walk} />;
}

/** The home page: a map of stops with a sheet to search, list and preview them. */
export function HomeView() {
  const [view, setView] = useState<MapView | null>(null);
  const [selected, setSelected] = useState<StopSummary | null>(null);
  const [camera, setCamera] = useState<CameraTarget | null>(null);
  const area = useStopsInArea(view);
  const { location, locate } = useGeolocation();
  const userPosition = location.status === 'found' ? location.position : null;
  const stops = 'stops' in area ? area.stops : [];

  const sheet = useRef<HTMLElement>(null);
  /** The stop whose preview was closed, until the focus is back in the list. */
  const closedStop = useRef<string | null>(null);

  useEffect(() => {
    if (selected || closedStop.current === null) return;
    const rows = sheet.current?.querySelectorAll<HTMLElement>('[data-stop-id]') ?? [];
    const row = [...rows].find((element) => element.dataset.stopId === closedStop.current);
    (row ?? sheet.current?.querySelector('h1'))?.focus();
    closedStop.current = null;
  }, [selected]);

  const close = () => {
    closedStop.current = selected?.id ?? null;
    setSelected(null);
  };

  const moveTo = (centre: LngLat, zoom?: number) =>
    setCamera((previous) => ({ centre, zoom, seq: (previous?.seq ?? 0) + 1 }));

  const showNearby = async () => {
    const position = await locate();
    if (position) {
      setSelected(null);
      moveTo(position, NEARBY_ZOOM);
    }
  };

  const select = (stop: StopSummary) => {
    setSelected(stop);
    moveTo([stop.lon, stop.lat]);
  };

  return (
    <main className="relative flex h-dvh flex-col overflow-hidden md:block">
      <div className="relative min-h-[38dvh] flex-1 md:absolute md:inset-0">
        <StopsMap
          label="Map of stops"
          className="absolute inset-0"
          stops={stops}
          selectedId={selected?.id}
          onSelect={select}
          onViewChange={setView}
          userPosition={userPosition}
          camera={camera}
        />
        <div className="pointer-events-none absolute inset-x-4 top-4 flex items-center justify-between">
          <span className="pointer-events-auto">
            <BrandPill />
          </span>
          <button
            type="button"
            onClick={() => void showNearby()}
            aria-label="Show my location"
            className="pointer-events-auto flex size-11 items-center justify-center rounded-full bg-white shadow-float"
          >
            <LocateIcon />
          </button>
        </div>
      </div>

      <section
        ref={sheet}
        className="relative z-10 -mt-5 flex max-h-[62dvh] flex-col gap-4 overflow-y-auto rounded-t-[20px] bg-paper px-4 pt-2.5 pb-6 shadow-sheet md:absolute md:top-20 md:left-4 md:mt-0 md:max-h-[calc(100dvh-6rem)] md:w-[400px] md:rounded-[20px] md:pt-5 md:shadow-float"
      >
        <span
          aria-hidden="true"
          className="h-[5px] w-10 shrink-0 self-center rounded-full bg-[#d6d6d6] md:hidden"
        />

        {selected ? (
          <StopPreview
            key={selected.id}
            stop={selected}
            subtitle={describeStop(selected, userPosition)}
            onClose={close}
          />
        ) : (
          <>
            <h1
              tabIndex={-1}
              className="font-display text-[28px] leading-tight font-bold tracking-tight outline-none"
            >
              Catch your bus
            </h1>

            <div className="flex h-14 shrink-0 items-center gap-2 rounded-full bg-surface pr-2">
              <Link
                href="/search"
                className="flex h-full flex-1 items-center gap-3 rounded-full pl-[18px] text-lg font-semibold"
              >
                <SearchIcon size={22} />
                Find a stop
              </Link>
              <button
                type="button"
                onClick={() => void showNearby()}
                className="flex h-10 items-center gap-1.5 rounded-full bg-white px-3.5 text-sm font-semibold"
              >
                <LocateIcon size={14} />
                {location.status === 'locating' ? 'Locating…' : 'Nearby'}
              </button>
            </div>

            {location.status === 'denied' && (
              <p role="status" className="text-sm text-muted">
                Location is turned off for this site. Allow it in your browser to see stops near
                you, or move the map.
              </p>
            )}
            {location.status === 'unavailable' && (
              <p role="status" className="text-sm text-muted">
                Your location is not available right now. Move the map to find stops.
              </p>
            )}

            <SavedStops />

            <div className="flex flex-col">
              <h2 className="mb-1 font-display text-lg font-bold">
                {userPosition ? 'Near you' : 'Stops on the map'}
              </h2>
              <AreaList area={area} userPosition={userPosition} onSelect={select} />
            </div>

            <DataCredits />
          </>
        )}
      </section>
    </main>
  );
}

function AreaList({
  area,
  userPosition,
  onSelect,
}: {
  area: ReturnType<typeof useStopsInArea>;
  userPosition: LngLat | null;
  onSelect: (stop: StopSummary) => void;
}) {
  if (area.status === 'idle' || (area.status === 'loading' && area.stops.length === 0)) {
    return <p className="py-3 text-sm text-muted">Loading stops…</p>;
  }
  if (area.status === 'zoom-in') {
    return <p className="py-3 text-sm text-muted">Zoom in on the map to see its stops.</p>;
  }
  // The stops of the last area that loaded stay on the map, but they are not the ones on screen.
  if (area.status === 'error') {
    return (
      <p className="py-3 text-sm text-danger">
        Could not load the stops. Move the map to try again.
      </p>
    );
  }
  if (area.stops.length === 0) {
    return <p className="py-3 text-sm text-muted">No stops in this part of the map.</p>;
  }
  return (
    <>
      {area.status === 'ready' && area.truncated && (
        <p className="py-1 text-sm text-muted">Too many stops to show. Zoom in to see them all.</p>
      )}
      <ul className="flex flex-col">
        {area.stops.slice(0, LIST_COUNT).map((stop) => (
          <li key={stop.id} className="border-b border-line">
            <button
              type="button"
              data-stop-id={stop.id}
              onClick={() => onSelect(stop)}
              className="flex min-h-16 w-full items-center gap-3.5 text-left"
            >
              <RowIcon>{stop.luas ? <TramIcon size={18} /> : <BusIcon size={18} />}</RowIcon>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate font-semibold">{stop.name}</span>
                <span className="text-sm text-muted">{describeStop(stop, userPosition)}</span>
              </span>
              <ChevronIcon size={18} className="text-muted" />
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
