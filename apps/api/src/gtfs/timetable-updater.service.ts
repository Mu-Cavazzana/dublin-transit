import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.validation';
import type { GtfsImport } from '../generated/prisma/client';
import { LuasStopsService } from '../luas/luas-stops.service';
import { PrismaService } from '../prisma/prisma.service';
import { lastDailyTime } from './daily-schedule';
import { downloadFile, type FileVersion } from './download';
import { GtfsImporterService } from './gtfs-importer.service';

/** Keeps the timetable and the Luas stops the same as their sources. */
@Injectable()
export class TimetableUpdaterService {
  private readonly logger = new Logger(TimetableUpdaterService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
    private readonly importer: GtfsImporterService,
    private readonly luasStops: LuasStopsService,
  ) {}

  /**
   * True when today's check for a new timetable did not run yet, or when GTFS_OPERATORS changed
   * since the last import. Today starts at the time of the daily import.
   */
  async isDue(): Promise<boolean> {
    const current = await this.currentImport();
    return (
      !current?.checkedAt ||
      current.checkedAt < lastDailyTime(new Date()) ||
      !this.hasSameOperators(current)
    );
  }

  /**
   * Downloads the timetable, imports it and updates the Luas stops. With `onlyIfNew`, it leaves
   * the timetable as it is when the source has nothing newer.
   */
  async update({ onlyIfNew = false } = {}): Promise<void> {
    const source = this.config.get('GTFS_STATIC_URL', { infer: true });
    const current = onlyIfNew ? await this.currentImport() : null;
    // With another source or other operators, the same file gives another timetable.
    const known =
      current?.checkedAt && current.source === source && this.hasSameOperators(current)
        ? current
        : null;

    this.logger.log(known ? `Looking for a new version of ${source}` : `Downloading ${source}`);
    const folder = await mkdtemp(join(tmpdir(), 'gtfs-'));
    try {
      const zipPath = join(folder, 'gtfs.zip');
      const checkedAt = new Date();
      const version = await downloadFile(source, zipPath, known ?? undefined);
      if (known && !version) {
        this.logger.log('No new version: the timetable is up to date');
        await this.prisma.gtfsImport.update({ where: { id: known.id }, data: { checkedAt } });
        await this.luasStops.refreshOrLink();
      } else {
        await this.importFile(zipPath, source, version ?? undefined);
      }
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  /** Imports a GTFS zip and links the Luas stops to their platforms in it. */
  async importFile(zipPath: string, source: string, version?: FileVersion): Promise<void> {
    const operators = this.config.get('GTFS_OPERATORS', { infer: true });
    this.logger.log(`Importing ${zipPath} (${operators.join(', ') || 'every operator'})`);
    const result = await this.importer.importZip(zipPath, source, operators, version);
    await this.luasStops.refreshOrLink();
    this.logger.log(`Done: ${JSON.stringify(result)}`);
  }

  /** The import that made the timetable in use. */
  private currentImport(): Promise<GtfsImport | null> {
    return this.prisma.gtfsImport.findFirst({
      where: { status: 'SUCCEEDED' },
      orderBy: { id: 'desc' },
    });
  }

  private hasSameOperators({ operators }: GtfsImport): boolean {
    return operators.join() === this.config.get('GTFS_OPERATORS', { infer: true }).join();
  }
}
