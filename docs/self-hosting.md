# Self-hosting

How to run your own copy, on your computer or on a server, and keep it up to date.

## What you need

- Git, and Docker with Docker Compose
- About 6 GB of free disk space. Building the app takes about 4 GB. The timetable of Dublin takes
  about 600 MB, and an import needs room for a second copy while it runs. All of Ireland takes
  about twice that.
- A free API key from [developer.nationaltransport.ie](https://developer.nationaltransport.ie) for
  live bus times. It is optional: without it, buses show the timetable only.

## Set it up

```bash
# 1. Get the code and create your settings file, then edit it: see the settings below
git clone https://github.com/Mu-Cavazzana/dublin-transit.git
cd dublin-transit
cp .env.example .env

# 2. Build and start everything (a few minutes the first time)
docker compose -f docker-compose.prod.yml up -d --build

# 3. Follow the import of the timetable, until it says "Done" (about two minutes). Ctrl+C leaves
docker compose -f docker-compose.prod.yml logs -f daily-import
```

Then open http://localhost. If the import fails with `403 Forbidden`, set `GTFS_STATIC_URL` as
described below and run step 2 again.

Settings to change in `.env` before step 2:

- `POSTGRES_PASSWORD`: a password for the database, with only letters and numbers, because it
  becomes part of an address. PostgreSQL keeps the one from its first start, so choose it now.
- `NTA_API_KEY`: your key, for live bus times. Each copy of the app needs its own: see
  [The rules of the data providers](#the-rules-of-the-data-providers).
- `GTFS_STATIC_URL`: the free copy of the timetable, if you are outside Ireland. See
  [Where the timetable comes from](#where-the-timetable-comes-from).
- `HTTP_PORT` and `HTTPS_PORT`: only if another program already uses port 80 or 443. With
  `HTTP_PORT=8080`, the app is at http://localhost:8080.

### What runs

| Service             | What it does                                                                   |
| ------------------- | ------------------------------------------------------------------------------ |
| `caddy`             | The only one open to the network. Serves the web app, and the API at `/api`    |
| `web`               | The web app                                                                    |
| `api`               | The API, which also asks the NTA for live times and sends the alerts           |
| `postgres`, `redis` | The data: timetable, live times and alerts. Only the other containers reach it |
| `migrate`           | Updates the database tables each time you run `up`, then stops                 |
| `daily-import`      | Imports the timetable at the first start, then looks for a new one each day    |
| `import`            | Imports the timetable now, only when you run it                                |

They start again by themselves after the computer restarts, as soon as Docker starts. These
commands show how they are and stop them:

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f api

# Stops everything and keeps the data. With -v at the end, it deletes the data too.
docker compose -f docker-compose.prod.yml down
```

### Open it from another device

On your network, use the computer's address, such as `http://192.168.1.20`. There is nothing to
change. Browsers keep some features for `localhost` and HTTPS sites. This way **Nearby** and the
"time to leave" alerts do not work, and the app cannot be installed or open without a connection.

### Install the app

At http://localhost on this computer, or on any device at the address of
[a server with HTTPS](#put-it-on-a-server):

- **Chrome or Edge on a computer:** click the install icon in the address bar.
- **Android:** in Chrome, open the menu and tap **Install** or **Add to home screen**.
- **iPhone:** in Safari, tap **Share**, then **Add to Home Screen**. The app does not see what you
  saved in Safari, so save your stops again in it.

When the app cannot reach the server, it shows the last known times of the saved stops, and goes
back to normal by itself.

### Get "time to leave" alerts

On the page of a stop, tap a bus or a tram, say how long you walk to the stop and tap **Remind
me**. There is nothing to set up: the server makes its own keys for the notifications.

- They work at the same addresses as the [installed app](#install-the-app). An iPhone or iPad needs
  the app on the Home Screen, and iOS 16.4 or later. Other devices also get them from the browser.
- The server sends them, so it has to be running, with an internet connection. The app can be
  closed. On a computer, the browser has to be running.
- If you delete the database, the server makes new keys. Alerts that were waiting are lost, and
  each browser subscribes again by itself with its next alert.

## Put it on a server

You need a domain, or a free subdomain, that points to the server, and ports 80 and 443 open. Add
the domain to `.env`:

```bash
SITE_ADDRESS=transit.example.com
```

Then follow the steps in [Set it up](#set-it-up). Caddy gets the HTTPS certificate and renews it,
and sends HTTP visitors to HTTPS.

If the server runs nothing else from this folder, also add
`COMPOSE_FILE=docker-compose.prod.yml` to `.env`. Then `docker compose` needs no `-f` option.

### Limits and security

The app protects itself with no setup:

- **Request limit.** Each visitor can make 300 requests to the API per minute. An open page makes
  one every 30 seconds for each stop on it, so that is enough for many people behind one address,
  as on a mobile network. To change it, set `RATE_LIMIT_PER_MINUTE` in `.env`.
- **Security headers.** Browsers only load the app's own code, only contact its server and the map,
  and do not show the app inside other sites. With HTTPS, they also stop using HTTP.

The limit goes by the address that reaches Caddy, which is not always the one of the visitor. In
these cases everyone shares one limit, so raise it if many people use your copy:

- **Docker Desktop**, on Windows and macOS, hides the address of every visitor.
- **Another proxy in front of Caddy**, such as Cloudflare, puts its own address in their place.
- **IPv6 on a server.** Docker on Linux hides these addresses too, unless you turn on
  [IPv6 in Docker](https://docs.docker.com/engine/daemon/ipv6/). It is simpler to point your domain
  only to the IPv4 address of the server, with no `AAAA` record.

## The timetable

### Where the timetable comes from

By default the importer downloads the feed from Transport for Ireland. That site can answer
`403 Forbidden`, for example outside Ireland. The
[Mobility Database](https://mobilitydatabase.org/feeds/gtfs/tld-5901) keeps a copy of the same
feed, checks for a new version every day and needs no account. To use it, set this in `.env`:

```bash
GTFS_STATIC_URL=https://storage.googleapis.com/mobilitydata-datasets-prod/tld-5901/latest.zip
```

### How it stays up to date

Live times match only the timetable that is in use now, so with an old one buses go back to showing
scheduled times. The `daily-import` service takes care of that:

- It looks for a new timetable every day at 4:30 in Dublin. If the computer was off at that time,
  it does so when Docker starts.
- It downloads and imports the file only when there is a new one, and updates the Luas stops every
  day. The app keeps working during the import.
- If something fails, it tries again after 5 minutes, then waits longer each time, up to 4 hours.
- [`GET /health`](api.md#get-health) warns when the last check is more than two days old. The
  reason is in `docker compose -f docker-compose.prod.yml logs daily-import`.

To import the timetable now, whether or not there is a new one:

```bash
docker compose -f docker-compose.prod.yml run --rm import
```

You can also import a zip you already have. The next daily import replaces it:

```bash
docker compose -f docker-compose.prod.yml run --rm -v ./GTFS_Realtime.zip:/feed.zip import /feed.zip
```

### Choose the operators

The feed covers all of Ireland. By default the importer keeps the operators in Dublin: Dublin Bus,
Go-Ahead Ireland and Luas, with the stops they serve. To change that, set `GTFS_OPERATORS` in
`.env` to a list of names, or parts of names, separated by commas. Leave it empty to import every
operator, about 10 million stop times:

```bash
GTFS_OPERATORS=
```

Then run the `up` command again. The import with the new operators starts within a minute.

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
- At the end it updates the Luas stops. If the Luas API is down, it keeps the ones it already has
  and tries again the next day.

### Luas stops

The GTFS lists each Luas stop as two platforms, one per direction, while the Luas API names each
stop by a short code, such as `RAN` for Ranelagh. The import links each platform to its Luas stop:
the one of the same line with the same name, or else the closest one within 250 metres. Platforms
or Luas stops it could not link are logged as warnings.

To run only this part, for example after the Luas opens new stops:

```bash
docker compose -f docker-compose.prod.yml run --rm api node dist/luas/import-luas.cli.js
```

## The rules of the data providers

The data is free to use, under a few rules. The app follows them for you:

- **One request per minute.** The
  [NTA's usage policy](https://developer.nationaltransport.ie/usagepolicy) allows one request for
  live times every 60 seconds for each key. The app keeps the time of the last one in Redis, so it
  also waits its turn after a restart. Until then it shows the live times it already had.
- **Credits.** The policy asks public sites to name the NTA, link to it and say that the data comes
  "as is". The Luas data and the map ask for credit too. The app does this at the bottom of its
  pages and at `/credits`, which also explains what happens to the visitor's data. If you change
  the app, keep the credits, and keep the privacy part true.

The app cannot see other copies that use the same key. If you run two, for example on your computer
and on a server, give each one its own: the NTA gives every user a pair of keys.

## Settings

Everything reads `.env` in the root folder. After a change, run the `up` command again.

| Variable                       | Default                        | What it does                                                                             |
| ------------------------------ | ------------------------------ | ---------------------------------------------------------------------------------------- |
| `SITE_ADDRESS`                 | none                           | Your domain, for HTTPS. Without it, the app uses HTTP and answers at any address.        |
| `HTTP_PORT`, `HTTPS_PORT`      | `80`, `443`                    | The ports of the app on your computer. A server needs the defaults to get a certificate. |
| `POSTGRES_PASSWORD`            | required                       | The password of the database.                                                            |
| `POSTGRES_USER`, `POSTGRES_DB` | see `.env.example`             | The user and the name of the database.                                                   |
| `RATE_LIMIT_PER_MINUTE`        | `300`                          | How many requests each visitor can make to the API in a minute.                          |
| `NTA_API_KEY`                  | none                           | Turns on live bus times.                                                                 |
| `GTFSR_POLL_INTERVAL_SECONDS`  | `60`                           | The wait between two requests to the NTA. It cannot be less than 60.                     |
| `GTFSR_TRIP_UPDATES_URL`       | the NTA feed                   | Where live bus times come from.                                                          |
| `GTFS_STATIC_URL`              | the Transport for Ireland feed | Where the timetable comes from.                                                          |
| `GTFS_OPERATORS`               | `Dublin Bus,Go-Ahead,Luas`     | The operators to import. Empty means all of them.                                        |
| `LUAS_API_URL`                 | the Luas Forecasting API       | Where Luas stops and forecasts come from.                                                |
| `PUSH_CONTACT`                 | the page of this project       | How the push services can reach you: `https://` and a site, or `mailto:` and an email.   |

PostgreSQL applies the user, password and database name only the first time it starts, so choose
them before the first `docker compose up`.

These are only for [development](#run-it-for-development). With `docker-compose.prod.yml`, leave
them as they are:

| Variable                      | Default                 | What it does                                                                        |
| ----------------------------- | ----------------------- | ----------------------------------------------------------------------------------- |
| `DATABASE_URL`                | required                | The PostgreSQL connection. If you change a `POSTGRES_` setting, change it to match. |
| `REDIS_URL`                   | required                | The Redis connection. If you change `REDIS_PORT`, change it to match.               |
| `PORT`                        | `3000`                  | The port of the API.                                                                |
| `WEB_ORIGIN`                  | `http://localhost:3001` | The addresses of the web app that can call the API, separated by commas.            |
| `TRUST_PROXY`                 | `false`                 | Whether a proxy in front of the API says who the visitor is, as Caddy does.         |
| `POSTGRES_PORT`, `REDIS_PORT` | `5432`, `6379`          | The ports of PostgreSQL and Redis on your computer.                                 |

## Update to a new version

```bash
git pull
docker compose -f docker-compose.prod.yml up -d --build
```

This also updates the database tables. To free the space of the old version, run
`docker image prune`.

## Run it for development

You need Node.js 24 (see `.nvmrc`). Here Docker runs only PostgreSQL and Redis, with their ports
open and their own data, apart from the setup above:

```bash
# 1. In the folder of the project, create your settings file, if you have none yet
cp .env.example .env

# 2. Start PostgreSQL and Redis
docker compose up -d

# 3. Install the dependencies and create the database tables
npm install
npm run prisma:deploy -w apps/api

# 4. Download and import the timetable. For a zip you already have, add: -- path/to/feed.zip
npm run gtfs:import -w apps/api

# 5. Start the API and, in another terminal, the web app. They restart when the code changes
npm run start:dev -w apps/api
npm run dev -w apps/web
```

Nothing imports the timetable every day here, so repeat step 4 from time to time.

The web app is at http://localhost:3001 and the API at http://localhost:3000. If the setup above is
also running, use another `NTA_API_KEY` in one of the two, or leave it empty.

`npm run dev` has no service worker, so the alerts and the page without a connection need the real
build: run `npm run build -w apps/web`, then `npm start -w apps/web`.

The web app calls the API at `http://localhost:3000`, which works only on the same computer. To
open it from a phone, set `NEXT_PUBLIC_API_URL=http://192.168.1.20:3000` in `apps/web/.env.local`
and `WEB_ORIGIN=http://localhost:3001,http://192.168.1.20:3001` in `.env`, with the address of your
computer, and start both again.
