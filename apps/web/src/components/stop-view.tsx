'use client';

import Link from 'next/link';
import { use, useMemo } from 'react';
import { useNow } from '@/hooks/use-now';
import { useStopArrivals } from '@/hooks/use-stop-arrivals';
import { type Arrival, arrivalKey, type LuasDirection, type StopArrivals } from '@/lib/api';
import { canBoard, emptyMessage, stillExpected } from '@/lib/arrivals';
import {
  CLOCK_SECONDS,
  describeStatus,
  DIRECTION_NAMES,
  formatAge,
  formatClock,
  formatCountdown,
  formatWhen,
  isNormalService,
} from '@/lib/format';
import { BackIcon } from './icons';
import { SaveButton } from './save-button';
import { StopsMap } from './stops-map';
import { RouteBadge, StopKind, TONE_COLOUR } from './ui';

const STOP_ZOOM = 16;

export function StopView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { state, retry } = useStopArrivals(decodeURIComponent(id));

  if (state.status === 'loading') {
    return <StopViewSkeleton />;
  }
  if (state.status === 'not-found') {
    return (
      <Message title="Stop not found">
        This stop is not in the timetable. It may have been removed or renumbered.
      </Message>
    );
  }
  if (state.status === 'error') {
    return (
      <Message title="Could not load arrivals">
        Check your connection and try again.
        <button
          type="button"
          onClick={retry}
          className="mt-4 flex h-12 items-center self-start rounded-xl bg-ink px-5 font-semibold text-white"
        >
          Try again
        </button>
      </Message>
    );
  }
  return (
    <ArrivalsBoard
      data={state.data}
      receivedAt={state.receivedAt}
      clockOffsetMs={state.clockOffsetMs}
      stale={state.stale}
    />
  );
}

function ArrivalsBoard({
  data,
  receivedAt,
  clockOffsetMs,
  stale,
}: {
  data: StopArrivals;
  receivedAt: number;
  clockOffsetMs: number;
  stale: boolean;
}) {
  const now = useNow();
  const serverNow = now + clockOffsetMs;
  const secondsUntil = (arrival: Arrival) =>
    (Date.parse(arrival.expectedArrival) - serverNow) / 1000;

  const upcoming = stillExpected(data.arrivals, serverNow);
  const next = upcoming.find(canBoard);
  const rest = upcoming.filter((arrival) => arrival !== next);
  const { stop, luas } = data;
  // A live Luas forecast splits the trams by direction; the timetable fallback does not.
  const byDirection = luas?.source === 'forecast';
  const empty = emptyMessage(luas, stale);
  // This component renders every second: the same array keeps the map from drawing again.
  const mapStops = useMemo(() => [{ ...stop, isStation: false, luas }], [stop, luas]);
  const updated = (
    <p className={`text-[13px] ${stale ? 'text-danger' : 'text-muted'}`}>
      {stale
        ? `Offline · updated ${formatAge((now - receivedAt) / 1000)}`
        : `Updated ${formatAge((now - receivedAt) / 1000)}`}
    </p>
  );

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col">
      <div className="relative h-[240px] shrink-0 bg-surface">
        <StopsMap
          label={`Map showing ${stop.name}`}
          className="absolute inset-0"
          interactive={false}
          initialCentre={[stop.lon, stop.lat]}
          initialZoom={STOP_ZOOM}
          stops={mapStops}
          selectedId={stop.id}
        />
        <Link
          href="/"
          aria-label="Back to the map"
          className="absolute top-4 left-4 flex size-11 items-center justify-center rounded-full bg-white shadow-float"
        >
          <BackIcon size={22} />
        </Link>
        <div className="absolute top-4 right-4">
          <SaveButton stop={stop} />
        </div>
      </div>

      <div className="relative z-10 -mt-5 flex flex-1 flex-col gap-3.5 rounded-t-[20px] bg-paper px-4 pt-2.5 pb-8 shadow-sheet">
        <span aria-hidden="true" className="h-[5px] w-10 self-center rounded-full bg-[#d6d6d6]" />
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-[28px] leading-tight font-bold tracking-tight">
            {stop.name}
          </h1>
          <p className="text-[15px] text-muted">
            <StopKind stop={{ code: stop.code, isStation: !stop.code, luas }} />
          </p>
        </div>

        {luas?.message && <LineMessage message={luas.message} />}

        {byDirection ? (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-display text-lg font-bold">Next trams</h2>
              {updated}
            </div>
            {(['inbound', 'outbound'] as const).map((direction) => (
              <DirectionSection
                key={direction}
                direction={direction}
                arrivals={upcoming.filter((arrival) => arrival.direction === direction)}
                empty={empty}
                stale={stale}
                secondsUntil={secondsUntil}
              />
            ))}
          </>
        ) : (
          <TimetableArrivals
            next={next}
            rest={rest}
            updated={updated}
            empty={empty}
            stale={stale}
            secondsUntil={secondsUntil}
          />
        )}
      </div>
    </main>
  );
}

/** The next arrival as a countdown, then the others, for a bus stop or a station. */
function TimetableArrivals({
  next,
  rest,
  updated,
  empty,
  stale,
  secondsUntil,
}: {
  next: Arrival | undefined;
  rest: Arrival[];
  updated: React.ReactNode;
  empty: string;
  stale: boolean;
  secondsUntil: (arrival: Arrival) => number;
}) {
  return (
    <>
      {next ? (
        <NextArrival arrival={next} seconds={secondsUntil(next)} stale={stale} />
      ) : (
        <p className="rounded-2xl bg-surface p-4 text-[15px]">{empty}</p>
      )}

      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-lg font-bold">Next arrivals</h2>
        {updated}
      </div>

      {rest.length > 0 ? (
        <ul className="-mt-1.5 flex flex-col">
          {rest.map((arrival) => (
            <ArrivalRow
              key={arrivalKey(arrival)}
              arrival={arrival}
              seconds={secondsUntil(arrival)}
              stale={stale}
            />
          ))}
        </ul>
      ) : (
        !stale && <p className="text-sm text-muted">No other arrivals in the next two hours.</p>
      )}
    </>
  );
}

/** One direction of a Luas stop: its next tram as a countdown, then the others. */
function DirectionSection({
  direction,
  arrivals,
  empty,
  stale,
  secondsUntil,
}: {
  direction: LuasDirection;
  arrivals: Arrival[];
  empty: string;
  stale: boolean;
  secondsUntil: (arrival: Arrival) => number;
}) {
  const [first, ...others] = arrivals;
  const { title, detail } = DIRECTION_NAMES[direction];
  const headingId = `direction-${direction}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2.5">
      <div className="flex items-baseline gap-2">
        <h3 id={headingId} className="font-display text-base font-bold">
          {title}
        </h3>
        <span className="text-[13px] text-muted">{detail}</span>
      </div>
      {first ? (
        <>
          <NextArrival arrival={first} seconds={secondsUntil(first)} stale={stale} />
          {others.length > 0 && (
            <ul className="flex flex-col">
              {others.map((arrival) => (
                <ArrivalRow
                  key={arrivalKey(arrival)}
                  arrival={arrival}
                  seconds={secondsUntil(arrival)}
                  stale={stale}
                />
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="rounded-2xl bg-surface p-4 text-[15px]">{empty}</p>
      )}
    </section>
  );
}

/** The Luas line's service message: quiet when all is well, boxed when there is a problem. */
function LineMessage({ message }: { message: string }) {
  if (isNormalService(message)) {
    return <p className="-mt-1.5 text-sm text-muted">{message}</p>;
  }
  return (
    <p role="status" className="rounded-2xl border-2 border-ink p-4 text-[15px] font-semibold">
      {message}
    </p>
  );
}

interface ArrivalProps {
  arrival: Arrival;
  seconds: number;
  stale: boolean;
}

function NextArrival({ arrival, seconds, stale }: ArrivalProps) {
  const status = describeStatus(arrival, stale);
  const minutes = Math.max(0, Math.floor(seconds / 60));
  const later = seconds >= CLOCK_SECONDS;
  return (
    <section
      aria-label={`Next: ${arrival.route.shortName ?? ''} to ${arrival.headsign ?? 'unknown'}, ${minutes} min`}
      className="flex items-center justify-between gap-3 rounded-2xl bg-ink p-4 text-white"
    >
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex items-center gap-2.5">
          <RouteBadge route={arrival.route} tone="inverse" size="lg" />
          <span className="truncate font-semibold">{arrival.headsign}</span>
        </div>
        <span className="flex items-center gap-2 text-[13px] text-[#cfcfcf]">
          {status.tone === 'live' && (
            <span aria-hidden="true" className="relative size-2">
              <span className="absolute inset-0 rounded-full bg-live-bright" />
              <span className="absolute inset-0 rounded-full bg-live-bright motion-safe:animate-ping" />
            </span>
          )}
          {status.label}
        </span>
      </div>
      <div aria-hidden="true" className="flex shrink-0 flex-col items-end">
        <span className="font-display text-[40px] leading-none font-extrabold tracking-tight tabular-nums">
          {later ? formatClock(arrival.expectedArrival) : formatCountdown(seconds)}
        </span>
        <span className="text-xs text-[#cfcfcf]">{later ? 'expected' : 'min : sec'}</span>
      </div>
    </section>
  );
}

function ArrivalRow({ arrival, seconds, stale }: ArrivalProps) {
  const status = describeStatus(arrival, stale);
  const gone = arrival.status === 'canceled' || arrival.status === 'skipped';
  const time = formatWhen(seconds, arrival.expectedArrival);
  return (
    <li className="flex min-h-16 items-center gap-3.5 border-b border-line py-2">
      <RouteBadge route={arrival.route} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`truncate font-semibold ${gone ? 'line-through' : ''}`}>
          {arrival.headsign ?? arrival.route.longName ?? 'Unknown destination'}
        </span>
        <span className={`text-[13px] font-medium ${TONE_COLOUR[status.tone]}`}>
          {status.label}
        </span>
      </div>
      <div className="flex shrink-0 flex-col items-end">
        {gone ? (
          <>
            <span className="font-display text-lg leading-tight font-bold">–</span>
            <span className="text-xs text-muted">
              {formatClock(arrival.scheduledArrival ?? arrival.expectedArrival)}
            </span>
          </>
        ) : (
          <>
            <span className="font-display text-lg leading-tight font-bold tabular-nums">
              {time.value}
            </span>
            {time.unit && <span className="text-xs text-muted">{time.unit}</span>}
          </>
        )}
      </div>
    </li>
  );
}

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3 px-4 pt-4">
      <Link
        href="/"
        aria-label="Back to the map"
        className="-ml-2 flex size-11 items-center justify-center rounded-full hover:bg-surface"
      >
        <BackIcon size={24} />
      </Link>
      <h1 className="font-display text-[26px] font-bold tracking-tight">{title}</h1>
      <div className="flex flex-col text-muted">{children}</div>
    </main>
  );
}

export function StopViewSkeleton() {
  return (
    <main aria-busy="true" className="mx-auto flex w-full max-w-xl flex-1 flex-col">
      <span className="sr-only">Loading arrivals…</span>
      <div className="h-[240px] bg-surface" />
      <div className="relative -mt-5 flex flex-col gap-3.5 rounded-t-[20px] bg-paper px-4 pt-8">
        <div className="h-8 w-2/3 rounded-lg bg-surface" />
        <div className="h-[86px] rounded-2xl bg-surface" />
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="h-14 rounded-lg bg-surface" />
        ))}
      </div>
    </main>
  );
}
