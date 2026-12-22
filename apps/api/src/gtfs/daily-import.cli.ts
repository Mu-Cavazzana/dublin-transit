import { setTimeout as sleep } from 'node:timers/promises';
import { Module } from '@nestjs/common';
import { runCli } from '../cli';
import { loadConfig } from '../config/config.module';
import { PrismaModule } from '../prisma/prisma.module';
import { DailyImportService } from './daily-import.service';
import { GtfsModule } from './gtfs.module';

const CHECK_EVERY_MS = 60_000;

/**
 * Keeps the timetable up to date. It runs until it is stopped: the daily-import service of
 * docker-compose.prod.yml.
 */
@Module({
  imports: [loadConfig(), PrismaModule, GtfsModule],
})
class DailyImportModule {}

void runCli('DailyImport', DailyImportModule, async (app, logger) => {
  const daily = app.get(DailyImportService);
  logger.log('Looking for a new timetable every day at 4:30 in Dublin');
  for (;;) {
    await daily.check();
    await sleep(CHECK_EVERY_MS);
  }
});
