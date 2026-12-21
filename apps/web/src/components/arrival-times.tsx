import type { Arrival } from '@/lib/api';
import {
  CLOCK_SECONDS,
  describeStatus,
  formatClock,
  formatCountdown,
  formatWhen,
} from '@/lib/format';
import { RouteBadge, TONE_COLOUR } from './ui';

interface ArrivalProps {
  arrival: Arrival;
  seconds: number;
  stale: boolean;
}

/** The next arrival, large, with a countdown. */
export function NextArrival({ arrival, seconds, stale }: ArrivalProps) {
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

/** One of the arrivals after the next one. */
export function ArrivalRow({ arrival, seconds, stale }: ArrivalProps) {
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
