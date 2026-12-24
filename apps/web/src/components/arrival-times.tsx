import { type Arrival, arrivalKey, type NextScheduled } from '@/lib/api';
import { hasNoSignal } from '@/lib/arrivals';
import {
  CLOCK_SECONDS,
  describeStatus,
  explainNoSignal,
  formatClock,
  formatCountdown,
  formatDay,
  formatDue,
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
        <ReminderBar reminder={reminder} arrival={arrival} className="border-white/20" />
      )}
    </section>
  );
}

/** The button of a reminder, along the bottom of a card. */
function ReminderBar({
  reminder,
  arrival,
  className,
}: {
  reminder: Reminder;
  arrival: Arrival;
  className: string;
}) {
  return (
    <button
      type="button"
      onClick={reminder.onOpen}
      aria-haspopup="dialog"
      aria-label={describeReminder(reminder, arrival)}
      className={`flex min-h-12 items-center gap-2.5 border-t px-4 text-[15px] font-semibold ${className}`}
    >
      <BellIcon size={18} filled={reminder.label !== null} />
      {reminder.label ?? 'Remind me when to leave'}
      <ChevronIcon size={16} className="ml-auto opacity-80" />
    </button>
  );
}

/**
 * The buses that should come before the next one, but have no live signal: what is known about
 * them, without a countdown that would only be a guess.
 */
export function NoSignalBox({
  arrivals,
  serverNow,
  reminderOf,
}: {
  arrivals: Arrival[];
  serverNow: number;
  reminderOf: (arrival: Arrival) => Reminder | undefined;
}) {
  return (
    <section aria-label="No live signal" className="rounded-2xl border-2 border-ink">
      <ul className="flex flex-col divide-y divide-line">
        {arrivals.map((arrival) => {
          const { expectedArrival } = arrival;
          const due = formatDue((Date.parse(expectedArrival) - serverNow) / 1000, expectedArrival);
          const { known, doubt } = explainNoSignal(arrival, serverNow);
          const reminder = reminderOf(arrival);
          return (
            <li key={arrivalKey(arrival)} className="flex flex-col">
              <div className="flex flex-col gap-2.5 px-3.5 py-3">
                <div className="flex items-center gap-3.5">
                  <RouteBadge route={arrival.route} />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate font-semibold">{destinationOf(arrival)}</span>
                    <span className="text-[13px] font-semibold text-danger">No live signal</span>
                  </div>
                  <ArrivalTime {...due} />
                </div>
                <p className="text-sm">
                  {known} {doubt && <strong className="font-semibold">{doubt}</strong>}
                </p>
              </div>
              {reminder && (
                <ReminderBar reminder={reminder} arrival={arrival} className="border-line" />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const destinationOf = ({ headsign, route }: Pick<Arrival, 'headsign' | 'route'>) =>
  headsign ?? route.longName ?? 'Unknown destination';

/** The time of an arrival at the end of its row, with its unit or a note under it. */
function ArrivalTime({ value, unit }: { value: string; unit: string }) {
  return (
    <div className="flex shrink-0 flex-col items-end">
      <span className="font-display text-lg leading-tight font-bold tabular-nums">{value}</span>
      {unit && <span className="text-xs text-muted">{unit}</span>}
    </div>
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
  const time = gone
    ? { value: '–', unit: formatClock(arrival.scheduledArrival ?? arrival.expectedArrival) }
    : hasNoSignal(arrival)
      ? formatDue(seconds, arrival.expectedArrival)
      : formatWhen(seconds, arrival.expectedArrival);
  return (
    <li className="relative flex min-h-16 items-center gap-3.5 border-b border-line py-2">
      <RouteBadge route={arrival.route} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`truncate font-semibold ${gone ? 'line-through' : ''}`}>
          {destinationOf(arrival)}
        </span>
        <span className={`text-[13px] font-medium ${TONE_COLOUR[status.tone]}`}>
          {status.label}
        </span>
        {reminder?.label && <span className="text-[13px] font-semibold">{reminder.label}</span>}
      </div>
      <ArrivalTime {...time} />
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
        <span className="truncate font-semibold">{destinationOf(next)}</span>
        <span className="text-[13px] font-medium text-muted">Next scheduled</span>
      </div>
      <ArrivalTime
        value={formatClock(next.scheduledArrival)}
        unit={formatDay(next.scheduledArrival, serverNow)}
      />
    </div>
  );
}
