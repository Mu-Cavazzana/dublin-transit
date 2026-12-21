import { type INestApplicationContext, Logger, type Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

/** Runs a command line tool with the services of a Nest module. Exits with 1 when it fails. */
export async function runCli(
  name: string,
  module: Type,
  run: (app: INestApplicationContext, logger: Logger) => Promise<void>,
): Promise<void> {
  const logger = new Logger(name);
  try {
    const app = await NestFactory.createApplicationContext(module, {
      logger: ['log', 'warn', 'error'],
    });
    try {
      await run(app, logger);
    } finally {
      await app.close();
    }
  } catch (error) {
    logger.error(error instanceof Error ? error.stack : error);
    process.exitCode = 1;
  }
}
