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
    const config = app.get(ConfigService<Env, true>);
    let source = process.argv[2];
    let zipPath: string;
    if (source) {
      // npm runs this in apps/api; INIT_CWD is the folder where the user typed the command.
      zipPath = resolve(process.env.INIT_CWD ?? '', source);
    } else {
      source = config.get('GTFS_STATIC_URL', { infer: true });
      zipPath = DOWNLOAD_PATH;
      logger.log(`Downloading ${source}`);
      await downloadFile(source, zipPath);
    }

    const operators = config.get('GTFS_OPERATORS', { infer: true });
    logger.log(`Importing ${zipPath} (${operators.join(', ') || 'every operator'})`);
    const result = await app.get(GtfsImporterService).importZip(zipPath, source, operators);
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
