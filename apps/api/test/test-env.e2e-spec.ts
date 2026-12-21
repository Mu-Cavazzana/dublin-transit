import { testDatabaseUrl, testRedisUrl } from './test-env';

describe('end-to-end test services', () => {
  const saved = { ...process.env };

  beforeEach(() => {
    delete process.env.TEST_DATABASE_URL;
    delete process.env.TEST_REDIS_URL;
    process.env.DATABASE_URL =
      'postgresql://dublin:dublin@localhost:5432/dublin_transit?schema=public';
    process.env.REDIS_URL = 'redis://localhost:6379';
  });

  afterAll(() => {
    process.env = saved;
  });

  it('adds _test to the database name', () => {
    expect(testDatabaseUrl().toString()).toBe(
      'postgresql://dublin:dublin@localhost:5432/dublin_transit_test?schema=public',
    );
  });

  it('keeps a database name that already ends with _test', () => {
    process.env.DATABASE_URL = 'postgresql://dublin:dublin@localhost:5432/dublin_transit_test';
    expect(testDatabaseUrl().pathname).toBe('/dublin_transit_test');
  });

  it('refuses a TEST_DATABASE_URL that is not a test database', () => {
    process.env.TEST_DATABASE_URL = 'postgresql://dublin:dublin@localhost:5432/dublin_transit';
    expect(() => testDatabaseUrl()).toThrow(/must end with "_test"/);
  });

  it('uses Redis database 1', () => {
    expect(testRedisUrl().toString()).toBe('redis://localhost:6379/1');
  });
});
