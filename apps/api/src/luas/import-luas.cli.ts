import { Module } from '@nestjs/common';
import { runCli } from '../cli';
import { loadConfig } from '../config/config.module';
import { PrismaModule } from '../prisma/prisma.module';
import { LuasModule } from './luas.module';
import { LuasStopsService } from './luas-stops.service';

/**
 * Downloads the Luas stop list and links each stop to its platforms in the GTFS timetable.
 * The GTFS import already does this; run it alone to pick up a change to the Luas stops.
 *
 * Usage:
 *   npm run luas:import -w apps/api
 */
@Module({
  imports: [loadConfig(), PrismaModule, LuasModule],
})
class ImportLuasModule {}

void runCli('ImportLuas', ImportLuasModule, async (app, logger) => {
  const result = await app.get(LuasStopsService).refresh();
  logger.log(`Done: ${JSON.stringify(result)}`);
});
