import type { RealtimeStopTimeUpdate, RealtimeTripUpdate } from '../realtime/gtfs-realtime-decoder';

/**
 * Combines a scheduled stop time with the GTFS-Realtime update for its trip.
 * Reference: https://gtfs.org/documentation/realtime/feed-entities/trip-updates/
 */

export type ArrivalStatus = 'scheduled' | 'realtime' | 'canceled' | 'skipped';

export interface ScheduledStop {
  stopSequence: number;
  stopId: string;
  /** Scheduled arrival, in seconds since the Unix epoch. */
  scheduledTime: number;
}

export interface ArrivalPrediction {
  status: ArrivalStatus;
  /** Expected arrival, in seconds since the Unix epoch. */
  expectedTime: number;
  /** Seconds late (positive) or early (negative), or null without realtime data. */
  delay: number | null;
}

function matchesStop(update: RealtimeStopTimeUpdate, stop: ScheduledStop): boolean {
  return update.stopSequence !== null
    ? update.stopSequence === stop.stopSequence
    : update.stopId === stop.stopId;
}

/** Delay or absolute time from an update, preferring the arrival over the departure. */
function delayFrom(update: RealtimeStopTimeUpdate, scheduledTime: number): number | null {
  for (const event of [update.arrival, update.departure]) {
    if (event?.time != null) {
      return event.time - scheduledTime;
    }
    if (event?.delay != null) {
      return event.delay;
    }
  }
  return null;
}

/** The delay a trip brings from its earlier stops, or null when it is not known. */
function carriedDelay(tripUpdate: RealtimeTripUpdate, stop: ScheduledStop): number | null {
  // The NTA feed sends stop_sequence; without it, only an exact stop match is safe.
  const earlier = tripUpdate.stopTimeUpdates
    .filter((update) => update.stopSequence !== null && update.stopSequence < stop.stopSequence)
    .sort((a, b) => (b.stopSequence ?? 0) - (a.stopSequence ?? 0));

  for (const update of earlier) {
    // From a stop with no data on, the delay is unknown.
    if (update.scheduleRelationship === 'NO_DATA') {
      return null;
    }
    // A skipped stop has no delay of its own, so the one before it carries past.
    if (update.scheduleRelationship === 'SCHEDULED') {
      // The earlier stop's own scheduled time is unknown here, so only a relative delay carries.
      const delay = update.departure?.delay ?? update.arrival?.delay ?? null;
      if (delay !== null) {
        return delay;
      }
    }
  }
  return tripUpdate.delay;
}

/**
 * Predicts when a trip reaches a stop:
 * - a canceled trip or a skipped stop keeps the scheduled time and says so;
 * - an update for this stop gives its time or delay;
 * - otherwise the delay of the closest earlier stop carries forward, unless a stop on the way
 *   says there is no data;
 * - otherwise the trip-level delay applies;
 * - otherwise the timetable is all there is.
 */
export function predictArrival(
  stop: ScheduledStop,
  tripUpdate: RealtimeTripUpdate | undefined,
): ArrivalPrediction {
  const scheduled: ArrivalPrediction = {
    status: 'scheduled',
    expectedTime: stop.scheduledTime,
    delay: null,
  };
  if (!tripUpdate) {
    return scheduled;
  }
  if (tripUpdate.scheduleRelationship === 'CANCELED') {
    return { ...scheduled, status: 'canceled' };
  }

  const own = tripUpdate.stopTimeUpdates.find((update) => matchesStop(update, stop));
  if (own?.scheduleRelationship === 'SKIPPED') {
    return { ...scheduled, status: 'skipped' };
  }

  let delay: number | null = null;
  if (own && own.scheduleRelationship === 'SCHEDULED') {
    delay = delayFrom(own, stop.scheduledTime);
  }
  if (delay === null && own?.scheduleRelationship !== 'NO_DATA') {
    delay = carriedDelay(tripUpdate, stop);
  }

  return delay === null
    ? scheduled
    : { status: 'realtime', expectedTime: stop.scheduledTime + delay, delay };
}
