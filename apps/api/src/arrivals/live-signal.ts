import type { RealtimeTripUpdate } from '../realtime/gtfs-realtime-decoder';
import type { LastPrediction } from '../realtime/realtime-cache.service';
import { type ArrivalPrediction, predictArrival, type ScheduledStop } from './arrival-prediction';

/** For how long the last live time of a bus still counts after the feed stops giving one. */
export const SIGNAL_GRACE_SECONDS = 3 * 60;
/** For how long a bus without a signal stays listed after its time: it may only be late. */
export const NO_SIGNAL_LISTED_SECONDS = 10 * 60;
/** Under this, a delay is what the feed says of a bus that it does not follow yet. */
export const NO_DELAY_SECONDS = 60;

/** A prediction that also says when nobody knows where the bus is. */
export interface KnownArrival extends ArrivalPrediction {
  /** What its last live time said, both null when it never had one. */
  noSignal: { lastSeenAt: number | null; delay: number | null } | null;
}

/** True when the feed only has stops after this one: it leaves out the ones that a bus passed. */
function hasOnlyLaterStops({ stopTimeUpdates }: RealtimeTripUpdate, stop: ScheduledStop): boolean {
  return (
    stopTimeUpdates.length > 0 &&
    stopTimeUpdates.every(
      ({ stopSequence }) => stopSequence !== null && stopSequence > stop.stopSequence,
    )
  );
}

/**
 * True for a prediction that only repeats the timetable. The feed has every bus as on time from an
 * hour before its trip starts, and drops it some two minutes after that unless it really left.
 */
export function repeatsTimetable(
  delay: number | null,
  seenAt: number,
  startsAt: number | null,
): boolean {
  return (
    Math.abs(delay ?? 0) < NO_DELAY_SECONDS &&
    startsAt !== null &&
    seenAt <= startsAt + SIGNAL_GRACE_SECONDS
  );
}

/**
 * What is known about a bus that the feed has no time for at this stop, or null when it already
 * passed. `last` is its last prediction, and `startsAt` is when its trip leaves the first stop by
 * the timetable, or null when that is not known.
 */
export function withoutLiveTime(
  stop: ScheduledStop,
  last: LastPrediction | null,
  startsAt: number | null,
  now: number,
): KnownArrival | null {
  const isUnderway =
    stop.scheduledTime <= now || (startsAt !== null && startsAt + SIGNAL_GRACE_SECONDS <= now);
  const scheduled: KnownArrival = {
    status: 'scheduled',
    expectedTime: stop.scheduledTime,
    delay: null,
    noSignal: null,
  };
  if (isUnderway && last && hasOnlyLaterStops(last.update, stop)) {
    return null;
  }

  const prediction = last && predictArrival(stop, last.update);
  if (prediction?.status === 'skipped') {
    return { ...prediction, noSignal: null };
  }
  if (last && prediction?.status === 'realtime') {
    const isLive = !repeatsTimetable(prediction.delay, last.seenAt, startsAt);
    if (now - last.seenAt <= SIGNAL_GRACE_SECONDS) {
      return isLive ? { ...prediction, noSignal: null } : scheduled;
    }
    if (isUnderway && isLive) {
      // Did its last live time still count when it was due?
      const arrived = prediction.expectedTime <= last.seenAt + SIGNAL_GRACE_SECONDS;
      return arrived
        ? null
        : { ...scheduled, noSignal: { lastSeenAt: last.seenAt, delay: prediction.delay } };
    }
  }
  return isUnderway ? { ...scheduled, noSignal: { lastSeenAt: null, delay: null } } : scheduled;
}

/** False when the bus is gone, as far as anybody knows. */
export function isListed({ expectedTime, noSignal }: KnownArrival, now: number): boolean {
  const until = noSignal
    ? expectedTime + Math.max(0, noSignal.delay ?? 0) + NO_SIGNAL_LISTED_SECONDS
    : expectedTime;
  return until >= now;
}
