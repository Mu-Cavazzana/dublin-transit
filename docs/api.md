# API

The API needs no key and has no accounts. In development it runs at `http://localhost:3000`. In your
own copy with Docker, it is at `/api` in the address of the web app, such as
`http://localhost/api/stops`: see [self-hosting.md](self-hosting.md).

| Endpoint                                          | What it does                                     |
| ------------------------------------------------- | ------------------------------------------------ |
| [`GET /stops`](#get-stops)                        | Lists stops, by search or by map area            |
| [`GET /stops/:id/arrivals`](#get-stopsidarrivals) | Lists the next arrivals at a stop                |
| [`POST /alerts`](#post-alerts)                    | Asks for a notification when it is time to leave |
| [`GET /alerts/:id`](#get-alertsid)                | Says when to leave, by the live times of now     |
| [`DELETE /alerts/:id`](#delete-alertsid)          | Cancels it                                       |
| [`GET /alerts/key`](#get-alertskey)               | Gives the key that browsers need to subscribe    |
| [`GET /health`](#get-health)                      | Says whether everything works                    |

Answers are JSON, and dates are ISO 8601 text in UTC. The TypeScript types, with a note on each
field, are in [`packages/contract`](../packages/contract/index.d.ts).

## GET /stops

Lists stops, either for a search or for an area of the map.

| Parameter | Description                                                                               |
| --------- | ----------------------------------------------------------------------------------------- |
| `q`       | A stop number, or at least 2 characters of a name. Case and accents do not matter.        |
| `bbox`    | An area of the map: `minLon,minLat,maxLon,maxLat`.                                        |
| `limit`   | How many stops to return. Search: default 10, at most 50. Area: default 200, at most 500. |

Pass either `q` or `bbox`, not both.

```bash
# "dun laoghaire" also finds "Dún Laoghaire"
curl "http://localhost:3000/stops?q=westmoreland"

curl "http://localhost:3000/stops?bbox=-6.265,53.344,-6.255,53.350"
```

```json
{
  "stops": [
    {
      "id": "8220DB000319",
      "code": "319",
      "name": "Westmoreland Street",
      "lat": 53.34622,
      "lon": -6.25929,
      "isStation": false,
      "luas": null
    }
  ],
  "truncated": false
}
```

- A search lists an exact stop number first, then names that start with the query, then names
  that contain it. A map area lists the stops closest to its centre first.
- `truncated` is `true` when there are more stops than `limit`.
- Platforms that belong to a station are left out: the station is listed instead. The number of a
  platform finds its station.
- A Luas stop is listed once, as a station, with its code and line in
  `"luas": { "code": "RAN", "line": "green" }`.

## GET /stops/:id/arrivals

Lists the next arrivals at a stop: the timetable, adjusted with realtime predictions.

| Parameter | Description                                                                              |
| --------- | ---------------------------------------------------------------------------------------- |
| `id`      | A GTFS `stop_id`, as in `GET /stops`. A station lists the arrivals of all its platforms. |
| `limit`   | How many arrivals to return: default 10, at most 200.                                    |

```bash
curl "http://localhost:3000/stops/8220DB000319/arrivals?limit=5"
```

```json
{
  "stop": {
    "id": "8220DB000319",
    "code": "319",
    "name": "Westmoreland Street",
    "lat": 53.34622,
    "lon": -6.25929,
    "isStation": false
  },
  "luas": null,
  "generatedAt": "2026-12-17T10:00:00.000Z",
  "realtimeUpdatedAt": "2026-12-17T09:59:30.000Z",
  "arrivals": [
    {
      "tripId": "5249_1001",
      "route": { "id": "5249_119606", "shortName": "46A", "longName": null, "type": 3 },
      "headsign": "Dun Laoghaire",
      "direction": null,
      "status": "realtime",
      "scheduledArrival": "2026-12-17T10:05:00.000Z",
      "expectedArrival": "2026-12-17T10:07:00.000Z",
      "delaySeconds": 120,
      "minutes": 7,
      "noSignal": null
    }
  ],
  "nextScheduled": null
}
```

Each arrival has a `status`:

| Status      | Meaning                      |
| ----------- | ---------------------------- |
| `realtime`  | There is a live prediction.  |
| `scheduled` | Only the timetable is known. |
| `canceled`  | The trip was canceled.       |
| `skipped`   | The bus will not stop here.  |

`noSignal` is set when a bus should be on its way but has no live times, so nobody knows where it
is. Its `status` is `scheduled`, and it says what the last live time was:

```json
{
  "status": "scheduled",
  "expectedArrival": "2026-12-17T10:05:00.000Z",
  "noSignal": { "lastSeenAt": "2026-12-17T09:50:00.000Z", "delaySeconds": -240 }
}
```

How it works:

- It covers the next two hours, whichever service day the trips belong to: around midnight that
  can be the day before (`24:20:00`) or the day after (`00:20:00`). A late bus stays listed until
  two hours after its scheduled time.
- When nothing is coming in those two hours, `nextScheduled` is the first bus or tram of the
  timetable after them, up to two weeks ahead. Buses that are canceled, will not stop here or have
  no signal do not count as coming. It has the `route`, the `headsign` and the
  `scheduledArrival`, as in `arrivals`:

  ```json
  {
    "route": { "id": "5249_119606", "shortName": "46A", "longName": null, "type": 3 },
    "headsign": "Dun Laoghaire",
    "scheduledArrival": "2026-12-26T09:05:00.000Z"
  }
  ```

- Nobody can board at the last stop of a trip, so its arrivals do not list that trip.
- When the feed has no prediction for the stop itself, the delay of the closest earlier stop on
  the same trip carries forward, as the GTFS-Realtime spec describes. A stop marked `NO_DATA` ends
  that: from there on, the timetable applies.
- When the feed stops giving times for a bus, its last one still counts for three minutes. After
  that, `noSignal` has when it came and how late or early the bus was. Both are `null` for a bus
  that never had a live time and should have left its first stop more than three minutes ago, by
  the timetable. A bus without a signal stays listed for ten minutes after its time.
- The feed has every bus as on time from an hour before its trip starts, and drops it some two
  minutes after the start unless it really left. Without a delay, that does not count as a signal,
  and the bus is `scheduled` until three minutes after the start.
- A bus that passed the stop is not listed, even before its scheduled time: the feed then only has
  its later stops, or its last live time said that it was about to arrive.
- Predictions expire five minutes after the NTA generated them. If the worker stops, the NTA keeps
  sending an old feed or Redis is down, the API falls back to the timetable instead of showing old
  predictions, and `realtimeUpdatedAt` is `null`. No bus has `noSignal` then: it is not about a
  single one.

### Luas stops

At a Luas stop, the id of either platform gives the trams in both directions, from the live Luas
forecast instead of the timetable:

```json
{
  "stop": {
    "id": "8220GA00074",
    "code": "998027",
    "name": "Ranelagh",
    "lat": 53.3264,
    "lon": -6.2562,
    "isStation": true
  },
  "luas": {
    "code": "RAN",
    "line": "green",
    "source": "forecast",
    "message": "Green Line services operating normally"
  },
  "generatedAt": "2026-12-21T18:18:00.000Z",
  "realtimeUpdatedAt": "2026-12-21T18:17:53.000Z",
  "arrivals": [
    {
      "tripId": null,
      "route": {
        "id": "10000_GREEN_g_a",
        "shortName": "Green",
        "longName": "Parnell - Brides Glen",
        "type": 0
      },
      "headsign": "Brides Glen",
      "direction": "outbound",
      "status": "realtime",
      "scheduledArrival": null,
      "expectedArrival": "2026-12-21T18:18:53.000Z",
      "delaySeconds": null,
      "minutes": 0
    }
  ],
  "nextScheduled": null
}
```

- `direction` is `inbound` (towards the city centre) or `outbound`. `message` is the line's
  service message, such as a disruption notice.
- `source` says where the arrivals come from: `forecast`, or `timetable` while the forecast is
  unavailable. An empty list from a `forecast` means the Luas API lists no trams right now. Then
  `nextScheduled` is the next tram of the timetable, which can be less than two hours ahead.
- A forecast gives the time of arrival, not a delay, and names no trip, so `tripId`,
  `scheduledArrival` and `delaySeconds` are `null`.
- Forecasts are cached in Redis for 20 seconds, so riders on the same stop share one call to the
  Luas API.
- If the Luas API fails or takes more than 4 seconds, the stop shows the timetable of both
  platforms, with `direction` and `message` as `null`. The API then waits 30 seconds before asking
  again: for every stop when it could not reach the Luas API, or only for that stop when the Luas
  API answered with an error.

## POST /alerts

Asks for a "time to leave" alert: a notification when it is time to walk to the stop for a bus or a
tram. The server sends it with [Web Push](https://web.dev/articles/push-notifications-overview), so it
arrives with the app closed. The body is JSON, here for a bus:

```json
{
  "stopId": "8220DB000319",
  "tripId": "5249_1001",
  "scheduledArrival": "2026-12-17T10:05:00.000Z",
  "walkMinutes": 5,
  "subscription": {
    "endpoint": "https://fcm.googleapis.com/fcm/send/...",
    "keys": { "p256dh": "...", "auth": "..." }
  }
}
```

| Field              | Description                                                                         |
| ------------------ | ----------------------------------------------------------------------------------- |
| `stopId`           | The stop, as in `GET /stops/:id/arrivals`.                                          |
| `tripId`           | The bus, from its arrival there. For a tram, see below.                             |
| `scheduledArrival` | Also from that arrival: the same trip runs on many days.                            |
| `walkMinutes`      | How long it takes to get to the stop, from 1 to 60.                                 |
| `subscription`     | Where to send the notification: what `PushSubscription.toJSON()` gives in browsers. |

A tram of a live Luas forecast has no `tripId` and no `scheduledArrival`. Send these three instead,
as its arrival has them:

```json
{
  "stopId": "8220GA00074",
  "direction": "outbound",
  "headsign": "Brides Glen",
  "expectedArrival": "2026-12-21T18:25:53.000Z",
  "walkMinutes": 5,
  "subscription": { "...": "as above" }
}
```

The answer is `201`, with the time to leave as known now, and the `id` that reads and cancels the
alert:

```json
{
  "id": "7f1c1f5e-3a0b-4c55-9a55-0f3f6f2f9d10",
  "expectedArrival": "2026-12-17T10:07:00.000Z",
  "leaveAt": "2026-12-17T10:02:00.000Z"
}
```

How it works:

- The time to leave is the expected arrival minus the walk. The server works it out again every 30
  seconds and sends the notification up to 30 seconds early rather than late. If the live times
  stop, it keeps the last known delay.
- If the bus is canceled, or will not stop there, the notification says so at once.
- An alert is for one bus or tram on one day, and is deleted as soon as it is sent. Asking again for
  the same one replaces the alert, for example to change `walkMinutes`.
- Each device can have 5 alerts, for buses due in the next two hours and trams in the live forecast.
- The server sends notifications only to the push services of the known browsers: Chrome, Edge,
  Firefox, Safari and the ones made from them. Otherwise anyone could use it to call other sites.
- If the push service is down, the server tries again every 30 seconds until the bus or tram
  is gone.

Trams work a little differently, because a Luas forecast does not name them:

- The server follows a tram by its time. In each new forecast it is the one in the same direction,
  to the same destination, whose time is the closest to the last one, and at most 3 minutes away.
- A forecast can leave a tram out for a while. Until it is back, and while the Luas API is down, the
  last known time applies. A forecast does not say that a tram is canceled either, so the
  notification comes at that time.
- All the alerts for one stop share one call to the Luas API every 30 seconds. Without alerts there
  is none.
- While `GET /stops/:id/arrivals` has the trams of the timetable (`"source": "timetable"`), they
  cannot have an alert.

The service worker of the page receives this, encrypted on the way:

```json
{
  "type": "leave",
  "alertId": "7f1c1f5e-3a0b-4c55-9a55-0f3f6f2f9d10",
  "stop": { "id": "8220DB000319", "name": "Westmoreland Street" },
  "route": "46A",
  "headsign": "Dun Laoghaire",
  "expectedArrival": "2026-12-17T10:07:00.000Z"
}
```

`type` is `leave`, `canceled` or `skipped`. Trams only have `leave`, and their `route` is the name of
the line, such as `Green Line`.

## GET /alerts/:id

Says when to leave by the live times of now, with the same fields as the answer to `POST /alerts`.
A page needs it to tell the tram of an alert from the others, as their times change. The answer is
`404` once the alert is over: sent, canceled or replaced.

## DELETE /alerts/:id

Cancels an alert. The answer is `204` with no body, also when the alert is already over.

## GET /alerts/key

Gives the `applicationServerKey` that `PushManager.subscribe()` needs:

```json
{
  "publicKey": "BAePo8Ge_Jkg4MB1Te6qoMUD7qCa5nk_5hEcUZcVbAkY-7kxtTAApKevoAGJcELKeHjMXqADYZvXnyuHISFIkBE"
}
```

The key is made on the first request and stays the same. Only a server that lost its database has a
new one, and then browsers have to subscribe again.

## GET /health

Says whether the API works and whether its data is recent:

```json
{
  "status": "degraded",
  "info": {
    "database": { "status": "up", "responseTime": 3 },
    "redis": { "status": "up", "responseTime": 2 },
    "timetable": {
      "status": "degraded",
      "message": "The last check for a new timetable was at 2026-12-19T04:30:12.000Z",
      "responseTime": 5
    },
    "realtime": { "status": "up", "updatedAt": "2026-12-22T09:59:30.000Z", "responseTime": 2 }
  }
}
```

| `status`   | HTTP  | Meaning                                                                           |
| ---------- | ----- | --------------------------------------------------------------------------------- |
| `ok`       | `200` | Everything works.                                                                 |
| `degraded` | `200` | The API works with old data. The `message` of `timetable` or `realtime` says why. |
| `error`    | `503` | PostgreSQL or Redis does not respond. `error` says which one.                     |

- `timetable` warns when nothing was imported yet, when the last check for a new timetable is more
  than two days old, or when the source had nothing new for more than 30 days. While it is `up`, it
  has the dates of the import (`importedAt`) and of the last check (`checkedAt`).
- `realtime` warns when there are no live bus times from the last five minutes. Without
  `NTA_API_KEY` they are off on purpose, so it stays `up`.
- The answer also has a `details` field, with `info` and `error` together.

## Errors

Except for `/health`, errors have a `message` that says what is wrong:

```json
{
  "message": "limit must be between 1 and 200",
  "error": "Bad Request",
  "statusCode": 400
}
```

| Status | When                                                                                                |
| ------ | --------------------------------------------------------------------------------------------------- |
| `400`  | A parameter or a field is missing, repeated or not valid.                                           |
| `404`  | The stop or the bus is not in the timetable, the tram is not in the forecast, or the alert is over. |
| `409`  | An alert makes no sense now: the bus was canceled, it is too late, or the device has 5 already.     |
| `429`  | Too many requests: see the limit below.                                                             |
| `503`  | An alert for a tram, while the Luas API is down.                                                    |

## Request limit

Each visitor can make 300 requests per minute, over all the endpoints. A visitor is an IPv4
address, or an IPv6 network (`/56`), which is what a home gets. The API answers `429` to the rest,
and `Retry-After` says how many seconds to wait. The
[`RateLimit` header](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/) of
every answer says how many requests are left. To change the limit, see
[self-hosting.md](self-hosting.md#limits-and-security).

## Calling it from a browser

Browsers can call the API only from the origins in `WEB_ORIGIN`, which is `http://localhost:3001`
by default. See the [settings](self-hosting.md#settings).
