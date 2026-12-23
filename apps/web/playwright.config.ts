import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Runs the whole app, as it is after `npm run build`, with test data: the API, the web app and
 * stand-ins for the servers that the data comes from.
 */

// The same .env file as the API. Variables already set in the environment win, as in CI.
const ENV_FILE = resolve(__dirname, '../../.env');
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

// Its own database and Redis database: these tests never touch your imported timetable, nor what
// the tests of the API leave behind.
const database = new URL(
  process.env.TEST_DATABASE_URL ??
    process.env.DATABASE_URL ??
    'postgresql://dublin:dublin@localhost:5432/dublin_transit?schema=public',
);
database.pathname = '/dublin_transit_web_test';
const redis = new URL(
  process.env.TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6379',
);
redis.pathname = '/2';

const WEB = 'http://localhost:3001';
const STAND_INS = 'http://localhost:3002';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: WEB,
    // The whole browser, without a window. The smaller one that Playwright uses by default has no
    // notifications.
    channel: 'chromium',
    // The app is made for phones first.
    viewport: { width: 390, height: 844 },
    trace: 'retain-on-failure',
  },
  // They start one after the other, in this order.
  webServer: [
    {
      name: 'Stand-ins',
      command: 'node e2e/stand-ins.mts',
      url: `${STAND_INS}/health`,
      env: { PORT: '3002' },
    },
    {
      name: 'API',
      // The first command also creates the database.
      command:
        'npx prisma migrate deploy && node dist/gtfs/import-gtfs.cli.js && node dist/main.js',
      cwd: '../api',
      url: 'http://localhost:3000/health',
      env: {
        NODE_ENV: 'production',
        PORT: '3000',
        WEB_ORIGIN: WEB,
        DATABASE_URL: database.href,
        REDIS_URL: redis.href,
        GTFS_STATIC_URL: `${STAND_INS}/timetable.zip`,
        GTFS_OPERATORS: '',
        GTFSR_TRIP_UPDATES_URL: `${STAND_INS}/live-buses`,
        // Any key turns on the live times.
        NTA_API_KEY: 'none',
        LUAS_API_URL: `${STAND_INS}/luas`,
      },
    },
    {
      name: 'Web app',
      command: 'npm start',
      url: WEB,
      env: { NODE_ENV: 'production' },
    },
  ],
});
