import type { Arrival, NextScheduled } from '@/lib/api';
import {
  CLOCK_SECONDS,
  describeStatus,
  formatClock,
  formatCountdown,
  formatDay,
  formatWhen,
} from '@/lib/format';
import { BellIcon, ChevronIcon } from './icons';
import { RouteBadge, TONE_COLOUR } from './ui';

/** The "time to leave" alert of an arrival. */
export interface Reminder {
  /** What the alert waits for, such as "Leave at 22:47", or null when there is no alert yet. */
  label: string | null;
  /** Opens the sheet that sets, changes or cancels it. */
  onOpen: () => void;
}

interface ArrivalProps {
  arrival: Arrival;
  seconds: number;
  stale: boolean;
  /** Without it, this arrival cannot have an alert. */
  reminder?: Reminder;
}

/** What a screen reader says for the button of a reminder. */
function describeReminder(
  { label }: Reminder,
  { route, headsign, direction, expectedArrival }: Arrival,
) {
  const name = `${route.shortName ?? route.id}${direction ? ' tram' : ''}`;
  const destination = headsign ? ` to ${headsign}` : '';
  const time = formatClock(expectedArrival);
  return `${label ?? 'Remind me when to leave'} for the ${name}${destination} at ${time}`;
}

/** The next arrival, large, with a countdown. */
export function NextArrival({ arrival, seconds, stale, reminder }: ArrivalProps) {
  const status = describeStatus(arrival, stale);
  const minutes = Math.max(0, Math.floor(seconds / 60));
  const later = seconds >= CLOCK_SECONDS;
  return (
    <section
      aria-label={`Next: ${arrival.route.shortName ?? ''} to ${arrival.headsign ?? 'unknown'}, ${minutes} min`}
      className="flex flex-col rounded-2xl bg-ink text-white"
    >
      <div className="flex items-center justify-between gap-3 p-4">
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
      </div>
      {reminder && (
        <button
          type="button"
          onClick={reminder.onOpen}
          aria-haspopup="dialog"
          aria-label={describeReminder(reminder, arrival)}
          className="flex min-h-12 items-center gap-2.5 border-t border-white/20 px-4 text-[15px] font-semibold"
        >
          <BellIcon size={18} filled={reminder.label !== null} />
          {reminder.label ?? 'Remind me when to leave'}
          <ChevronIcon size={16} className="ml-auto text-[#cfcfcf]" />
        </button>
      )}
    </section>
  );
}

/**
 * One of the arrivals after the next one. A tap anywhere on it opens its reminder. `alignTime`
 * leaves room for the bell that other rows of the list have.
 */
export function ArrivalRow({
  arrival,
  seconds,
  stale,
  reminder,
  alignTime = false,
}: ArrivalProps & { alignTime?: boolean }) {
  const status = describeStatus(arrival, stale);
  const gone = arrival.status === 'canceled' || arrival.status === 'skipped';
  const time = formatWhen(seconds, arrival.expectedArrival);
  return (
    <li className="relative flex min-h-16 items-center gap-3.5 border-b border-line py-2">
      <RouteBadge route={arrival.route} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`truncate font-semibold ${gone ? 'line-through' : ''}`}>
          {arrival.headsign ?? arrival.route.longName ?? 'Unknown destination'}
        </span>
        <span className={`text-[13px] font-medium ${TONE_COLOUR[status.tone]}`}>
          {status.label}
        </span>
        {reminder?.label && <span className="text-[13px] font-semibold">{reminder.label}</span>}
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
      {reminder ? (
        <button
          type="button"
          onClick={reminder.onOpen}
          aria-haspopup="dialog"
          aria-label={describeReminder(reminder, arrival)}
          className={`flex size-10 shrink-0 items-center justify-center rounded-full after:absolute after:inset-0 ${
            reminder.label === null ? 'bg-surface' : 'bg-ink text-white'
          }`}
        >
          <BellIcon size={18} filled={reminder.label !== null} />
        </button>
      ) : (
        alignTime && <span className="size-10 shrink-0" />
      )}
    </li>
  );
}

/** The next bus or tram of the timetable, hours or days ahead, for when nothing is coming. */
export function LaterArrival({ next, serverNow }: { next: NextScheduled; serverNow: number }) {
  return (
    <div role="group" aria-label="Next scheduled" className="flex items-center gap-3.5">
      <RouteBadge route={next.route} tone="dark" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-semibold">
          {next.headsign ?? next.route.longName ?? 'Unknown destination'}
        </span>
        <span className="text-[13px] font-medium text-muted">Next scheduled</span>
      </div>
      <div className="flex shrink-0 flex-col items-end">
        <span className="font-display text-lg leading-tight font-bold tabular-nums">
          {formatClock(next.scheduledArrival)}
        </span>
        <span className="text-xs text-muted">{formatDay(next.scheduledArrival, serverNow)}</span>
      </div>
    </div>
  );
}
