import { pipeline } from 'node:stream/promises';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { toCopyLine } from './copy-text';
import type { FileVersion } from './download';
import { FeedIds } from './feed-ids';
import { GTFS_FILES, type GtfsFile } from './gtfs-files';
import { GtfsParseError, type GtfsRow } from './gtfs-parsers';
import { csvRows, GtfsZip } from './gtfs-zip';
import { StagingTimetable } from './staging-timetable';

const PROGRESS_EVERY = 1_000_000;
/** How many invalid rows are logged per file before the logger goes quiet. */
const MAX_LOGGED_ERRORS = 5;
/** Text sent to PostgreSQL at a time. */
const CHUNK_LENGTH = 64 * 1024;
/** A file with more invalid rows than both of these is damaged, and stops the import. */
const MAX_SKIPPED_SHARE = 0.01;
const MAX_SKIPPED_ROWS = 10;

export type FileResult = {
  imported: number;
  /** Rows that are invalid, repeated or point to something that is not in the feed. */
  skipped: number;
};

export type ImportResult = Record<string, FileResult>;

/** "Bus Átha Cliath" and "bus atha cliath" compare equal. */
const simplify = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

@Injectable()
export class GtfsImporterService {
  private readonly logger = new Logger(GtfsImporterService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /**
   * Replaces the timetable in the database with the content of a GTFS zip.
   *
   * The new timetable is loaded into separate tables and takes the place of the current one at
   * the end, in one step. If anything fails before that, the current one stays as it is.
   *
   * With `operators`, it only imports the agencies whose name contains one of them, and the
   * stops they serve. `version` is stored with the run, to look for a newer file later.
   */
  async importZip(
    zipPath: string,
    source = zipPath,
    operators: string[] = [],
    version?: FileVersion,
  ): Promise<ImportResult> {
    const staging = await StagingTimetable.open(
      this.config.get('DATABASE_URL', { infer: true }),
      GTFS_FILES.map((file) => file.table),
    );
    try {
      await this.closeDeadRuns();
      const run = await this.prisma.gtfsImport.create({
        data: {
          source,
          operators,
          etag: version?.etag,
          lastModified: version?.lastModified,
        },
      });
      const result: ImportResult = {};
      try {
        await this.load(zipPath, staging, operators, result);
        await staging.swap();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await this.finishRun(run.id, { status: 'FAILED', rowCounts: result, error: message });
        throw error;
      }
      await this.finishRun(run.id, {
        status: 'SUCCEEDED',
        rowCounts: result,
        checkedAt: run.startedAt,
      });
      return result;
    } finally {
      await staging.close();
    }
  }

  /** Fills the new tables, checks them and gets them ready for the swap. */
  private async load(
    zipPath: string,
    staging: StagingTimetable,
    operators: string[],
    result: ImportResult,
  ): Promise<void> {
    const zip = await GtfsZip.open(zipPath);
    try {
      this.checkFiles(zip);
      await staging.create();
      const ids = new FeedIds();
      const isWanted = await this.agencyFilter(zip, operators);
      for (const file of GTFS_FILES) {
        if (!zip.has(file.name)) {
          this.logger.warn(`${file.name} not found, skipping`);
          continue;
        }
        result[file.name] = await this.loadFile(zip, file, staging, ids, isWanted);
        this.checkResult(file, result[file.name]);
      }
    } finally {
      zip.close();
    }
    await this.finishTables(staging, result, operators.length > 0);
  }

  private checkFiles(zip: GtfsZip): void {
    const missing = GTFS_FILES.filter((file) => file.required && !zip.has(file.name)).map(
      (file) => file.name,
    );
    // The days a service runs can be in either file.
    if (!zip.has('calendar.txt') && !zip.has('calendar_dates.txt')) {
      missing.push('calendar.txt or calendar_dates.txt');
    }
    if (missing.length > 0) {
      throw new Error(`Required files missing from the GTFS zip: ${missing.join(', ')}`);
    }
  }

  /** Tells the agencies to import from the others. Fails when an operator matches none. */
  private async agencyFilter(
    zip: GtfsZip,
    operators: string[],
  ): Promise<(agency: GtfsRow) => boolean> {
    if (operators.length === 0) return () => true;

    const names: string[] = [];
    await pipeline(await zip.read('agency.txt'), csvRows(), async (rows) => {
      for await (const row of rows as AsyncIterable<GtfsRow>) {
        if (row.agency_name) names.push(row.agency_name.trim());
      }
    });
    for (const operator of operators) {
      if (!names.some((name) => simplify(name).includes(simplify(operator)))) {
        throw new Error(
          `No operator in the feed is called "${operator}". It has: ${names.join(', ')}`,
        );
      }
    }
    const wanted = operators.map(simplify);
    return (agency) => {
      const name = simplify(agency.agency_name ?? '');
      return wanted.some((operator) => name.includes(operator));
    };
  }

  /** Streams a file from the zip into its table, so it is never in memory as a whole. */
  private async loadFile(
    zip: GtfsZip,
    file: GtfsFile,
    staging: StagingTimetable,
    ids: FeedIds,
    isWanted: (agency: GtfsRow) => boolean,
  ): Promise<FileResult> {
    const started = Date.now();
    const result: FileResult = { imported: 0, skipped: 0 };
    let leftOut = 0;
    // Line 1 is the header, so the first data row is line 2.
    let line = 1;
    const { logger } = this;

    async function* toCopyText(rows: AsyncIterable<GtfsRow>): AsyncGenerator<string> {
      let chunk = '';
      for await (const row of rows) {
        line += 1;
        if (ids.isLeftOut(file, row) || (file.table === 'agencies' && !isWanted(row))) {
          ids.leaveOut(file, row);
          leftOut += 1;
          continue;
        }
        try {
          const text = toCopyLine(file.values(row));
          ids.add(file, row);
          chunk += text;
        } catch (error) {
          if (!(error instanceof GtfsParseError)) throw error;
          result.skipped += 1;
          if (result.skipped <= MAX_LOGGED_ERRORS) {
            logger.warn(`${file.name} line ${line} skipped: ${error.message}`);
          }
          continue;
        }
        result.imported += 1;
        if (result.imported % PROGRESS_EVERY === 0) {
          logger.log(`${file.name}: ${result.imported.toLocaleString('en-IE')} rows so far`);
        }
        if (chunk.length >= CHUNK_LENGTH) {
          yield chunk;
          chunk = '';
        }
      }
      yield chunk;
    }

    await pipeline(
      await zip.read(file.name),
      csvRows(),
      toCopyText,
      staging.copyInto(file.table, file.columns),
    );

    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    this.logger.log(
      `${file.name}: ${result.imported} imported, ${result.skipped} skipped` +
        `${leftOut > 0 ? `, ${leftOut} of other operators left out` : ''} in ${seconds}s`,
    );
    return result;
  }

  /** Stops the import when so many rows are invalid that something is wrong with the file. */
  private checkResult(file: GtfsFile, { imported, skipped }: FileResult): void {
    const total = imported + skipped;
    if (skipped > MAX_SKIPPED_ROWS && skipped > total * MAX_SKIPPED_SHARE) {
      throw new Error(`${file.name}: ${skipped} of ${total} rows are invalid`);
    }
    if (file.required && imported === 0) {
      throw new Error(`${file.name} has no valid rows`);
    }
  }

  /** The steps that need all the rows: keys, last stops, unused stops and indexes. */
  private async finishTables(
    staging: StagingTimetable,
    result: ImportResult,
    onlySomeOperators: boolean,
  ): Promise<void> {
    const started = Date.now();
    const stopTimes = GTFS_FILES[GTFS_FILES.length - 1];

    // Every other file was checked for repeated ids while it was read.
    await staging.addKeys(async () => {
      const repeated = await staging.run(
        `DELETE FROM stop_times WHERE ctid IN (
           SELECT ctid FROM (
             SELECT ctid, row_number() OVER (
               PARTITION BY trip_id, stop_sequence ORDER BY ctid) AS copy
             FROM stop_times) AS numbered
           WHERE copy > 1)`,
      );
      this.logger.warn(`${stopTimes.name}: ${repeated} repeated rows skipped`);
      result[stopTimes.name].imported -= repeated;
      result[stopTimes.name].skipped += repeated;
      this.checkResult(stopTimes, result[stopTimes.name]);
    });

    // Nobody can board at the last stop of a trip, whether or not the feed says so.
    await staging.run(
      `UPDATE stop_times SET pickup_type = 1
       FROM (SELECT trip_id, max(stop_sequence) AS stop_sequence
             FROM stop_times GROUP BY trip_id) AS last
       WHERE stop_times.trip_id = last.trip_id
         AND stop_times.stop_sequence = last.stop_sequence
         AND stop_times.pickup_type <> 1`,
    );

    if (onlySomeOperators) {
      // stops.txt does not say who serves a stop. A station counts when one of its stops does.
      const unserved = await staging.run(
        `WITH served AS (
           SELECT stop_id, parent_station FROM stops
           WHERE stop_id IN (SELECT stop_id FROM stop_times))
         DELETE FROM stops
         WHERE stop_id NOT IN (SELECT stop_id FROM served)
           AND stop_id NOT IN (
             SELECT parent_station FROM served WHERE parent_station IS NOT NULL)`,
      );
      result['stops.txt'].imported -= unserved;
      this.logger.log(`stops.txt: ${unserved} of other operators left out`);
    }

    await staging.addIndexes();
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    this.logger.log(`Checked and indexed the new timetable in ${seconds}s`);
  }

  /** Only one import runs at a time, so a run that is still open belongs to one that died. */
  private async closeDeadRuns(): Promise<void> {
    await this.prisma.gtfsImport.updateMany({
      where: { status: 'RUNNING' },
      data: {
        status: 'FAILED',
        finishedAt: new Date(),
        error: 'The import stopped before it finished',
      },
    });
  }

  private async finishRun(id: number, data: Prisma.GtfsImportUpdateInput): Promise<void> {
    await this.prisma.gtfsImport.update({
      where: { id },
      data: { ...data, finishedAt: new Date() },
    });
  }
}
