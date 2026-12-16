# Dublin Transit

[![CI](https://github.com/Mu-Cavazzana/dublin-transit/actions/workflows/ci.yml/badge.svg)](https://github.com/Mu-Cavazzana/dublin-transit/actions/workflows/ci.yml)

A real-time dashboard for Dublin Bus and Luas arrivals. Search a stop, see the next
departures counting down, save your favourite stops and get a "time to leave" alert.

> **Status:** work in progress. Milestone v0.1 is done; v0.2 (realtime arrivals) is in progress.
> Target for v1.0 is **17 January 2027**.

## Scope of v1.0

| Area     | What it does                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------- |
| Data     | Imports the static GTFS timetable (stops, routes, trips, stop times) into PostgreSQL.             |
| Realtime | A worker polls the NTA GTFS-Realtime feed every minute and caches trip updates in Redis.          |
| API      | `GET /stops/:id/arrivals` merges the timetable with realtime delays to return the next arrivals.  |
| Luas     | Next trams per Luas stop from the Luas real-time forecasting API.                                 |
| Web app  | Next.js PWA with stop search, a map, favourites, a live countdown and a "time to leave" reminder. |
| Delivery | Docker Compose for local development, GitHub Actions CI, end-to-end tests and deployment to AWS.  |

### Out of scope for v1.0

- Journey planning (A to B routes) and fares.
- Irish Rail (DART and commuter trains).
- User accounts: favourites are stored on the device.

## Roadmap

The project is built in milestones instead of fixed weeks. Each milestone is a set of small
pull requests and ends with a working, tested slice of the app. A milestone is done when its
pull requests are merged and CI is green.

- [x] **v0.1 Foundation:** repository, Docker Compose, NestJS base, CI, static GTFS importer.
- [ ] **v0.2 Realtime arrivals:** GTFS-Realtime worker with a Redis cache and
      `GET /stops/:id/arrivals`, with unit tests. _(in progress)_
- [ ] **v0.3 Web app:** Next.js frontend with stop search, map, favourites and a live countdown.
- [ ] **v0.4 Luas:** next trams per Luas stop from the Luas real-time forecasting API.
- [ ] **v1.0 Release:** "time to leave" alert, installable PWA, Playwright tests and AWS deploy.

Planned improvements that are not tied to a milestone:

- Faster static import with PostgreSQL `COPY` for `stop_times` and `trips`.

## Tech stack

- **Backend:** TypeScript, NestJS, Prisma, PostgreSQL, Redis
- **Frontend:** Next.js (PWA) _(v0.3)_
- **Tooling:** Docker Compose, Jest, Playwright, ESLint, Prettier, GitHub Actions
- **Hosting:** AWS _(v1.0)_

## Data sources

- **Static GTFS** published by Transport for Ireland, the timetable that matches the realtime feed:
  `https://www.transportforireland.ie/transitData/Data/GTFS_Realtime.zip`
- **GTFS-Realtime** from the National Transport Authority (NTA). Needs a free API key from
  [developer.nationaltransport.ie](https://developer.nationaltransport.ie).
- **Luas forecasts** from the Luas real-time API _(to be confirmed in v0.4)_.

## Project structure

```text
.
├── apps/
│   └── api/                 # NestJS API
│       ├── prisma/          # Prisma schema and migrations
│       ├── src/
│       │   ├── config/      # Environment validation
│       │   ├── gtfs/        # Static GTFS importer (zip streaming, parsers, CLI)
│       │   ├── health/      # GET /health (PostgreSQL and Redis checks)
│       │   ├── prisma/      # PrismaService
│       │   └── redis/       # Shared Redis client
│       └── test/            # End-to-end tests and GTFS fixtures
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

### Importing the static timetable

The importer loads stops, routes, trips, stop times and service calendars from a GTFS zip
into PostgreSQL. It streams each file straight from the zip and inserts rows in batches, so it
never loads a whole file, such as the multi-million-row `stop_times.txt`, into memory.

```bash
# Download the latest feed from Transport for Ireland, then import it
npm run gtfs:import -w apps/api

# Or import a zip you already have
npm run gtfs:import -w apps/api -- path/to/GTFS_Realtime.zip
```

How it behaves:

- It checks that all required files are in the zip before touching the database.
- Each run replaces the previous timetable.
- Invalid rows are skipped, counted and logged, instead of stopping the import.
- Every run is recorded in the `gtfs_imports` table with its status and row counts.
- GTFS times past midnight (such as `25:10:00`) are stored as seconds after the start of
  the service day.

### Useful scripts

| Command                           | Description                                    |
| --------------------------------- | ---------------------------------------------- |
| `npm run lint`                    | Lint all workspaces with ESLint                |
| `npm run format`                  | Format the code with Prettier                  |
| `npm run typecheck`               | Type-check all workspaces                      |
| `npm test`                        | Run the unit tests                             |
| `npm run test:e2e -w apps/api`    | Run the API end-to-end tests (needs Docker up) |
| `npm run gtfs:import -w apps/api` | Download and import the static GTFS timetable  |
| `npm run build`                   | Build all workspaces                           |

## Security

The NTA API key lives only in your local `.env` file, which is ignored by Git.
Only `.env.example`, with empty values, is committed.

## License

[MIT](LICENSE)
