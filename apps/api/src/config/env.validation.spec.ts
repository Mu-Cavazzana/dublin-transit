import { validateEnv } from './env.validation';

describe('validateEnv', () => {
  const validEnv = {
    DATABASE_URL: 'postgresql://dublin:dublin@localhost:5432/dublin_transit',
    REDIS_URL: 'redis://localhost:6379',
  };

  it('applies defaults for optional variables', () => {
    expect(validateEnv(validEnv)).toEqual({
      ...validEnv,
      NODE_ENV: 'development',
      PORT: 3000,
      WEB_ORIGIN: ['http://localhost:3001'],
      GTFS_STATIC_URL: 'https://www.transportforireland.ie/transitData/Data/GTFS_Realtime.zip',
      GTFS_OPERATORS: ['Dublin Bus', 'Go-Ahead', 'Luas'],
      GTFSR_TRIP_UPDATES_URL: 'https://api.nationaltransport.ie/gtfsr/v2/TripUpdates',
      GTFSR_POLL_INTERVAL_SECONDS: 60,
      LUAS_API_URL: 'https://luasforecasts.rpa.ie/xml/get.ashx',
    });
  });

  it('coerces PORT from a string', () => {
    expect(validateEnv({ ...validEnv, PORT: '8080' }).PORT).toBe(8080);
  });

  it('rejects a missing DATABASE_URL', () => {
    expect(() => validateEnv({ REDIS_URL: validEnv.REDIS_URL })).toThrow(/DATABASE_URL/);
  });

  it('rejects a DATABASE_URL that is not PostgreSQL', () => {
    expect(() => validateEnv({ ...validEnv, DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('rejects a poll interval that breaks the limit of the NTA, and says why', () => {
    const poll = (seconds: string) =>
      validateEnv({ ...validEnv, GTFSR_POLL_INTERVAL_SECONDS: seconds });

    expect(() => poll('59')).toThrow(/one request every 60 seconds[^]*GTFSR_POLL_INTERVAL_SECONDS/);
    expect(poll('60').GTFSR_POLL_INTERVAL_SECONDS).toBe(60);
  });

  it('splits WEB_ORIGIN into a list of origins', () => {
    expect(
      validateEnv({ ...validEnv, WEB_ORIGIN: 'http://localhost:3001, https://transit.example' })
        .WEB_ORIGIN,
    ).toEqual(['http://localhost:3001', 'https://transit.example']);
  });

  it('takes only the origin of each address, as browsers send it', () => {
    expect(
      validateEnv({
        ...validEnv,
        WEB_ORIGIN: 'https://transit.example/, https://Other.example/app',
      }).WEB_ORIGIN,
    ).toEqual(['https://transit.example', 'https://other.example']);
  });

  it('imports the Dublin operators unless GTFS_OPERATORS says otherwise', () => {
    const operators = (value?: string) =>
      validateEnv({ ...validEnv, GTFS_OPERATORS: value }).GTFS_OPERATORS;

    expect(operators()).toEqual(['Dublin Bus', 'Go-Ahead', 'Luas']);
    expect(operators('Irish Rail, Luas')).toEqual(['Irish Rail', 'Luas']);
    // Empty means every operator in the feed.
    expect(operators('')).toEqual([]);
  });

  it('rejects a WEB_ORIGIN that is not a URL', () => {
    expect(() => validateEnv({ ...validEnv, WEB_ORIGIN: 'localhost' })).toThrow(/WEB_ORIGIN/);
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(() => validateEnv({ ...validEnv, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });
});
