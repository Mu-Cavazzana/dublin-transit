'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { SHEET_PEEK_PX, useDraggableSheet } from '@/hooks/use-draggable-sheet';
import { useGeolocation } from '@/hooks/use-geolocation';
import { useStopsInArea } from '@/hooks/use-stops-in-area';
import type { StopSummary } from '@/lib/api';
import { distanceMetres, formatWalk, type LngLat } from '@/lib/geo';
import { openKeyboard } from '@/lib/keyboard';
import { keepMapPlace, readMapPlace } from '@/lib/map-place';
import { DataCredits } from './data-credits';
import { BusIcon, ChevronIcon, LocateIcon, SearchIcon, TramIcon } from './icons';
import { SavedStops } from './saved-stops';
import { StopPreview } from './stop-preview';
import { StopsMap, type CameraTarget, type MapView } from './stops-map';
import { BrandPill, RowIcon, StopKind } from './ui';

const classes = (...names: (string | false)[]) => names.filter(Boolean).join(' ');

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

/** What to say when the map cannot show the stops of its area, or not all of them. */
function areaNote(area: ReturnType<typeof useStopsInArea>): string | null {
  switch (area.status) {
    case 'idle':
      return 'Loading stops…';
    case 'loading':
      return area.stops.length === 0 ? 'Loading stops…' : null;
    case 'zoom-in':
      return 'Zoom in on the map to see its stops.';
    case 'error':
      return 'Could not load the stops. Move the map to try again.';
    case 'ready':
      if (area.stops.length === 0) return 'No stops in this part of the map.';
      return area.truncated ? 'Too many stops to show. Zoom in to see them all.' : null;
  }
}

/**
 * The home page: a map of stops with a sheet to search, list and preview them. On a phone, the
 * sheet can be dragged down to leave only the search field under the map.
 */
export function HomeView() {
  const [view, setView] = useState<MapView | null>(null);
  /** Where the map was on the last visit. */
  const [lastPlace] = useState(readMapPlace);
  const [selected, setSelected] = useState<StopSummary | null>(null);
  const [camera, setCamera] = useState<CameraTarget | null>(null);
  const area = useStopsInArea(view);
  const { location, locate } = useGeolocation();
  const userPosition = location.status === 'found' ? location.position : null;
  const stops = 'stops' in area ? area.stops : [];

  const sheet = useRef<HTMLElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const searchLink = useRef<HTMLAnchorElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  // A stop brings the sheet up. When it closes, the sheet goes back to where it was.
  const down = collapsed && !selected;
  const { motion, settle } = useDraggableSheet({
    sheet,
    handle,
    down,
    onSettle: (next) => {
      if (next) setSelected(null);
      if (next || !selected) setCollapsed(next);
    },
  });
  /** The sheet lies over the map, which goes on under it, instead of taking its space. */
  const floating = down || motion !== 'resting';
  const settling =
    motion === 'settling' &&
    'transition-[translate,visibility] duration-250 ease-out motion-reduce:transition-none';
  /** The stop whose preview was closed, until the focus is back in the list. */
  const closedStop = useRef<string | null>(null);

  useEffect(() => {
    if (selected || closedStop.current === null) return;
    const rows = sheet.current?.querySelectorAll<HTMLElement>('[data-stop-id]') ?? [];
    const row = [...rows].find((element) => element.dataset.stopId === closedStop.current);
    // Only the search field can be seen in a sheet that is down.
    (down ? searchLink.current : (row ?? sheet.current?.querySelector('h1')))?.focus();
    closedStop.current = null;
  }, [selected, down]);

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
    } else {
      // The sheet says why.
      settle(false);
    }
  };

  const select = (stop: StopSummary) => {
    setSelected(stop);
    moveTo([stop.lon, stop.lat]);
  };

  const note = areaNote(area);

  return (
    <main
      style={{ '--peek': `${SHEET_PEEK_PX}px` } as React.CSSProperties}
      className={classes(
        'relative flex h-dvh flex-col overflow-hidden md:block',
        floating && 'max-md:pb-[calc(var(--peek)-20px)]',
      )}
    >
      <div className="relative min-h-[38dvh] flex-1 md:absolute md:inset-0">
        <StopsMap
          label="Map of stops"
          className="absolute inset-0"
          stops={stops}
          selectedId={selected?.id}
          onSelect={select}
          onViewChange={(next) => {
            setView(next);
            keepMapPlace(next);
          }}
          initialCentre={lastPlace?.centre}
          initialZoom={lastPlace?.zoom}
          userPosition={userPosition}
          camera={camera}
          uncovered={floating}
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
        {down && note && (
          <p
            role="status"
            className="pointer-events-none absolute inset-x-4 top-[72px] mx-auto w-fit rounded-full bg-white px-4 py-2 text-center text-sm font-medium shadow-float md:hidden"
          >
            {note}
          </p>
        )}
      </div>

      <section
        ref={sheet}
        className={classes(
          'relative z-10 -mt-5 flex max-h-[62dvh] flex-col gap-4 overflow-y-auto overscroll-contain rounded-t-[20px] bg-paper px-4 pt-2.5 pb-6 shadow-sheet [--sheet-down:0] md:absolute md:top-20 md:left-4 md:mt-0 md:max-h-[calc(100dvh-6rem)] md:w-[400px] md:rounded-[20px] md:pt-5 md:shadow-float',
          floating && 'max-md:absolute max-md:inset-x-0 max-md:bottom-0 max-md:mt-0',
          down &&
            'max-md:translate-y-[calc(100%-var(--peek))] max-md:touch-none max-md:overflow-hidden max-md:[--sheet-down:1]',
          settling,
        )}
      >
        <button
          ref={handle}
          type="button"
          onClick={() => settle(!down)}
          aria-label={down ? 'Show the list of stops' : 'Show more of the map'}
          className="relative h-[5px] w-10 shrink-0 self-center rounded-full bg-[#d6d6d6] before:absolute before:-inset-x-8 before:-top-2.5 before:-bottom-4 md:hidden"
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
              className={classes(
                'font-display text-[28px] leading-tight font-bold tracking-tight opacity-[calc(1-var(--sheet-down)*3)] outline-none',
                down && 'max-md:invisible',
                // Out before the search field gets here, and in after it left.
                motion === 'settling' &&
                  'transition-[opacity,visibility] duration-100 motion-reduce:transition-none',
                motion === 'settling' && !down && 'delay-150',
              )}
            >
              Catch your bus
            </h1>

            {/* The search field takes the place of the title in a sheet that is down. */}
            <div
              className={classes(
                'flex translate-y-[calc(var(--sheet-down)*-1*(35px+1rem))] flex-col gap-4',
                settling,
              )}
            >
              <div className="flex h-14 shrink-0 items-center gap-2 rounded-full bg-surface pr-2">
                <Link
                  ref={searchLink}
                  href="/search"
                  onNavigate={() => {
                    openKeyboard();
                    if (down) settle(false);
                  }}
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

              <div className={classes('flex flex-col gap-4', down && 'max-md:invisible', settling)}>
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
              </div>
            </div>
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
  const note = areaNote(area);
  // The stops of the last area that loaded stay on the map, but they are not the ones on screen.
  const stops = area.status === 'ready' || area.status === 'loading' ? area.stops : [];
  return (
    <>
      {note && (
        <p className={`py-3 text-sm ${area.status === 'error' ? 'text-danger' : 'text-muted'}`}>
          {note}
        </p>
      )}
      <ul className="flex flex-col">
        {stops.slice(0, LIST_COUNT).map((stop) => (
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
