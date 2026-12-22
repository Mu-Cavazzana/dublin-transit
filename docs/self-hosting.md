# Self-hosting

How to run your own copy, import the timetable and keep it up to date.

> **Not ready for the public internet yet.** Docker Compose runs only PostgreSQL and Redis; the API
> and the web app run with Node.js. There is no HTTPS or request limit, and `docker-compose.yml`
> opens the database ports with a default password. Until v1.0 adds a production setup, run it
> on your own computer or a private network.

## What you need

- Node.js 24 (see `.nvmrc`)
- Docker with Docker Compose
- About 2.5 GB of free disk space. The timetable of Dublin takes about 600 MB, and an import needs
  room for a second copy while it runs. All of Ireland takes about twice that.
- A free API key from [developer.nationaltransport.ie](https://developer.nationaltransport.ie) for
  live bus times. It is optional: without it, buses show the timetable only.

## Set it up

```bash
# 1. Create your settings file, then edit it: see the two settings below
cp .env.example .env

# 2. Start PostgreSQL and Redis
docker compose up -d

# 3. Install the dependencies
npm install

# 4. Create the database tables
npm run prisma:deploy -w apps/api

# 5. Download and import the timetable (about a minute)
npm run gtfs:import -w apps/api
```

Two settings to change in `.env` before you go on:

- `NTA_API_KEY`: your key, for live bus times.
- `GTFS_STATIC_URL`: the free copy of the timetable, if you are outside Ireland. See
  [Where the timetable comes from](#where-the-timetable-comes-from).

## Start it

For development, run each one in its own terminal. They restart when the code changes:

```bash
npm run start:dev -w apps/api
npm run dev -w apps/web
```

To run the built version instead:

```bash
npm run build

# Each one in its own terminal
npm run start:prod -w apps/api
npm run start -w apps/web
```

The web app is at http://localhost:3001. To check the API and its connections:

```bash
curl http://localhost:3000/health
```

### Open it from another device

The web app calls the API at `http://localhost:3000`, which works only on the same computer. For a
phone on your network, use the computer's address, such as `192.168.1.20`:

1. In `apps/web/.env.local`, set `NEXT_PUBLIC_API_URL=http://192.168.1.20:3000`.
2. In `.env`, set `WEB_ORIGIN=http://localhost:3001,http://192.168.1.20:3001`.
3. Build and start both again. The address of the API is fixed when the web app is built, so a
   restart alone does not change it.

Browsers share the location only with `localhost` or HTTPS sites, so **Nearby** does not work this
way.

## The timetable

### Where the timetable comes from

By default the importer downloads the feed from Transport for Ireland. That site can answer
`403 Forbidden`, for example outside Ireland. The
[Mobility Database](https://mobilitydatabase.org/feeds/gtfs/tld-5901) keeps a copy of the same
feed, checks for a new version every day and needs no account. To use it, set this in `.env`:

```bash
GTFS_STATIC_URL=https://storage.googleapis.com/mobilitydata-datasets-prod/tld-5901/latest.zip
```

You can also import a zip you already have:

```bash
npm run gtfs:import -w apps/api -- path/to/GTFS_Realtime.zip
```

### Keep it up to date

Run `npm run gtfs:import -w apps/api` again from time to time, for example once a week. Live times
match only the timetable that is in use now, so with an old one buses go back to showing scheduled
times. The API keeps answering during the import.

### Choose the operators

The feed covers all of Ireland. By default the importer keeps the operators in Dublin: Dublin Bus,
Go-Ahead Ireland and Luas, with the stops they serve. To change that, set `GTFS_OPERATORS` in
`.env` to a list of names, or parts of names, separated by commas. Leave it empty to import every
operator, about 10 million stop times:

```bash
GTFS_OPERATORS=
```

### How the import works

- It streams each file from the zip into PostgreSQL with `COPY`, so it never holds a whole file in
  memory.
- It loads the new timetable into separate tables, in the `gtfs_staging` schema, and swaps them
  with the current ones at the end, all at once. If the import fails, the current timetable stays.
- Rows that are invalid, repeated or point to something that is not in the feed are skipped,
  counted and logged. If that happens to more than 1% of a file (and more than 10 rows), the file
  is damaged and the import stops.
- Only one import runs at a time. Every run is recorded in the `gtfs_imports` table with its status
  and row counts.
- GTFS times past midnight (such as `25:10:00`) are stored as seconds after the start of the
  service day.
- At the end it updates the Luas stops. If the Luas API is down, it keeps the ones it already has.

### Luas stops

The GTFS lists each Luas stop as two platforms, one per direction, while the Luas API names each
stop by a short code, such as `RAN` for Ranelagh. The import links each platform to its Luas stop:
the one of the same line with the same name, or else the closest one within 250 metres. Platforms
or Luas stops it could not link are logged as warnings.

To run only this part, for example after the Luas opens new stops:

```bash
npm run luas:import -w apps/api
```

## Settings

The API, the importer and Docker Compose read `.env` in the root folder.

| Variable                                                                           | Default                        | What it does                                                                              |
| ---------------------------------------------------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                     | required                       | The PostgreSQL connection. `.env.example` matches Docker Compose.                         |
| `REDIS_URL`                                                                        | required                       | The Redis connection. `.env.example` matches Docker Compose.                              |
| `PORT`                                                                             | `3000`                         | The port of the API.                                                                      |
| `WEB_ORIGIN`                                                                       | `http://localhost:3001`        | The addresses of the web app that can call the API, separated by commas.                  |
| `NTA_API_KEY`                                                                      | none                           | Turns on live bus times.                                                                  |
| `GTFSR_POLL_INTERVAL_SECONDS`                                                      | `60`                           | How often to ask the NTA for live times.                                                  |
| `GTFSR_TRIP_UPDATES_URL`                                                           | the NTA feed                   | Where live bus times come from.                                                           |
| `GTFS_STATIC_URL`                                                                  | the Transport for Ireland feed | Where the timetable comes from.                                                           |
| `GTFS_OPERATORS`                                                                   | `Dublin Bus,Go-Ahead,Luas`     | The operators to import. Empty means all of them.                                         |
| `LUAS_API_URL`                                                                     | the Luas Forecasting API       | Where Luas stops and forecasts come from.                                                 |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT`, `REDIS_PORT` | see `.env.example`             | Used by Docker Compose. If you change one, change `DATABASE_URL` or `REDIS_URL` to match. |

PostgreSQL applies the user, password and database name only the first time it starts, so choose
them before the first `docker compose up`.

The web app has one setting, `NEXT_PUBLIC_API_URL`, in `apps/web/.env.local`. See
[Open it from another device](#open-it-from-another-device).

## Update to a new version

Stop the API and the web app, then:

```bash
git pull
npm install
npm run prisma:deploy -w apps/api
npm run build
```

Start both again.
