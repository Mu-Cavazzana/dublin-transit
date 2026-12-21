import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { GtfsImporterService } from '../src/gtfs/gtfs-importer.service';
import { GtfsModule } from '../src/gtfs/gtfs.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { type Feed, fixtureFeed, writeZip } from './gtfs-feed';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The feed with some files left out. */
const without = (feed: Feed, ...names: string[]): Feed =>
  Object.fromEntries(Object.entries(feed).filter(([name]) => !names.includes(name)));

/** `count` more trips of the 46A, each with two stop times. */
function manyTrips(feed: Feed, count: number): Feed {
  const ids = Array.from({ length: count }, (_, index) => `EXTRA_${index}`);
  return {
    ...feed,
    'trips.txt': feed['trips.txt'] + ids.map((id) => `5249_119606,1,${id},Town,0,\n`).join(''),
    'stop_times.txt':
      feed['stop_times.txt'] +
      ids
        .map(
          (id) =>
            `${id},09:00:00,09:00:00,8220DB000319,1,,0,0,1\n` +
            `${id},09:05:00,09:05:00,8220DB000271,2,,0,0,1\n`,
        )
        .join(''),
  };
}

// Replaces the whole timetable, so it runs on the test database only (see test-env.ts).
describe('GtfsImporterService (e2e)', () => {
  let app: INestApplicationContext;
  let importer: GtfsImporterService;
  let prisma: PrismaService;
  let workDir: string;
  let fixture: Feed;
  let zipPath: string;
  let warnings: jest.SpyInstance;

  const zipOf = (feed: Feed) => writeZip(join(workDir, 'other.zip'), feed);
  const lastRun = () => prisma.gtfsImport.findFirstOrThrow({ orderBy: { id: 'desc' } });
  /** What a rider would see of the fixture timetable. */
  const timetable = async () => ({
    stops: await prisma.stop.count(),
    trips: await prisma.trip.count(),
    stopTimes: await prisma.stopTime.count(),
    services: await prisma.calendar.count(),
  });
  /** Every key, index and column in the database. */
  const structure = () => prisma.$queryRaw<{ name: string }[]>`
    SELECT conrelid::regclass::text AS "table", conname AS name,
           pg_get_constraintdef(oid) AS definition
    FROM pg_constraint
    WHERE connamespace = 'public'::regnamespace AND conrelid <> 0
    UNION ALL
    SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'
    UNION ALL
    SELECT table_name, column_name, concat_ws(' ', data_type, is_nullable, column_default)
    FROM information_schema.columns WHERE table_schema = 'public'
    ORDER BY 1, 2, 3`;
  /** The same, as the migrations left it, before the first import. */
  let migrated: { name: string }[];
  const FIXTURE_TIMETABLE = { stops: 4, trips: 3, stopTimes: 5, services: 2 };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, GtfsModule],
    }).compile();
    app = await moduleRef.init();
    importer = app.get(GtfsImporterService);
    prisma = app.get(PrismaService);
    migrated = await structure();

    workDir = await mkdtemp(join(tmpdir(), 'gtfs-'));
    fixture = await fixtureFeed();
    zipPath = await writeZip(join(workDir, 'gtfs.zip'), fixture);
  });

  beforeEach(async () => {
    warnings = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    await importer.importZip(zipPath, 'fixture');
    warnings.mockClear();
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true });
    await app.close();
  });

  it('imports every file and skips invalid rows', async () => {
    const result = await importer.importZip(zipPath, 'fixture');

    expect(result).toEqual({
      'agency.txt': { imported: 2, skipped: 0 },
      'routes.txt': { imported: 2, skipped: 0 },
      'stops.txt': { imported: 4, skipped: 0 },
      'calendar.txt': { imported: 2, skipped: 0 },
      'calendar_dates.txt': { imported: 2, skipped: 0 },
      'trips.txt': { imported: 3, skipped: 0 },
      'stop_times.txt': { imported: 5, skipped: 1 },
    });

    // The BOM at the start of routes.txt must not break the first column.
    const route = await prisma.route.findUniqueOrThrow({ where: { id: '5249_119606' } });
    expect(route).toMatchObject({ shortName: '46A', agencyId: '7778019', type: 3 });

    const pastMidnight = await prisma.stopTime.findUniqueOrThrow({
      where: { tripId_stopSequence: { tripId: '5250_2001', stopSequence: 2 } },
    });
    expect(pastMidnight.arrivalSeconds).toBe(24 * 3600 + 3 * 60);

    const service = await prisma.calendar.findUniqueOrThrow({ where: { serviceId: '1' } });
    expect(service).toMatchObject({
      monday: true,
      sunday: false,
      startDate: new Date('2026-12-14T00:00:00Z'),
    });

    const run = await lastRun();
    expect(run).toMatchObject({ source: 'fixture', status: 'SUCCEEDED', error: null });
    expect(run.rowCounts).toEqual(result);
  });

  it('replaces the previous timetable when run again', async () => {
    await importer.importZip(await zipOf(manyTrips(fixture, 10)));
    expect(await timetable()).toMatchObject({ trips: 13, stopTimes: 25 });

    await importer.importZip(zipPath, 'fixture');

    expect(await timetable()).toEqual(FIXTURE_TIMETABLE);
  });

  it('imports every row of a long file', async () => {
    const result = await importer.importZip(await zipOf(manyTrips(fixture, 12_000)));

    expect(result['stop_times.txt']).toEqual({ imported: 24_005, skipped: 1 });
    expect(await timetable()).toMatchObject({ trips: 12_003, stopTimes: 24_005 });
    const { _sum } = await prisma.stopTime.aggregate({
      where: { tripId: { startsWith: 'EXTRA_' } },
      _sum: { stopSequence: true },
    });
    expect(_sum.stopSequence).toBe(12_000 * 3);
  });

  it('keeps names as they are written', async () => {
    const name = 'O\'Connell\tSt\\N "Upper",\nstop – Átha Cliath';
    const quoted = `"${name.replaceAll('"', '""')}"`;
    await importer.importZip(
      await zipOf({
        ...fixture,
        'stops.txt': fixture['stops.txt'].replace('Trinity College', quoted),
      }),
    );

    const stop = await prisma.stop.findUniqueOrThrow({ where: { id: '8220DB000271' } });
    expect(stop.name).toBe(name);
    expect(stop.parentStation).toBeNull();
  });

  it('marks the last stop of each trip, where nobody can board', async () => {
    // The feed says the same of the first stop of the 46A, for whatever reason: that is kept.
    const feed = {
      ...fixture,
      'stop_times.txt': fixture['stop_times.txt'].replace(
        '07:30:00,8220DB000319,1,,0,',
        '07:30:00,8220DB000319,1,,1,',
      ),
    };
    await importer.importZip(await zipOf(feed));

    const stopTimes = await prisma.stopTime.findMany({
      orderBy: [{ tripId: 'asc' }, { stopSequence: 'asc' }],
    });
    expect(stopTimes.map((row) => [row.tripId, row.stopSequence, row.pickupType])).toEqual([
      ['5249_1001', 1, 1],
      ['5249_1001', 2, 1],
      ['5250_2001', 1, 0],
      ['5250_2001', 2, 1],
      ['5250_2002', 1, 1],
    ]);
  });

  it('leaves the same tables, keys and indexes behind', async () => {
    expect(migrated).toContainEqual(
      expect.objectContaining({ name: 'stop_times_stop_id_arrival_seconds_idx' }),
    );
    expect(await structure()).toEqual(migrated);
    const schemas = await prisma.$queryRaw`
      SELECT nspname FROM pg_namespace WHERE nspname LIKE 'gtfs%'`;
    expect(schemas).toEqual([]);
  });

  describe('rows that do not fit together', () => {
    it('skips a row that points to something missing, and what depends on it', async () => {
      const result = await importer.importZip(
        await zipOf({
          ...fixture,
          'routes.txt': fixture['routes.txt'] + 'LOST,NO_AGENCY,9,,,3\n',
          'trips.txt': fixture['trips.txt'] + 'LOST,1,LOST_TRIP,,0,\n',
          'stop_times.txt':
            fixture['stop_times.txt'] +
            'LOST_TRIP,08:00:00,08:00:00,8220DB000319,1,,0,0,1\n' +
            '5249_1001,08:00:00,08:00:00,NO_STOP,3,,0,0,1\n',
        }),
      );

      expect(result).toMatchObject({
        'routes.txt': { imported: 2, skipped: 1 },
        'trips.txt': { imported: 3, skipped: 1 },
        'stop_times.txt': { imported: 5, skipped: 3 },
      });
      expect(await timetable()).toEqual(FIXTURE_TIMETABLE);
      expect(warnings).toHaveBeenCalledWith(
        'trips.txt line 5 skipped: route_id "LOST" is not in routes.txt',
      );
    });

    it('keeps the first of two rows with the same id', async () => {
      const result = await importer.importZip(
        await zipOf({
          ...fixture,
          'stops.txt': fixture['stops.txt'] + '8220DB000319,999,Copy,,53.1,-6.1,,,0,\n',
          'calendar_dates.txt': fixture['calendar_dates.txt'] + '1,20261225,1\n',
          'trips.txt': fixture['trips.txt'] + '5249_119606,1,5249_1001,Copy,0,\n',
          'stop_times.txt':
            fixture['stop_times.txt'] + '5249_1001,09:00:00,09:00:00,8220DB000319,1,,0,0,1\n',
        }),
      );

      expect(result).toMatchObject({
        'stops.txt': { imported: 4, skipped: 1 },
        'calendar_dates.txt': { imported: 2, skipped: 1 },
        'trips.txt': { imported: 3, skipped: 1 },
        'stop_times.txt': { imported: 5, skipped: 2 },
      });
      const stop = await prisma.stop.findUniqueOrThrow({ where: { id: '8220DB000319' } });
      expect(stop.name).toBe("O'Connell Street Upper");
      const stopTime = await prisma.stopTime.findUniqueOrThrow({
        where: { tripId_stopSequence: { tripId: '5249_1001', stopSequence: 1 } },
      });
      expect(stopTime.arrivalSeconds).toBe(7 * 3600 + 30 * 60);
    });

    it('skips values the database cannot store', async () => {
      const result = await importer.importZip(
        await zipOf({
          ...fixture,
          'stops.txt':
            fixture['stops.txt'] +
            'TOO_FAR,1,Too far,,1e999,-6.1,,,0,\n' +
            'NULL_CHARACTER,1,Null\0character,,53.1,-6.1,,,0,\n',
          'stop_times.txt':
            fixture['stop_times.txt'] +
            '5249_1001,09:00:00,09:00:00,8220DB000319,99999999999,,0,0,1\n' +
            '5249_1001,09:05:00,09:05:00,NULL_CHARACTER,3,,0,0,1\n',
        }),
      );

      expect(result).toMatchObject({
        'stops.txt': { imported: 4, skipped: 2 },
        'stop_times.txt': { imported: 5, skipped: 3 },
      });
    });
  });

  describe('when the import fails', () => {
    /** Imports a zip that must fail, and checks that riders still see the fixture timetable. */
    async function expectFailure(path: string, message: string | RegExp): Promise<void> {
      await expect(importer.importZip(path, 'broken')).rejects.toThrow(message);

      expect(await timetable()).toEqual(FIXTURE_TIMETABLE);
      const run = await lastRun();
      expect(run).toMatchObject({ source: 'broken', status: 'FAILED' });
      expect(run.error).toMatch(message);
      expect(run.finishedAt).not.toBeNull();
      // Nothing is left locked or half done: the next import works.
      await importer.importZip(zipPath, 'fixture');
    }

    it('keeps the timetable when a required file is missing', async () => {
      const feed = without(fixture, 'stops.txt');
      await expectFailure(await zipOf(feed), 'Required files missing from the GTFS zip: stops.txt');
    });

    it('keeps the timetable when no file says which days the services run', async () => {
      await expectFailure(
        await zipOf(without(fixture, 'calendar.txt', 'calendar_dates.txt')),
        'Required files missing from the GTFS zip: calendar.txt or calendar_dates.txt',
      );
    });

    it('keeps the timetable when a required file is empty', async () => {
      const [header] = fixture['stop_times.txt'].split('\n');
      await expectFailure(
        await zipOf({ ...fixture, 'stop_times.txt': `${header}\n` }),
        'stop_times.txt has no valid rows',
      );
    });

    it('keeps the timetable when too many rows are invalid', async () => {
      const feed = manyTrips(fixture, 1000);
      feed['stop_times.txt'] += 'NO_TRIP,09:00:00,09:00:00,8220DB000319,1,,0,0,1\n'.repeat(30);
      await expectFailure(await zipOf(feed), 'stop_times.txt: 31 of 2036 rows are invalid');
    });

    it('keeps the timetable when too many rows are repeated', async () => {
      const feed = manyTrips(fixture, 1000);
      feed['stop_times.txt'] += 'EXTRA_1,09:00:00,09:00:00,8220DB000319,1,,0,0,1\n'.repeat(30);
      await expectFailure(await zipOf(feed), 'stop_times.txt: 31 of 2036 rows are invalid');
    });

    it('keeps the timetable when the zip is damaged', async () => {
      const path = await zipOf(manyTrips(fixture, 5000));
      const bytes = await readFile(path);
      // The last file in the zip is trips.txt, and its data starts after its name.
      const start = bytes.indexOf('feed/trips.txt') + 'feed/trips.txt'.length;
      bytes.fill(0xff, start + 5000, start + 5200);
      await writeFile(path, bytes);

      await expectFailure(path, /.+/);
    });

    it('keeps the timetable when the file is not a zip', async () => {
      const path = join(workDir, 'page.zip');
      await writeFile(path, '<html>403 Forbidden</html>');

      await expectFailure(path, /.+/);
    });
  });

  describe('while the import runs', () => {
    it('never leaves the API without a timetable', async () => {
      const seen = new Set<number>();
      let running = true;
      const reader = (async () => {
        while (running) seen.add(await prisma.calendar.count());
      })();

      const path = await zipOf(manyTrips(fixture, 5000));
      await importer.importZip(path);
      running = false;
      await reader;

      expect([...seen]).toEqual([FIXTURE_TIMETABLE.services]);
    });

    it('refuses to start a second one', async () => {
      let first: Promise<unknown> | undefined;

      await prisma.$transaction(async (tx) => {
        // The first import cannot finish while this transaction reads the old timetable.
        await tx.stop.count();
        first = importer.importZip(zipPath, 'first');
        while ((await lastRun()).source !== 'first') await sleep(20);

        await expect(importer.importZip(zipPath, 'second')).rejects.toThrow(
          'Another GTFS import is running',
        );
      });

      await first;
      expect(await lastRun()).toMatchObject({ source: 'first', status: 'SUCCEEDED' });
    });

    it('waits for a query that is still reading the old timetable', async () => {
      const path = await zipOf(manyTrips(fixture, 1));
      let done = false;
      let importing: Promise<unknown> | undefined;

      await prisma.$transaction(async (tx) => {
        await tx.stop.count();
        importing = importer.importZip(path).then(() => (done = true));
        await sleep(1500);
        expect(done).toBe(false);
        // Other riders are not blocked while the import waits.
        expect(await prisma.trip.count()).toBe(FIXTURE_TIMETABLE.trips);
      });

      await importing;
      expect(await timetable()).toMatchObject({ trips: FIXTURE_TIMETABLE.trips + 1 });
    });
  });

  it('closes the record of an import that died', async () => {
    const dead = await prisma.gtfsImport.create({ data: { source: 'dead' } });

    await importer.importZip(zipPath, 'fixture');

    const run = await prisma.gtfsImport.findUniqueOrThrow({ where: { id: dead.id } });
    expect(run).toMatchObject({
      status: 'FAILED',
      error: 'The import stopped before it finished',
    });
    expect(run.finishedAt).not.toBeNull();
  });

  describe('with a list of operators', () => {
    it('imports only what they run', async () => {
      // A second stop that only the Luas uses, and a station that groups it.
      const feed = {
        ...fixture,
        'stops.txt':
          fixture['stops.txt'].replace(
            "St. Stephen's Green,,53.3391,-6.2612,,,0,",
            "St. Stephen's Green,,53.3391,-6.2612,,,0,GREEN_STATION",
          ) +
          'GREEN_STATION,,Green Station,,53.3391,-6.2612,,,1,\n' +
          'EMPTY_STATION,,Empty Station,,53.3391,-6.2612,,,1,\n',
      };

      const result = await importer.importZip(await zipOf(feed), 'luas', ['luas']);

      expect(result).toEqual({
        'agency.txt': { imported: 1, skipped: 0 },
        'routes.txt': { imported: 1, skipped: 0 },
        'stops.txt': { imported: 3, skipped: 0 },
        'calendar.txt': { imported: 2, skipped: 0 },
        'calendar_dates.txt': { imported: 2, skipped: 0 },
        'trips.txt': { imported: 2, skipped: 0 },
        'stop_times.txt': { imported: 3, skipped: 1 },
      });
      const stops = await prisma.stop.findMany({ orderBy: { id: 'asc' }, select: { id: true } });
      expect(stops.map((stop) => stop.id)).toEqual(['8250GA00269', '8250GA00271', 'GREEN_STATION']);
    });

    it('finds an operator by part of its name, whatever the case and accents', async () => {
      const feed = {
        ...fixture,
        'agency.txt': fixture['agency.txt'].replace('Dublin Bus', 'Bus Átha Cliath – Dublin Bus'),
      };

      await importer.importZip(await zipOf(feed), 'dublin bus', ['bus atha CLIATH']);

      const agencies = await prisma.agency.findMany();
      expect(agencies.map((agency) => agency.name)).toEqual(['Bus Átha Cliath – Dublin Bus']);
    });

    it('fails when the feed has no operator with that name', async () => {
      await expect(importer.importZip(zipPath, 'typo', ['Dublin Bus', 'Tram'])).rejects.toThrow(
        'No operator in the feed is called "Tram". It has: Dublin Bus, LUAS',
      );
      expect(await timetable()).toEqual(FIXTURE_TIMETABLE);
    });
  });
});
