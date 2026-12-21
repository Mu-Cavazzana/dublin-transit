# Dublin Transit

[![CI](https://github.com/Mu-Cavazzana/dublin-transit/actions/workflows/ci.yml/badge.svg)](https://github.com/Mu-Cavazzana/dublin-transit/actions/workflows/ci.yml)

A real-time dashboard for Dublin Bus and Luas arrivals. Search a stop, see the next
departures counting down, save your favourite stops and get a "time to leave" alert.

> **Status:** work in progress. Milestones v0.1 to v0.4 (Luas) are done; v1.0 is next.
> Target for v1.0 is **17 January 2027**.

## Free and open source

Dublin Transit is meant to cost nothing to run or use:

- Anyone can run their own copy with Docker Compose and a free NTA API key.
- The public instance runs on a free cloud tier, so the project has no hosting bill.
- The NTA API key stays on the server. Apps and browsers only talk to this API, so users
  never need a key of their own.

## Scope of v1.0

| Area     | What it does                                                                                               |
| -------- | ---------------------------------------------------------------------------------------------------------- |
| Data     | Imports the static GTFS timetable (stops, routes, trips, stop times) into PostgreSQL.                      |
| Realtime | A worker polls the NTA GTFS-Realtime feed every minute and caches trip updates in Redis.                   |
| API      | `GET /stops/:id/arrivals` merges the timetable with realtime delays to return the next arrivals.           |
| Luas     | Next trams per Luas stop from the Luas real-time forecasting API.                                          |
| Web app  | Next.js PWA with stop search, a map, favourites, a live countdown and a "time to leave" reminder.          |
| Delivery | Docker Compose setup anyone can self-host, GitHub Actions CI, end-to-end tests and a free public instance. |

### Out of scope for v1.0

- Journey planning (A to B routes) and fares.
- Irish Rail (DART and commuter trains).
- User accounts: favourites are stored on the device.

## Roadmap

Each milestone is a set of small
pull requests and ends with a working, tested slice of the app. A milestone is done when its
pull requests are merged and CI is green.

- [x] **v0.1 Foundation:** repository, Docker Compose, NestJS base, CI, static GTFS importer.
- [x] **v0.2 Realtime arrivals:** GTFS-Realtime worker with a Redis cache and
      `GET /stops/:id/arrivals`, with unit tests.
- [x] **v0.3 Web app:** Next.js frontend with stop search, map, favourites and a live countdown.
- [x] **v0.4 Luas:** next trams per Luas stop from the Luas real-time forecasting API.
- [ ] **v1.0 Release:** "time to leave" alert, installable PWA, Playwright tests, a self-hosting
      guide and a free public instance.

## Tech stack

- **Backend:** TypeScript, NestJS, Prisma, PostgreSQL, Redis
- **Frontend:** Next.js, React, Tailwind CSS, MapLibre GL JS, Vitest and Testing Library
- **Tooling:** Docker Compose, Jest, ESLint, Prettier, GitHub Actions; Playwright _(v1.0)_
- **Hosting:** self-hosted with Docker Compose; public instance on the Oracle Cloud Always Free tier _(v1.0)_

## Data sources

- **Static GTFS** published by Transport for Ireland, the timetable that matches the realtime feed:
  `https://www.transportforireland.ie/transitData/Data/GTFS_Realtime.zip`
- **GTFS-Realtime** from the National Transport Authority (NTA). Needs a free API key from
  [developer.nationaltransport.ie](https://developer.nationaltransport.ie).
- **Luas stops and forecasts** from the
  [Luas Forecasting API](https://data.gov.ie/en_GB/dataset/luas-forecasting-api)
  (`https://luasforecasts.rpa.ie/xml/get.ashx`), under CC BY 4.0. Free, with no key.
- **Map tiles** from [OpenFreeMap](https://openfreemap.org), built from
  [OpenStreetMap](https://www.openstreetmap.org/copyright) data. Free, with no key or sign-up.

## Project structure

```text
.
├── apps/
│   ├── api/                 # NestJS API
│   │   ├── prisma/          # Prisma schema and migrations
│   │   ├── src/
│   │   │   ├── arrivals/    # GET /stops/:id/arrivals (timetable + realtime)
│   │   │   ├── common/      # Checks shared by the endpoints
│   │   │   ├── config/      # Environment validation
│   │   │   ├── gtfs/        # Static GTFS importer (zip streaming, parsers, CLI)
│   │   │   ├── health/      # GET /health (PostgreSQL and Redis checks)
│   │   │   ├── luas/        # Luas API client, stops, GTFS platforms and live forecasts
│   │   │   ├── prisma/      # PrismaService
│   │   │   ├── realtime/    # GTFS-Realtime decoder, NTA client and polling worker
│   │   │   ├── redis/       # Shared Redis client
│   │   │   └── stops/       # GET /stops (search by name or code, stops on the map)
│   │   └── test/            # End-to-end tests and GTFS fixtures
│   └── web/                 # Next.js web app
│       └── src/
│           ├── app/         # Pages (App Router)
│           ├── components/  # UI components, with their tests
│           ├── hooks/       # Live data: arrivals, stops on the map, location, favourites
│           └── lib/         # API client, formatting, distances and saved stops
├── packages/
│   └── contract/            # Types of the API's answers, shared by the API and the web app
├── docker-compose.yml       # PostgreSQL and Redis for local development
└── .env.example             # Template for the local .env file
```

## Getting started

### Requirements

- Node.js 24 (see `.nvmrc`)
- Docker with Docker Compose

### Setup

```bash
# 1. Create your local environment file and add your NTA API key to it
cp .env.example .env

# 2. Start PostgreSQL and Redis
docker compose up -d

# 3. Install dependencies (also generates the Prisma client)
npm install

# 4. Apply database migrations
npm run prisma:migrate -w apps/api

# 5. Start the API in watch mode
npm run start:dev -w apps/api
```

Check that everything is running:

```bash
curl http://localhost:3000/health
```

Then start the web app in another terminal and open http://localhost:3001:

```bash
npm run dev -w apps/web
```

The home page is a map of Dublin with the stops on screen listed below it. Tap a stop to see
its next arrivals, use **Nearby** to jump to where you are, or search a stop by name or number.
Each stop has its own page with a live countdown that refreshes every 30 seconds. Without a
connection, the last known times stay on the page marked **Offline**, and they refresh as soon as
the connection is back.

Luas stops show on the map in their line's colour, red or green. A Luas stop's page lists the
trams in each direction, inbound and outbound, with the line's service message on top.

Tap **Save** on a stop to add it to **Saved** on the home page, with its next bus. Saved stops
are kept in the browser's local storage, so they stay on that device and need no account.

The web app calls the API at `http://localhost:3000`. To use another server, set
`NEXT_PUBLIC_API_URL` in `apps/web/.env.local`, and add the web app's address to `WEB_ORIGIN`
in the API's `.env`.

### Importing the static timetable

The importer loads stops, routes, trips, stop times and service calendars from a GTFS zip
into PostgreSQL. It streams each file straight from the zip into the database with `COPY`, so it
never loads a whole file, such as the multi-million-row `stop_times.txt`, into memory.

```bash
# Download the latest feed from Transport for Ireland, then import it
npm run gtfs:import -w apps/api

# Or import a zip you already have
npm run gtfs:import -w apps/api -- path/to/GTFS_Realtime.zip
```

If the Transport for Ireland download answers `403 Forbidden` (it can also fail in a browser,
for example outside Ireland), download the latest copy of the same feed from
[Transitland](https://www.transit.land/feeds/f-transport~for~ireland~realtime~operators) and
import that zip instead. Use a recent version: the realtime feed only matches the timetable
that is currently in use.

Downloading from Transitland needs an account on a plan that includes feed downloads. The free
Explorer plan does not; the no-cost Hobbyist/Academic plan (for non-commercial projects, by
application) and the paid plans do. See
[Transitland plans and pricing](https://www.transit.land/plans-pricing/).

The feed covers all of Ireland. By default the importer keeps the operators in Dublin: Dublin
Bus, Go-Ahead Ireland and Luas, with the stops they serve. To change that, set `GTFS_OPERATORS`
in `.env` to a list of names, or parts of names, separated by commas. Leave it empty to import
every operator, about 10 million stop times.

A test feed with 3 million stop times took about half a minute.

How it behaves:

- It loads the new timetable into separate tables, in the `gtfs_staging` schema, and swaps them
  with the current ones at the end, all at once. The API keeps answering during the import, and
  if the import fails, the current timetable stays.
- Rows that are invalid, repeated or point to something that is not in the feed are skipped,
  counted and logged. If that happens to more than 1% of a file (and more than 10 rows), the file
  is damaged and the import stops.
- Only one import runs at a time.
- Every run is recorded in the `gtfs_imports` table with its status and row counts.
- Nobody can board at the last stop of a trip, so its arrivals do not list that trip.
- GTFS times past midnight (such as `25:10:00`) are stored as seconds after the start of
  the service day.
- At the end it updates the Luas stops (see below). If the Luas API is down, it keeps the Luas
  stops it already has.

### Luas stops

The GTFS lists each Luas stop as two platforms, one per direction, while the Luas forecasting
API names each stop by a short code, such as `RAN` for Ranelagh. The Luas import downloads the
Luas stop list and links each GTFS tram platform to its Luas stop: the one of the same line
with the same name, or else the closest one within 250 metres. Search and the map then list
each Luas stop once, and its page shows the trams in both directions.

The GTFS import already runs it. To run it alone, for example after the Luas opens new stops:

```bash
npm run luas:import -w apps/api
```

Platforms or Luas stops it could not link are logged as warnings.

### Realtime arrivals

With `NTA_API_KEY` set in `.env`, the API polls the NTA GTFS-Realtime TripUpdates feed when it
starts and then every minute (`GTFSR_POLL_INTERVAL_SECONDS`), and caches the predictions in
Redis. Without a key the worker stays off and arrivals come from the timetable only.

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
      "minutes": 7
    }
  ]
}
```

How it works:

- The id is a GTFS `stop_id`. For a station, the arrivals of all its platforms are listed.
- It lists up to `limit` arrivals (default 10, at most 50) in the next two hours, whichever
  service day they belong to: around midnight that can be the day before (`24:20:00`) or the day
  after (`00:20:00`). A late bus stays listed until two hours after its scheduled time.
- Each arrival has a `status`: `realtime` (with a predicted delay), `scheduled` (no realtime
  data), `canceled` (the trip was canceled) or `skipped` (the bus will not stop here).
- When the feed has no prediction for the stop itself, the delay of the closest earlier stop
  on the same trip carries forward, as the GTFS-Realtime spec describes. A stop marked
  `NO_DATA` ends that: from there on, the timetable applies.
- Predictions expire five minutes after the NTA generated them, so if the worker stops, or the
  NTA keeps sending an old feed, the API falls back to the timetable instead of showing old
  predictions. It does the same while Redis is down.

### Luas arrivals

At a Luas stop, either platform's id gives the trams in both directions from the live Luas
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
  ]
}
```

- `direction` is `inbound` (towards the city centre) or `outbound`. `message` is the line's
  service message, such as a disruption notice.
- `source` says where the arrivals come from: `forecast`, or `timetable` while the forecast is
  unavailable. An empty list from a `forecast` means the Luas API lists no trams right now.
- A forecast gives the time of arrival, not a delay, and names no trip, so `tripId`,
  `scheduledArrival` and `delaySeconds` are `null`.
- Forecasts are cached in Redis for 20 seconds, so riders on the same stop share one call to
  the Luas API.
- If the Luas API fails or takes more than 4 seconds, the stop shows the timetable of both
  platforms, with `direction` and `message` as `null`. The API then waits 30 seconds before
  asking again: for every stop when it could not reach the Luas API, or only for that stop when
  the Luas API answered with an error.

### Finding stops

`GET /stops` lists stops, either for a search or for an area of the map:

```bash
# By name or stop number, ignoring case and accents ("dun laoghaire" finds "Dún Laoghaire")
curl "http://localhost:3000/stops?q=westmoreland"

# Inside a map area: minLon,minLat,maxLon,maxLat, closest to its centre first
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

A Luas stop is listed once, as a station, with its Luas code and line in
`"luas": { "code": "RAN", "line": "green" }`. Its arrivals cover both platforms.

- A search returns up to `limit` stops (default 10, at most 50): an exact stop number first,
  then names that start with the query, then names that contain it.
- A map area returns up to `limit` stops (default 200, at most 500). `truncated` is `true`
  when more stops are in the area, so the map can ask the user to zoom in.
- Platforms that belong to a station are left out: the station is listed instead, and its
  arrivals include every platform. The number of a platform finds its station.
- Browsers can call the API only from the origins in `WEB_ORIGIN` (default
  `http://localhost:3001`, the web app in development).

### Useful scripts

| Command                           | Description                                    |
| --------------------------------- | ---------------------------------------------- |
| `npm run lint`                    | Lint all workspaces with ESLint                |
| `npm run format`                  | Format the code with Prettier                  |
| `npm run typecheck`               | Type-check all workspaces                      |
| `npm test`                        | Run the unit tests                             |
| `npm run test:e2e -w apps/api`    | Run the API end-to-end tests (needs Docker up) |
| `npm run dev -w apps/web`         | Start the web app on http://localhost:3001     |
| `npm run gtfs:import -w apps/api` | Download and import the static GTFS timetable  |
| `npm run luas:import -w apps/api` | Update the Luas stops and link their platforms |
| `npm run build`                   | Build all workspaces                           |

### End-to-end tests

`npm run test:e2e -w apps/api` needs PostgreSQL and Redis running (`docker compose up -d`). The
tests never touch your imported timetable: they create a separate `dublin_transit_test`
database (your `DATABASE_URL` with `_test` added), apply the migrations to it, and use Redis
database 1. Set `TEST_DATABASE_URL` or `TEST_REDIS_URL` to use other servers; the test
database's name must end with `_test`.

## Security

The NTA API key lives only in your local `.env` file, which is ignored by Git.
Only `.env.example`, with empty values, is committed.

## License

[MIT](LICENSE)
