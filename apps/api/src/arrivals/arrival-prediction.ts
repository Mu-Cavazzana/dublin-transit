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

/**
 * Predicts when a trip reaches a stop:
 * - a canceled trip or a skipped stop keeps the scheduled time and says so;
 * - an update for this stop gives its time or delay;
 * - otherwise the delay of the closest earlier stop carries forward;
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

  const updates = tripUpdate.stopTimeUpdates;
  const own = updates.find((update) => matchesStop(update, stop));
  if (own?.scheduleRelationship === 'SKIPPED') {
    return { ...scheduled, status: 'skipped' };
  }

  // The NTA feed sends stop_sequence; without it, only an exact stop match is safe.
  const earlier = updates
    .filter((update) => update.stopSequence !== null && update.stopSequence < stop.stopSequence)
    .filter((update) => update.scheduleRelationship === 'SCHEDULED')
    .sort((a, b) => (b.stopSequence ?? 0) - (a.stopSequence ?? 0));

  let delay: number | null = null;
  if (own && own.scheduleRelationship === 'SCHEDULED') {
    delay = delayFrom(own, stop.scheduledTime);
  }
  if (delay === null && own?.scheduleRelationship !== 'NO_DATA') {
    for (const update of earlier) {
      // The earlier stop's own scheduled time is unknown here, so only a relative delay carries.
      const carried = update.arrival?.delay ?? update.departure?.delay ?? null;
      if (carried !== null) {
        delay = carried;
        break;
      }
    }
    delay ??= tripUpdate.delay;
  }

  return delay === null
    ? scheduled
    : { status: 'realtime', expectedTime: stop.scheduledTime + delay, delay };
}
