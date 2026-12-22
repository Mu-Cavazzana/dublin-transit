import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { GtfsImporterService } from '../src/gtfs/gtfs-importer.service';
import { GtfsModule } from '../src/gtfs/gtfs.module';
import { TimetableUpdaterService } from '../src/gtfs/timetable-updater.service';
import { LuasStopsService } from '../src/luas/luas-stops.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { fixtureFeed, writeZip } from './gtfs-feed';

const HOUR = 3_600_000;

// Replaces the whole timetable, so it runs on the test database only (see test-env.ts).
describe('TimetableUpdaterService (e2e)', () => {
  let app: INestApplicationContext;
  let updater: TimetableUpdaterService;
  let importer: GtfsImporterService;
  let prisma: PrismaService;
  let server: Server;
  let workDir: string;
  let zipPath: string;
  let settings: { GTFS_STATIC_URL: string; GTFS_OPERATORS: string[] };
  /** The version of the timetable that the server has, or null when it refuses to answer. */
  let published: string | null;
  let received: IncomingHttpHeaders[];
  let updateLuasStops: jest.SpyInstance;

  const runs = () => prisma.gtfsImport.findMany({ orderBy: { id: 'asc' } });
  const lastRun = async () => (await runs()).at(-1)!;
  /** Moves every import and check of the past some hours further back. */
  const hoursGoBy = async (hours: number) => {
    for (const { id, startedAt, checkedAt } of await runs()) {
      await prisma.gtfsImport.update({
        where: { id },
        data: {
          startedAt: new Date(startedAt.getTime() - hours * HOUR),
          checkedAt: checkedAt && new Date(checkedAt.getTime() - hours * HOUR),
        },
      });
    }
  };

  beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), 'updater-'));
    zipPath = await writeZip(join(workDir, 'feed.zip'), await fixtureFeed());
    const zip = await readFile(zipPath);
    server = createServer((request, response) => {
      received.push(request.headers);
      if (published === null) {
        response.writeHead(403).end();
      } else if (request.headers['if-none-match'] === published) {
        response.writeHead(304).end();
      } else {
        response.writeHead(200, { etag: published }).end(zip);
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, GtfsModule],
    }).compile();
    app = await moduleRef.init();
    updater = app.get(TimetableUpdaterService);
    importer = app.get(GtfsImporterService);
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    updateLuasStops = jest.spyOn(app.get(LuasStopsService), 'refreshOrLink').mockResolvedValue({
      stops: 0,
      platforms: 0,
      unmatchedPlatforms: 0,
      stopsWithoutPlatforms: 0,
    });
    settings = {
      GTFS_STATIC_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/feed.zip`,
      GTFS_OPERATORS: ['Dublin Bus'],
    };
    const config = app.get(ConfigService);
    const get = config.get.bind(config);
    jest
      .spyOn(config, 'get')
      .mockImplementation((key: string): unknown =>
        key in settings ? settings[key as keyof typeof settings] : get(key),
      );
    published = '"v1"';
    received = [];
    await prisma.gtfsImport.deleteMany();
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await prisma.gtfsImport.deleteMany();
    await app.close();
    await new Promise((resolve) => server.close(resolve));
    await rm(workDir, { recursive: true, force: true });
  });

  describe('update', () => {
    it('imports the timetable and remembers where it came from', async () => {
      await updater.update({ onlyIfNew: true });

      const run = await lastRun();
      expect(run).toMatchObject({
        source: settings.GTFS_STATIC_URL,
        operators: ['Dublin Bus'],
        status: 'SUCCEEDED',
        etag: '"v1"',
        lastModified: null,
        checkedAt: run.startedAt,
      });
      expect(await prisma.route.count()).toBe(1);
      expect(updateLuasStops).toHaveBeenCalledTimes(1);
    });

    it('imports nothing when there is no new timetable', async () => {
      await updater.update({ onlyIfNew: true });
      await hoursGoBy(24);
      const before = await lastRun();

      await updater.update({ onlyIfNew: true });

      const [run, ...others] = await runs();
      expect(others).toEqual([]);
      expect(run).toEqual({ ...before, checkedAt: expect.any(Date) as Date });
      expect(run.checkedAt!.getTime()).toBeGreaterThan(Date.now() - HOUR);
      // The Luas can have opened a stop, or not have answered the day before.
      expect(updateLuasStops).toHaveBeenCalledTimes(2);
    });

    it('imports a new timetable', async () => {
      await updater.update({ onlyIfNew: true });
      published = '"v2"';

      await updater.update({ onlyIfNew: true });

      expect((await runs()).map((run) => run.etag)).toEqual(['"v1"', '"v2"']);
    });

    it('imports the same timetable again when asked to', async () => {
      await updater.update();
      await updater.update();

      expect(await runs()).toHaveLength(2);
    });

    it.each([
      ['the operators changed', () => (settings.GTFS_OPERATORS = [])],
      ['the source changed', () => (settings.GTFS_STATIC_URL += '?copy')],
    ])('imports the same timetable again when %s', async (_case, change) => {
      await updater.update({ onlyIfNew: true });
      change();

      await updater.update({ onlyIfNew: true });

      expect(received.at(-1)).not.toHaveProperty('if-none-match');
      expect(await runs()).toHaveLength(2);
    });

    it('imports it again after a migration that asks for it', async () => {
      await updater.update({ onlyIfNew: true });
      await prisma.gtfsImport.updateMany({ data: { checkedAt: null } });

      await updater.update({ onlyIfNew: true });

      expect(await runs()).toHaveLength(2);
    });

    it('fails when the server refuses', async () => {
      published = null;

      await expect(updater.update({ onlyIfNew: true })).rejects.toThrow('Download failed: 403');
    });
  });

  describe('isDue', () => {
    it('is due before the first import', async () => {
      await expect(updater.isDue()).resolves.toBe(true);
    });

    it('is due once a day', async () => {
      await updater.update({ onlyIfNew: true });
      await expect(updater.isDue()).resolves.toBe(false);

      await hoursGoBy(24);
      await expect(updater.isDue()).resolves.toBe(true);

      // No new timetable, but that was today's check.
      await updater.update({ onlyIfNew: true });
      await expect(updater.isDue()).resolves.toBe(false);
    });

    it('is still due after an import that failed', async () => {
      await prisma.gtfsImport.create({ data: { source: 'broken', status: 'FAILED' } });

      await expect(updater.isDue()).resolves.toBe(true);
    });

    it('is due when the operators changed', async () => {
      await updater.update({ onlyIfNew: true });
      settings.GTFS_OPERATORS = ['Dublin Bus', 'Luas'];

      await expect(updater.isDue()).resolves.toBe(true);
    });

    it('leaves a zip imported by hand in place until the next day', async () => {
      await importer.importZip(zipPath, 'by-hand.zip', settings.GTFS_OPERATORS);
      await expect(updater.isDue()).resolves.toBe(false);

      await hoursGoBy(24);
      await expect(updater.isDue()).resolves.toBe(true);
      await updater.update({ onlyIfNew: true });
      expect((await lastRun()).source).toBe(settings.GTFS_STATIC_URL);
    });
  });
});
