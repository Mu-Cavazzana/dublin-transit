import { resolve } from 'node:path';
import { Logger, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { validateEnv } from '../config/env.validation';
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
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [resolve(__dirname, '../../../../.env')],
      validate: validateEnv,
    }),
    PrismaModule,
    LuasModule,
  ],
})
class ImportLuasModule {}

async function main(): Promise<void> {
  const logger = new Logger('ImportLuas');
  const app = await NestFactory.createApplicationContext(ImportLuasModule, {
    logger: ['log', 'warn', 'error'],
  });

  try {
    const result = await app.get(LuasStopsService).refresh();
    logger.log(`Done: ${JSON.stringify(result)}`);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  Logger.error(error instanceof Error ? error.stack : error, 'ImportLuas');
  process.exitCode = 1;
});
