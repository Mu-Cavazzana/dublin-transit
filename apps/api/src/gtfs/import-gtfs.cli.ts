import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { runCli } from '../cli';
import { loadConfig } from '../config/config.module';
import { PrismaModule } from '../prisma/prisma.module';
import { GtfsModule } from './gtfs.module';
import { TimetableUpdaterService } from './timetable-updater.service';

/**
 * Imports the static GTFS timetable into PostgreSQL, then updates the Luas stops and links
 * them to their platforms in the new timetable.
 *
 * Usage:
 *   npm run gtfs:import -w apps/api                 # download GTFS_STATIC_URL, then import
 *   npm run gtfs:import -w apps/api -- ./feed.zip   # import a local zip
 */
@Module({
  imports: [loadConfig(), PrismaModule, GtfsModule],
})
class ImportGtfsModule {}

void runCli('ImportGtfs', ImportGtfsModule, async (app) => {
  const updater = app.get(TimetableUpdaterService);
  const file = process.argv[2];
  if (file) {
    // npm runs this in apps/api; INIT_CWD is the folder where the user typed the command.
    await updater.importFile(resolve(process.env.INIT_CWD ?? '', file), file);
  } else {
    await updater.update();
  }
});
