import { resolve } from 'node:path';
import { Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { type Env, validateEnv } from '../config/env.validation';
import { LuasModule } from '../luas/luas.module';
import { LuasStopsService } from '../luas/luas-stops.service';
import { PrismaModule } from '../prisma/prisma.module';
import { downloadFile } from './download';
import { GtfsImporterService } from './gtfs-importer.service';
import { GtfsModule } from './gtfs.module';

/**
 * Imports the static GTFS timetable into PostgreSQL, then updates the Luas stops and links
 * them to their platforms in the new timetable.
 *
 * Usage:
 *   npm run gtfs:import -w apps/api                 # download GTFS_STATIC_URL, then import
 *   npm run gtfs:import -w apps/api -- ./feed.zip   # import a local zip
 */
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [resolve(__dirname, '../../../../.env')],
      validate: validateEnv,
    }),
    PrismaModule,
    GtfsModule,
    LuasModule,
  ],
})
class ImportGtfsModule {}

const DOWNLOAD_PATH = resolve(__dirname, '../../data/gtfs.zip');

async function main(): Promise<void> {
  const logger = new Logger('ImportGtfs');
  const app = await NestFactory.createApplicationContext(ImportGtfsModule, {
    logger: ['log', 'warn', 'error'],
  });

  try {
    let zipPath = process.argv[2];
    let source = zipPath;
    if (!zipPath) {
      source = app.get(ConfigService<Env, true>).get('GTFS_STATIC_URL', { infer: true });
      logger.log(`Downloading ${source}`);
      await downloadFile(source, DOWNLOAD_PATH);
      zipPath = DOWNLOAD_PATH;
    }

    logger.log(`Importing ${zipPath}`);
    const result = await app.get(GtfsImporterService).importZip(resolve(zipPath), source);
    logger.log(`Done: ${JSON.stringify(result)}`);

    const luas = await app.get(LuasStopsService).refreshOrLink();
    logger.log(`Luas: ${JSON.stringify(luas)}`);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  Logger.error(error instanceof Error ? error.stack : error, 'ImportGtfs');
  process.exitCode = 1;
});
