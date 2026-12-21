import { resolve } from 'node:path';
import { config } from 'dotenv';

// The same .env file the API reads. Variables already set in the environment win, as in CI.
config({ path: resolve(__dirname, '../../../.env'), quiet: true });

/** The end-to-end tests may only touch a database whose name ends with this. */
const TEST_SUFFIX = '_test';
/** Redis database the end-to-end tests use; the API uses database 0. */
const TEST_REDIS_DB = '1';

/**
 * The database the end-to-end tests use: TEST_DATABASE_URL, or DATABASE_URL with `_test` added
 * to the database name. Tests replace the whole timetable, so they never run against the
 * database that holds the imported GTFS.
 */
export function testDatabaseUrl(): URL {
  const raw = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!raw) {
    throw new Error('Set DATABASE_URL (or TEST_DATABASE_URL) to run the end-to-end tests');
  }
  const url = new URL(raw);
  const name = url.pathname.slice(1);
  if (!process.env.TEST_DATABASE_URL && !name.endsWith(TEST_SUFFIX)) {
    url.pathname = `/${name}${TEST_SUFFIX}`;
  }
  const testName = url.pathname.slice(1);
  if (!/^\w+$/.test(testName) || !testName.endsWith(TEST_SUFFIX)) {
    throw new Error(
      `Refusing to run the end-to-end tests on database "${testName}": its name must end with "${TEST_SUFFIX}"`,
    );
  }
  return url;
}

/** TEST_REDIS_URL, or REDIS_URL pointed at Redis database 1. */
export function testRedisUrl(): URL {
  const raw = process.env.TEST_REDIS_URL ?? process.env.REDIS_URL;
  if (!raw) {
    throw new Error('Set REDIS_URL (or TEST_REDIS_URL) to run the end-to-end tests');
  }
  const url = new URL(raw);
  if (!process.env.TEST_REDIS_URL) {
    url.pathname = `/${TEST_REDIS_DB}`;
  }
  return url;
}

/** Points the API at the test database and Redis. Run before AppModule reads its config. */
export function useTestServices(): void {
  process.env.DATABASE_URL = testDatabaseUrl().toString();
  process.env.REDIS_URL = testRedisUrl().toString();
}
