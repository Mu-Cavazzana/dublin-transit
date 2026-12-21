import { createWriteStream } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { finished } from 'node:stream/promises';
import type { INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ZipFile } from 'yazl';
import { AppModule } from '../src/app.module';
import { GtfsImporterService } from '../src/gtfs/gtfs-importer.service';
import { GtfsModule } from '../src/gtfs/gtfs.module';
import { PrismaService } from '../src/prisma/prisma.service';

const FIXTURE_DIR = join(__dirname, 'fixtures/gtfs');

/** Zips the fixture .txt files, optionally leaving some out. */
async function buildZip(path: string, exclude: string[] = []): Promise<void> {
  const zip = new ZipFile();
  for (const file of await readdir(FIXTURE_DIR)) {
    if (!exclude.includes(file)) {
      // Nested folder on purpose: the importer must match files by base name.
      zip.addFile(join(FIXTURE_DIR, file), `feed/${file}`);
    }
  }
  zip.end();
  await finished(zip.outputStream.pipe(createWriteStream(path)));
}

// Replaces the whole timetable, so it runs on the test database only (see test-env.ts).
describe('GtfsImporterService (e2e)', () => {
  let app: INestApplicationContext;
  let importer: GtfsImporterService;
  let prisma: PrismaService;
  let workDir: string;
  let zipPath: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, GtfsModule],
    }).compile();
    app = await moduleRef.init();
    importer = app.get(GtfsImporterService);
    prisma = app.get(PrismaService);

    workDir = await mkdtemp(join(tmpdir(), 'gtfs-'));
    zipPath = join(workDir, 'gtfs.zip');
    await buildZip(zipPath);
  });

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

    const run = await prisma.gtfsImport.findFirstOrThrow({ orderBy: { id: 'desc' } });
    expect(run).toMatchObject({ source: 'fixture', status: 'SUCCEEDED', error: null });
  });

  it('replaces the previous timetable when run again', async () => {
    await importer.importZip(zipPath, 'fixture');

    expect(await prisma.stop.count()).toBe(4);
    expect(await prisma.stopTime.count()).toBe(5);
  });

  it('fails without touching the current timetable when a required file is missing', async () => {
    const brokenZip = join(workDir, 'no-stops.zip');
    await buildZip(brokenZip, ['stops.txt']);

    await expect(importer.importZip(brokenZip, 'broken')).rejects.toThrow(
      'Required files missing from the GTFS zip: stops.txt',
    );

    const run = await prisma.gtfsImport.findFirstOrThrow({ orderBy: { id: 'desc' } });
    expect(run).toMatchObject({ source: 'broken', status: 'FAILED' });
    expect(await prisma.stop.count()).toBe(4);
  });
});
