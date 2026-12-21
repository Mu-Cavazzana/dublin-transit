'use client';

import Link from 'next/link';
import { use } from 'react';
import { useNow } from '@/hooks/use-now';
import { useStopArrivals } from '@/hooks/use-stop-arrivals';
import type { Arrival, StopArrivals } from '@/lib/api';
import {
  describeStatus,
  formatAge,
  formatClock,
  formatCountdown,
  formatWhen,
  CLOCK_SECONDS,
  type StatusTone,
} from '@/lib/format';

/** An arrival stays listed for this long after its expected time, in case the bus is late. */
const GRACE_MS = 30_000;

const toneColor: Record<StatusTone, string> = {
  live: 'text-live',
  scheduled: 'text-muted',
  problem: 'text-danger',
};
const toneDot: Record<StatusTone, string> = {
  live: 'bg-live',
  scheduled: 'bg-muted',
  problem: 'bg-danger',
};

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
          className="mt-4 flex h-11 items-center self-start rounded-full bg-ink px-5 font-semibold text-white"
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

  const upcoming = data.arrivals.filter(
    (arrival) => Date.parse(arrival.expectedArrival) > serverNow - GRACE_MS,
  );
  const next = upcoming.find(
    (arrival) => arrival.status === 'realtime' || arrival.status === 'scheduled',
  );
  const rest = upcoming.filter((arrival) => arrival !== next);

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col">
      <header className="flex flex-col gap-4 bg-ink px-5 pt-5 pb-6 text-white sm:mt-4 sm:rounded-3xl">
        <BackLink />
        <div className="flex flex-col gap-1.5">
          <p className="text-[13px] tracking-wide text-[#b9c2cf]">
            {data.stop.code ? `STOP ${data.stop.code}` : 'STATION'}
          </p>
          <h1 className="font-display text-[30px] leading-[1.1] font-semibold tracking-tight">
            {data.stop.name}
          </h1>
        </div>
        {next ? (
          <NextArrival arrival={next} seconds={secondsUntil(next)} />
        ) : (
          <p className="rounded-2xl bg-white/10 p-4 text-[15px]">
            No buses or trams in the next two hours.
          </p>
        )}
      </header>

      <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
        <h2 className="text-[13px] font-semibold tracking-[0.08em] text-muted uppercase">
          Next arrivals
        </h2>
        <p className="flex items-center gap-2 text-xs text-muted">
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${stale ? 'bg-danger' : 'bg-live motion-safe:animate-pulse'}`}
          />
          {stale
            ? `Offline · updated ${formatAge((now - receivedAt) / 1000)}`
            : `Updated ${formatAge((now - receivedAt) / 1000)}`}
        </p>
      </div>

      {rest.length > 0 ? (
        <ul className="flex flex-col gap-2 px-5 pb-8">
          {rest.map((arrival) => (
            <ArrivalRow
              key={`${arrival.tripId}-${arrival.scheduledArrival}`}
              arrival={arrival}
              seconds={secondsUntil(arrival)}
            />
          ))}
        </ul>
      ) : (
        <p className="px-5 pb-8 text-sm text-muted">No other arrivals in the next two hours.</p>
      )}
    </main>
  );
}

function NextArrival({ arrival, seconds }: { arrival: Arrival; seconds: number }) {
  const status = describeStatus(arrival);
  const minutes = Math.max(0, Math.floor(seconds / 60));
  const later = seconds >= CLOCK_SECONDS;
  return (
    <section
      aria-label={`Next: ${arrival.route.shortName ?? ''} to ${arrival.headsign ?? 'unknown'}, ${minutes} min`}
      className="flex items-end justify-between gap-3 rounded-2xl bg-bus p-4 text-ink"
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <RouteBadge route={arrival.route} large />
          <span className="truncate text-[15px] font-semibold">{arrival.headsign}</span>
        </div>
        <span className="text-[13px]">{status.label}</span>
      </div>
      <div aria-hidden="true" className="flex shrink-0 flex-col items-end">
        <span className="font-display text-[44px] leading-none font-bold tracking-tight tabular-nums">
          {later ? formatClock(arrival.expectedArrival) : formatCountdown(seconds)}
        </span>
        <span className="text-xs font-medium">{later ? 'expected' : 'min : sec'}</span>
      </div>
    </section>
  );
}

function ArrivalRow({ arrival, seconds }: { arrival: Arrival; seconds: number }) {
  const status = describeStatus(arrival);
  const gone = arrival.status === 'canceled' || arrival.status === 'skipped';
  const time = formatWhen(seconds, arrival.expectedArrival);
  return (
    <li className="flex items-center gap-3 rounded-2xl border border-line bg-card px-3.5 py-3">
      <RouteBadge route={arrival.route} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`truncate text-[15px] font-semibold ${gone ? 'line-through' : ''}`}>
          {arrival.headsign ?? arrival.route.longName ?? 'Unknown destination'}
        </span>
        <span className={`flex items-center gap-1.5 text-xs ${toneColor[status.tone]}`}>
          <span aria-hidden="true" className={`size-[7px] rounded-full ${toneDot[status.tone]}`} />
          {status.label}
        </span>
      </div>
      <div className="flex shrink-0 flex-col items-end">
        {gone ? (
          <>
            <span className="font-display text-[22px] leading-none font-bold">–</span>
            <span className="text-xs text-muted">{formatClock(arrival.scheduledArrival)}</span>
          </>
        ) : (
          <>
            <span className="font-display text-[22px] leading-none font-bold tabular-nums">
              {time.value}
            </span>
            {time.unit && <span className="text-xs text-muted">{time.unit}</span>}
          </>
        )}
      </div>
    </li>
  );
}

function RouteBadge({ route, large = false }: { route: Arrival['route']; large?: boolean }) {
  return (
    <span
      className={`shrink-0 rounded-lg bg-ink text-center font-display font-bold text-white ${
        large ? 'px-2.5 py-0.5 text-lg' : 'min-w-[46px] px-1.5 py-1 text-base'
      }`}
    >
      {route.shortName ?? route.id}
    </span>
  );
}

function BackLink() {
  return (
    <Link
      href="/"
      aria-label="Back to search"
      className="-ml-2.5 flex size-11 items-center justify-center rounded-xl hover:bg-white/10"
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M15 5l-7 7 7 7" />
      </svg>
    </Link>
  );
}

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3 px-5 pt-5">
      <Link href="/" className="-ml-1 flex h-11 items-center gap-1 self-start font-semibold">
        ← Search stops
      </Link>
      <h1 className="font-display text-[26px] font-semibold tracking-tight">{title}</h1>
      <div className="flex flex-col text-muted">{children}</div>
    </main>
  );
}

export function StopViewSkeleton() {
  return (
    <main aria-busy="true" className="mx-auto flex w-full max-w-xl flex-1 flex-col">
      <span className="sr-only">Loading arrivals…</span>
      <div className="flex h-[260px] flex-col justify-end gap-4 bg-ink px-5 pb-6 sm:mt-4 sm:rounded-3xl">
        <div className="h-8 w-2/3 rounded-lg bg-white/10" />
        <div className="h-[88px] rounded-2xl bg-white/10" />
      </div>
      <div className="flex flex-col gap-2 px-5 pt-12">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="h-[66px] rounded-2xl border border-line bg-card" />
        ))}
      </div>
    </main>
  );
}
