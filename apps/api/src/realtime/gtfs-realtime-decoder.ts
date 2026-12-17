import { transit_realtime } from 'gtfs-realtime-bindings';

/**
 * Decodes a GTFS-Realtime TripUpdates feed (protocol buffer) into plain objects
 * that only keep what the API needs to compute arrivals.
 * Reference: https://gtfs.org/documentation/realtime/reference/
 */

type TripRelationship = keyof typeof transit_realtime.TripDescriptor.ScheduleRelationship;
type StopRelationship =
  keyof typeof transit_realtime.TripUpdate.StopTimeUpdate.ScheduleRelationship;

/** Arrival or departure prediction at one stop. */
export interface RealtimeStopTimeEvent {
  /** Seconds late (positive) or early (negative) compared with the timetable. */
  delay: number | null;
  /** Predicted time, in seconds since the Unix epoch. */
  time: number | null;
}

export interface RealtimeStopTimeUpdate {
  stopSequence: number | null;
  stopId: string | null;
  arrival: RealtimeStopTimeEvent | null;
  departure: RealtimeStopTimeEvent | null;
  scheduleRelationship: StopRelationship;
}

export interface RealtimeTripUpdate {
  tripId: string;
  routeId: string | null;
  /** Service date in GTFS format (YYYYMMDD). */
  startDate: string | null;
  scheduleRelationship: TripRelationship;
  /** Delay that applies to the whole trip, when the feed gives one. */
  delay: number | null;
  /** When this prediction was made, in seconds since the Unix epoch. */
  timestamp: number | null;
  stopTimeUpdates: RealtimeStopTimeUpdate[];
}

export interface RealtimeFeed {
  /** When the feed was generated, in seconds since the Unix epoch. */
  timestamp: number;
  tripUpdates: RealtimeTripUpdate[];
}

export class GtfsRealtimeDecodeError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'GtfsRealtimeDecodeError';
  }
}

/** protobufjs returns uint64 fields (timestamps) as `Long` objects. */
type Uint64 = number | { toNumber(): number };

/**
 * Returns a field only when the feed actually sent it. Decoded messages inherit
 * proto2 defaults (0, '') from their prototype, which would turn "no prediction"
 * into "delay of 0 seconds".
 */
function present<T extends object, K extends keyof T>(
  message: T,
  field: K,
): NonNullable<T[K]> | null {
  const value = message[field];
  return Object.hasOwn(message, field) && value != null ? value : null;
}

function toNumber(value: Uint64 | null): number | null {
  if (value === null) {
    return null;
  }
  return typeof value === 'number' ? value : value.toNumber();
}

function decodeEvent(
  event: transit_realtime.TripUpdate.IStopTimeEvent | null,
): RealtimeStopTimeEvent | null {
  if (!event) {
    return null;
  }
  const delay = present(event, 'delay');
  const time = toNumber(present(event, 'time'));
  return delay === null && time === null ? null : { delay, time };
}

function decodeStopTimeUpdate(
  update: transit_realtime.TripUpdate.IStopTimeUpdate,
): RealtimeStopTimeUpdate {
  const { ScheduleRelationship } = transit_realtime.TripUpdate.StopTimeUpdate;
  const relationship = present(update, 'scheduleRelationship') ?? ScheduleRelationship.SCHEDULED;
  return {
    stopSequence: present(update, 'stopSequence'),
    stopId: present(update, 'stopId') || null,
    arrival: decodeEvent(present(update, 'arrival')),
    departure: decodeEvent(present(update, 'departure')),
    scheduleRelationship: ScheduleRelationship[relationship] as StopRelationship,
  };
}

function decodeTripUpdate(update: transit_realtime.ITripUpdate): RealtimeTripUpdate | null {
  const { trip } = update;
  // Without a trip_id the update cannot be matched against the static timetable.
  const tripId = present(trip, 'tripId');
  if (!tripId) {
    return null;
  }
  const { ScheduleRelationship } = transit_realtime.TripDescriptor;
  const relationship = present(trip, 'scheduleRelationship') ?? ScheduleRelationship.SCHEDULED;
  return {
    tripId,
    routeId: present(trip, 'routeId') || null,
    startDate: present(trip, 'startDate') || null,
    scheduleRelationship: ScheduleRelationship[relationship] as TripRelationship,
    delay: present(update, 'delay'),
    timestamp: toNumber(present(update, 'timestamp')),
    stopTimeUpdates: (update.stopTimeUpdate ?? []).map(decodeStopTimeUpdate),
  };
}

/** Decodes a TripUpdates feed. Entities that are not trip updates are ignored. */
export function decodeTripUpdatesFeed(buffer: Uint8Array): RealtimeFeed {
  let message: transit_realtime.FeedMessage;
  try {
    message = transit_realtime.FeedMessage.decode(buffer);
  } catch (error) {
    throw new GtfsRealtimeDecodeError('Invalid GTFS-Realtime feed', { cause: error });
  }

  const timestamp = toNumber(present(message.header, 'timestamp'));
  if (timestamp === null) {
    throw new GtfsRealtimeDecodeError('Feed header has no timestamp');
  }

  const tripUpdates: RealtimeTripUpdate[] = [];
  for (const entity of message.entity) {
    // Deleted entities only matter for incremental feeds; the NTA feed is a full dataset.
    const rawTripUpdate = present(entity, 'tripUpdate');
    if (entity.isDeleted || !rawTripUpdate) {
      continue;
    }
    const tripUpdate = decodeTripUpdate(rawTripUpdate);
    if (tripUpdate) {
      tripUpdates.push(tripUpdate);
    }
  }

  return { timestamp, tripUpdates };
}
