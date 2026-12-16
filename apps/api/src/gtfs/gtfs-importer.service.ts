import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  mapAgency,
  mapCalendar,
  mapCalendarDate,
  mapRoute,
  mapStop,
  mapStopTime,
  mapTrip,
} from './gtfs-mappers';
import { GtfsParseError, type GtfsRow } from './gtfs-parsers';
import { GtfsZip } from './gtfs-zip';

/** Rows sent to PostgreSQL per INSERT. Keeps each query well under the 65,535 parameter limit. */
export const BATCH_SIZE = 5000;
const PROGRESS_EVERY = 100_000;
/** How many invalid rows are logged per file before the logger goes quiet. */
const MAX_LOGGED_ERRORS = 5;

export type FileResult = {
  imported: number;
  skipped: number;
};

export type ImportResult = Record<string, FileResult>;

interface ImportStep<T> {
  file: string;
  required: boolean;
  map: (row: GtfsRow) => T;
  insert: (rows: T[]) => Promise<unknown>;
}

@Injectable()
export class GtfsImporterService {
  private readonly logger = new Logger(GtfsImporterService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Replaces the timetable in the database with the content of a GTFS zip.
   * Files are imported in dependency order (routes before trips, trips before
   * stop times) and streamed in batches, so memory use stays flat.
   * Invalid rows are skipped and counted instead of aborting the whole import.
   */
  async importZip(zipPath: string, source = zipPath): Promise<ImportResult> {
    const run = await this.prisma.gtfsImport.create({ data: { source } });
    const zip = await GtfsZip.open(zipPath);
    const result: ImportResult = {};

    try {
      const steps = this.steps();
      // Check before deleting anything, so a broken zip keeps the current timetable.
      const missing = steps.filter((step) => step.required && !zip.has(step.file));
      if (missing.length > 0) {
        const files = missing.map((step) => step.file).join(', ');
        throw new Error(`Required files missing from the GTFS zip: ${files}`);
      }

      await this.clearTimetable();
      for (const step of steps) {
        if (!zip.has(step.file)) {
          this.logger.warn(`${step.file} not found, skipping`);
          continue;
        }
        result[step.file] = await this.importFile(zip, step);
      }

      await this.prisma.gtfsImport.update({
        where: { id: run.id },
        data: { status: 'SUCCEEDED', finishedAt: new Date(), rowCounts: result },
      });
      return result;
    } catch (error) {
      await this.prisma.gtfsImport.update({
        where: { id: run.id },
        data: {
          status: 'FAILED',
          finishedAt: new Date(),
          rowCounts: result,
          error: error instanceof Error ? error.message : String(error),
        },
      });
      throw error;
    } finally {
      zip.close();
    }
  }

  private steps(): ImportStep<unknown>[] {
    const db = this.prisma;
    const steps = [
      step('agency.txt', true, mapAgency, (data) => db.agency.createMany({ data })),
      step('routes.txt', true, mapRoute, (data) => db.route.createMany({ data })),
      step('stops.txt', true, mapStop, (data) => db.stop.createMany({ data })),
      step('calendar.txt', false, mapCalendar, (data) => db.calendar.createMany({ data })),
      step('calendar_dates.txt', false, mapCalendarDate, (data) =>
        db.calendarDate.createMany({ data }),
      ),
      step('trips.txt', true, mapTrip, (data) => db.trip.createMany({ data })),
      step('stop_times.txt', true, mapStopTime, (data) => db.stopTime.createMany({ data })),
    ];
    return steps as ImportStep<unknown>[];
  }

  private async importFile<T>(zip: GtfsZip, step: ImportStep<T>): Promise<FileResult> {
    const started = Date.now();
    const result: FileResult = { imported: 0, skipped: 0 };
    let batch: T[] = [];
    // Line 1 is the header, so the first data row is line 2.
    let line = 1;

    const flush = async () => {
      if (batch.length === 0) return;
      await step.insert(batch);
      const before = result.imported;
      result.imported += batch.length;
      batch = [];
      // Log progress every 100,000 rows so long files show they are still moving.
      if (Math.floor(result.imported / PROGRESS_EVERY) > Math.floor(before / PROGRESS_EVERY)) {
        this.logger.log(`${step.file}: ${result.imported.toLocaleString('en-IE')} rows so far`);
      }
    };

    for await (const row of zip.rows(step.file)) {
      line += 1;
      try {
        batch.push(step.map(row));
      } catch (error) {
        if (!(error instanceof GtfsParseError)) throw error;
        result.skipped += 1;
        if (result.skipped <= MAX_LOGGED_ERRORS) {
          this.logger.warn(`${step.file} line ${line} skipped: ${error.message}`);
        }
        continue;
      }
      if (batch.length >= BATCH_SIZE) {
        await flush();
      }
    }
    await flush();

    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    this.logger.log(
      `${step.file}: ${result.imported} imported, ${result.skipped} skipped in ${seconds}s`,
    );
    return result;
  }

  /** Deletes the current timetable. Child tables first, to respect foreign keys. */
  private async clearTimetable(): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.stopTime.deleteMany(),
      this.prisma.trip.deleteMany(),
      this.prisma.calendarDate.deleteMany(),
      this.prisma.calendar.deleteMany(),
      this.prisma.stop.deleteMany(),
      this.prisma.route.deleteMany(),
      this.prisma.agency.deleteMany(),
    ]);
  }
}

function step<T>(
  file: string,
  required: boolean,
  map: (row: GtfsRow) => T,
  insert: (rows: T[]) => Promise<Prisma.BatchPayload>,
): ImportStep<T> {
  return { file, required, map, insert };
}
