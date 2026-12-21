import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { testDatabaseUrl } from './test-env';

/** Creates the test database if it is missing and applies the migrations to it. */
export default async function globalSetup(): Promise<void> {
  const url = testDatabaseUrl();
  const name = url.pathname.slice(1);

  // Connect to the server's default database to create the test one.
  const server = new URL(url);
  server.pathname = '/postgres';
  server.search = '';
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: server.toString() }),
  });
  try {
    const [{ exists }] = await prisma.$queryRaw<{ exists: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = ${name}) AS "exists"`;
    if (!exists) {
      // CREATE DATABASE takes no parameters; testDatabaseUrl() only allows \w characters.
      await prisma.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    }
  } finally {
    await prisma.$disconnect();
  }

  execSync('npx prisma migrate deploy', {
    cwd: resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: url.toString() },
    stdio: 'pipe',
  });
}
