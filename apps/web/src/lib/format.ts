import type { Arrival, LuasDirection, LuasLine } from './api';

/** Under this many seconds away, an arrival shows as "Due". */
export const DUE_SECONDS = 60;

/** Minutes and seconds left, such as "3:07". Never negative. */
export function formatCountdown(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** From this many seconds away, an arrival shows its clock time instead of a countdown. */
export const CLOCK_SECONDS = 60 * 60;

/**
 * When an arrival is due: "Due" when it is about to arrive, whole minutes within the hour,
 * and the clock time after that.
 */
export function formatWhen(seconds: number, expectedIso: string): { value: string; unit: string } {
  if (seconds < DUE_SECONDS) {
    return { value: 'Due', unit: '' };
  }
  if (seconds >= CLOCK_SECONDS) {
    return { value: formatClock(expectedIso), unit: '' };
  }
  return { value: String(Math.floor(seconds / 60)), unit: 'min' };
}

/** A clock time in Dublin, such as "22:59". */
export function formatClock(iso: string): string {
  return new Intl.DateTimeFormat('en-IE', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Europe/Dublin',
  }).format(new Date(iso));
}

/** The day an instant falls on in Dublin, as the epoch milliseconds of that date in UTC. */
function dublinDay(time: number): number {
  const parts = new Intl.DateTimeFormat('en-IE', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    timeZone: 'Europe/Dublin',
  }).formatToParts(time);
  const valueOf = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(valueOf('year'), valueOf('month') - 1, valueOf('day'));
}

/** The day of an arrival in Dublin: "Today", "Tomorrow" or "Sat 26 Dec". `now` is in ms. */
export function formatDay(iso: string, now: number): string {
  const day = dublinDay(Date.parse(iso));
  const daysAhead = (day - dublinDay(now)) / 86_400_000;
  if (daysAhead === 0) return 'Today';
  if (daysAhead === 1) return 'Tomorrow';
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-IE', { ...options, timeZone: 'UTC' }).format(day);
  return `${part({ weekday: 'short' })} ${part({ day: 'numeric', month: 'short' })}`;
}

/** What an alert waits for: "Leave at 22:47", then "Time to leave". Both in epoch milliseconds. */
export function formatLeave(leaveAt: number, now: number): string {
  return leaveAt > now
    ? `Leave at ${formatClock(new Date(leaveAt).toISOString())}`
    : 'Time to leave';
}

export type StatusTone = 'live' | 'scheduled' | 'problem';

/**
 * What a rider needs to know about an arrival, in a few words. `stale` means that the last
 * refresh failed, so a prediction is only the last one known.
 */
export function describeStatus(
  arrival: Arrival,
  stale = false,
): { label: string; tone: StatusTone } {
  switch (arrival.status) {
    case 'canceled':
      return { label: 'Cancelled', tone: 'problem' };
    case 'skipped':
      return { label: 'Not stopping here', tone: 'problem' };
    case 'scheduled':
      return { label: 'Scheduled', tone: 'scheduled' };
    case 'realtime': {
      const source = stale ? 'Last known' : 'Live';
      const tone = stale ? 'scheduled' : 'live';
      // A live Luas forecast gives the time of arrival, not a delay.
      if (arrival.delaySeconds === null) {
        return { label: source, tone };
      }
      const minutes = Math.round(arrival.delaySeconds / 60);
      if (minutes === 0) {
        return { label: `${source} · on time`, tone };
      }
      const late = minutes > 0;
      return { label: `${source} · ${Math.abs(minutes)} min ${late ? 'late' : 'early'}`, tone };
    }
  }
}

/** "12 s ago", "3 min ago", "5 h ago", "2 days ago". */
export function formatAge(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  if (whole < 60) return `${whole} s ago`;
  const minutes = Math.floor(whole / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.floor(hours / 24)} days ago`;
}

export const LUAS_LINE_NAMES: Record<LuasLine, string> = { red: 'Red', green: 'Green' };

/** What kind of stop this is: "Luas · Green line", "Station", "Stop 319" or "Stop". */
export function stopKind(stop: {
  code: string | null;
  isStation: boolean;
  luas: { line: LuasLine } | null;
}): string {
  if (stop.luas) return `Luas · ${LUAS_LINE_NAMES[stop.luas.line]} line`;
  if (stop.isStation) return 'Station';
  return stop.code ? `Stop ${stop.code}` : 'Stop';
}

/** Headings for the two directions of a Luas stop. */
export const DIRECTION_NAMES: Record<LuasDirection, { title: string; detail: string }> = {
  inbound: { title: 'Inbound', detail: 'Towards the city centre' },
  outbound: { title: 'Outbound', detail: 'Away from the city centre' },
};

/** True for the everyday "services operating normally" message, which needs no attention. */
export function isNormalService(message: string): boolean {
  return /operating normally/i.test(message);
}
