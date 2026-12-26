# Dublin Transit

[![CI](https://github.com/Mu-Cavazzana/dublin-transit/actions/workflows/ci.yml/badge.svg)](https://github.com/Mu-Cavazzana/dublin-transit/actions/workflows/ci.yml)

A real-time dashboard for Dublin Bus and Luas arrivals. Search a stop, see the next departures
counting down, save your favourite stops, and get a notification when it is time to leave for a
bus or a tram.

![The home page on a computer: the live times of three saved stops, next to a map of the bus and Luas stops in the centre of Dublin](docs/images/home.webp)

<p align="center">
  <img src="docs/images/map.webp" width="23%" alt="The home page on a phone, with the search dragged to the bottom of the screen: the map takes the rest">
  &nbsp;
  <img src="docs/images/stop.webp" width="23%" alt="The page of a bus stop: buttons to see a single line, and the next buses count down, one of them with an alert that says when to leave">
  &nbsp;
  <img src="docs/images/alert.webp" width="23%" alt="Setting an alert for a bus: how long you walk to the stop, and when to leave">
  &nbsp;
  <img src="docs/images/luas.webp" width="23%" alt="The page of a Luas stop: the next trams in each direction">
</p>

There is no public site: you run your own copy with Docker, on your computer or on a server. See
[Self-hosting](docs/self-hosting.md).

## What it does

- **Map and search:** find a stop on the map, near you, or by its name or number. On a phone, drag
  the search down to see more of the map. The app opens where you left it.
- **Live arrivals:** the next buses and trams, with a countdown that refreshes every 30 seconds.
  When a bus loses its live signal, it says so, with how late or early the bus was. Without live
  data it shows the timetable, and when nothing is coming, the day and time of the next one. At a
  busy stop you can choose to see a single line.
- **Luas:** the trams in each direction, with the line's service message.
- **"Time to leave" alert:** pick a bus or a tram and say how long you walk to the stop. A
  notification tells you when to go, even with the app closed. It follows the live times, and says
  so if a bus is cancelled.
- **Saved stops:** kept on your device, with no account.
- **Installable:** on a phone or computer it opens like any other app. Without a connection it shows
  the last known times of your saved stops.

The code is open and the data is free. The NTA API key stays on the server, so users never need
one. Journey planning, fares, Irish Rail and user accounts are out of scope.

## Quick start

To run the whole app with Docker alone, see [Self-hosting](docs/self-hosting.md). To work on the
code, you need Git, Node.js 24 and Docker with Docker Compose:

```bash
# 1. Get the code and create your settings file, then edit it: see the notes below
git clone https://github.com/Mu-Cavazzana/dublin-transit.git
cd dublin-transit
cp .env.example .env

# 2. Start PostgreSQL and Redis
docker compose up -d

# 3. Install the dependencies and create the database tables
npm install
npm run prisma:deploy -w apps/api

# 4. Download and import the timetable (about two minutes)
npm run gtfs:import -w apps/api

# 5. Start the API and, in another terminal, the web app
npm run start:dev -w apps/api
npm run dev -w apps/web
```

Then open http://localhost:3001.

- **Outside Ireland**, step 4 can fail with `403 Forbidden`. Set the free copy of the timetable in
  `.env` first:
  `GTFS_STATIC_URL=https://storage.googleapis.com/mobilitydata-datasets-prod/tld-5901/latest.zip`
- **For live bus times**, set `NTA_API_KEY` in `.env` to a free key from
  [developer.nationaltransport.ie](https://developer.nationaltransport.ie). Git ignores that file.
  Luas times need no key.

## Documentation

- [Self-hosting](docs/self-hosting.md): the whole app with Docker, every setting, the timetable
  import, and how to update.
- [API](docs/api.md): the endpoints, with examples, and how arrivals are calculated.

## Roadmap

- [x] **v0.1 Foundation:** repository, Docker Compose, NestJS base, CI, static GTFS importer.
- [x] **v0.2 Realtime arrivals:** GTFS-Realtime worker with a Redis cache and
      `GET /stops/:id/arrivals`, with unit tests.
- [x] **v0.3 Web app:** Next.js frontend with stop search, map, favourites and a live countdown.
- [x] **v0.4 Luas:** next trams per Luas stop from the Luas real-time forecasting API.
- [x] **v1.0 Release:** "time to leave" alert, installable PWA, Playwright tests and a Docker
      Compose setup that runs the whole app on your own computer or server.
- [x] **v1.1 Map and stops:** a search that drags out of the way of the map, the next departure when
      nothing is coming, a filter by line, and a map that opens where you left it.

## Tech stack

- **Backend:** TypeScript, NestJS, Prisma, PostgreSQL, Redis
- **Frontend:** Next.js, React, Tailwind CSS, MapLibre GL JS
- **Tooling:** Docker Compose, Caddy, Jest, Vitest, Testing Library, Playwright, ESLint, Prettier,
  GitHub Actions

```text
apps/api            NestJS API, timetable importer and realtime worker
apps/web            Next.js web app
packages/contract   Types of the API's answers, shared by both
docs                Self-hosting and API guides
```

## Development

| Command                              | Description                                            |
| ------------------------------------ | ------------------------------------------------------ |
| `npm run lint`                       | Lint the code with ESLint                              |
| `npm run format`                     | Format the code with Prettier                          |
| `npm run typecheck`                  | Check the types                                        |
| `npm test`                           | Run the unit tests                                     |
| `npm run test:e2e -w apps/api`       | Run the API end-to-end tests                           |
| `npm run test:e2e -w apps/web`       | Build everything and run the browser tests             |
| `npm run build`                      | Build everything                                       |
| `npm run prisma:migrate -w apps/api` | Create a migration after a change to the Prisma schema |

The end-to-end tests need PostgreSQL and Redis running. They use their own database,
`dublin_transit_test`, and Redis database 1, so they never touch your imported timetable. To use
other servers, set `TEST_DATABASE_URL` (its name must end with `_test`) or `TEST_REDIS_URL`.

The browser tests use the whole app in Chromium, with a small timetable and live times of their own.
They also need PostgreSQL and Redis, where they have their own databases, and ports 3000 to 3002, so
stop `npm run dev` first. Before the first run, and after an update of Playwright, install its
browser with `npx playwright install --no-shell chromium`.

## Data sources

- **Timetable:** the GTFS feed of [Transport for Ireland](https://www.transportforireland.ie), or
  its copy in the [Mobility Database](https://mobilitydatabase.org/feeds/gtfs/tld-5901).
- **Live bus times:** the GTFS-Realtime feed of the
  [National Transport Authority (NTA)](https://developer.nationaltransport.ie).
- **Luas stops and forecasts:** the
  [Luas Forecasting API](https://data.gov.ie/en_GB/dataset/luas-forecasting-api) of Transport
  Infrastructure Ireland (TII).
- **Map:** [OpenFreeMap](https://openfreemap.org), built from
  [OpenStreetMap](https://www.openstreetmap.org/copyright) data.

The NTA and TII license their data under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The NTA provides it "as is" and is not responsible for any errors or inaccuracies. This is an
independent project, with no connection to the NTA, TII or the transport operators.

## License

[MIT](LICENSE)
