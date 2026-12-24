/**
 * What the API takes and answers, for the web app. Types only: there is nothing to build or run.
 * Dates are ISO 8601 text in UTC.
 */

export type LuasLine = 'red' | 'green';

/** Inbound is towards the city centre. */
export type LuasDirection = 'inbound' | 'outbound';

/** A stop, wherever the API names one. */
export interface Stop {
  /** GTFS stop_id. */
  id: string;
  /** The number on the stop's sign. */
  code: string | null;
  name: string;
  lat: number;
  lon: number;
  /** A station or a Luas stop: it groups several platforms, and its arrivals include them all. */
  isStation: boolean;
}

/** A stop in the answer to `GET /stops`. */
export interface StopSummary extends Stop {
  /** Set at a Luas stop. */
  luas: { code: string; line: LuasLine } | null;
}

/** The answer to `GET /stops`. */
export interface StopList {
  stops: StopSummary[];
  /** True when more stops matched than the limit allowed. */
  truncated: boolean;
}

export interface ArrivalRoute {
  id: string;
  shortName: string | null;
  longName: string | null;
  /** GTFS route_type: 0 is a tram, 3 is a bus. */
  type: number;
}

/**
 * - `realtime`: there is a live prediction.
 * - `scheduled`: only the timetable is known.
 * - `canceled`: the trip will not run.
 * - `skipped`: the bus will not stop here.
 */
export type ArrivalStatus = 'realtime' | 'scheduled' | 'canceled' | 'skipped';

export interface Arrival {
  /** Null for a live Luas forecast, which does not name the trip. */
  tripId: string | null;
  route: ArrivalRoute;
  headsign: string | null;
  /** Set for a live Luas forecast. */
  direction: LuasDirection | null;
  status: ArrivalStatus;
  /** Null for a live Luas forecast, which has no timetable behind it. */
  scheduledArrival: string | null;
  expectedArrival: string;
  /** Seconds late (positive) or early (negative), or null without realtime data. */
  delaySeconds: number | null;
  /** Whole minutes from `generatedAt` until the expected arrival, 0 when it is over. */
  minutes: number;
  /**
   * Set when a bus should be on its way but has no live times, so nobody knows where it is. Its
   * status is `scheduled`, and its times are the ones of the timetable. Null for every other one.
   */
  noSignal: NoSignal | null;
}

/** What the last live time of a bus said, before it lost its signal. Both null if it had none. */
export interface NoSignal {
  lastSeenAt: string | null;
  /** Seconds late (positive) or early (negative) then. */
  delaySeconds: number | null;
}

/** A bus or tram of the timetable, too far ahead to be in `arrivals`. */
export interface NextScheduled {
  route: ArrivalRoute;
  headsign: string | null;
  scheduledArrival: string;
}

/** The answer to `GET /stops/:id/arrivals`. */
export interface StopArrivals {
  stop: Stop;
  /** Set at a Luas stop. */
  luas: {
    code: string;
    line: LuasLine;
    /** Where the arrivals come from: the timetable while the live forecast is unavailable. */
    source: 'forecast' | 'timetable';
    /** The line's service message, or null when the forecast has none or is unavailable. */
    message: string | null;
  } | null;
  /** When this response was computed. */
  generatedAt: string;
  /** When the realtime feed or Luas forecast used here was generated, or null when there is none. */
  realtimeUpdatedAt: string | null;
  arrivals: Arrival[];
  /**
   * When nothing is coming, the first bus or tram after that, up to two weeks ahead. Null while
   * something is coming, or when the timetable has nothing for that long.
   */
  nextScheduled: NextScheduled | null;
}

/** The answer to `GET /alerts/key`. */
export interface AlertKey {
  /** The `applicationServerKey` that a browser needs to subscribe to notifications. */
  publicKey: string;
}

/** What every `POST /alerts` has: "tell me when to leave for this bus or tram". */
interface AlertRequest {
  /** The stop where the rider asked, as in `GET /stops/:id/arrivals`. */
  stopId: string;
  /** How long the rider takes to get to the stop, from 1 to 60. */
  walkMinutes: number;
  /** Where to send the notification: what `PushSubscription.toJSON()` gives in the browser. */
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
}

/** An alert for a bus, which the timetable names. Both fields come from its arrival. */
export interface NewBusAlert extends AlertRequest {
  tripId: string;
  scheduledArrival: string;
}

/**
 * An alert for a tram of a live Luas forecast, which has no name. The three fields come from its
 * arrival, and the server takes the tram of the forecast that is closest to them.
 */
export interface NewTramAlert extends AlertRequest {
  direction: LuasDirection;
  headsign: string;
  expectedArrival: string;
}

/** The body of `POST /alerts`. */
export type NewAlert = NewBusAlert | NewTramAlert;

/** The answer to `POST /alerts` and to `GET /alerts/:id`. */
export interface Alert {
  /** Reads and cancels the alert. Only the device that asked for it knows this id. */
  id: string;
  /** When the bus or tram arrives, and when to leave for it, as known now: they follow it. */
  expectedArrival: string;
  leaveAt: string;
}

/**
 * The content of a notification, as JSON.
 * - `leave`: it is time to leave.
 * - `canceled`: the trip will not run.
 * - `skipped`: the bus will not stop here.
 *
 * A live Luas forecast never says that a tram is canceled, so trams only have `leave`.
 */
export interface AlertMessage {
  type: 'leave' | 'canceled' | 'skipped';
  /** The id of the alert, which is over now. */
  alertId: string;
  stop: { id: string; name: string };
  /** The name of the route, such as 46A or Green Line. */
  route: string;
  headsign: string | null;
  /** For `canceled` and `skipped`, when the bus was due. */
  expectedArrival: string;
}
