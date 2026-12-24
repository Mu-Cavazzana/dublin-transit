import type { RealtimeTripUpdate } from '../realtime/gtfs-realtime-decoder';
import type { LastPrediction } from '../realtime/realtime-cache.service';
import { type ArrivalPrediction, predictArrival, type ScheduledStop } from './arrival-prediction';

/** For how long the last live time of a bus still counts after the feed stops giving one. */
export const SIGNAL_GRACE_SECONDS = 3 * 60;
/** For how long a bus without a signal stays listed after its time: it may only be late. */
export const NO_SIGNAL_LISTED_SECONDS = 10 * 60;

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
 * What is known about a bus that the feed has no time for at this stop, or null when it already
 * passed. `last` is its last prediction, and `isUnderway` says that it should be on its way by now.
 */
export function withoutLiveTime(
  stop: ScheduledStop,
  last: LastPrediction | null,
  isUnderway: boolean,
  now: number,
): KnownArrival | null {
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
    if (now - last.seenAt <= SIGNAL_GRACE_SECONDS) {
      return { ...prediction, noSignal: null };
    }
    if (isUnderway) {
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
