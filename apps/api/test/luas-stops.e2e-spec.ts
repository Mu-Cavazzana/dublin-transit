import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type Redis from 'ioredis';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import type { StopArrivals } from '../src/arrivals/arrivals.service';
import { forecastKey, UNREACHABLE_KEY } from '../src/luas/luas-forecast.service';
import { LuasModule } from '../src/luas/luas.module';
import { LuasStopsService } from '../src/luas/luas-stops.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { REDIS_CLIENT } from '../src/redis/redis.constants';
import type { StopList } from '../src/stops/stops.service';

// A made-up Luas line in the Atlantic, far from any real stop, so imported data cannot interfere.
const LUAS_XML =
  '<stops><line name="Luas Green Line">' +
  '<stop abrev="ZQA" isParkRide="0" isCycleRide="1" lat="50.1" long="-20.0">Zzqx Luas Alpha</stop>' +
  '<stop abrev="ZQB" isParkRide="1" isCycleRide="0" lat="50.12" long="-20.0">Zzqx Luas Beta</stop>' +
  '</line></stops>';
const FORECAST_XML =
  '<stopInfo created="2026-12-17T10:00:00" stop="Zzqx Luas Alpha" stopAbv="ZQA">' +
  '<message>Green Line services operating normally</message>' +
  '<direction name="Inbound"><tram dueMins="5" destination="Alpha" /></direction>' +
  '<direction name="Outbound"><tram dueMins="DUE" destination="Beta" />' +
  '<tram dueMins="12" destination="Beta" /></direction></stopInfo>';

/** Answers like the Luas API: the stop list, or the forecast of Alpha. */
const luasApi = (input: string | URL | Request) =>
  Promise.resolve(
    new Response(
      String(input instanceof Request ? input.url : input).includes('action=forecast')
        ? FORECAST_XML
        : LUAS_XML,
    ),
  );

// Thursday 17 December 2026, 10:00 in Dublin (GMT in winter).
const NOW = Date.parse('2026-12-17T10:00:00Z');
const hms = (h: number, m: number) => h * 3600 + m * 60;

// Needs PostgreSQL and Redis running with migrations applied (`docker compose up -d`).
// Replaces every Luas stop, so it runs on the test database only (see test-env.ts).
describe('Luas stops (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let luas: LuasStopsService;
  let redis: Redis;

  async function clean(): Promise<void> {
    await prisma.luasStop.deleteMany();
    await redis.del(forecastKey('ZQA'), forecastKey('ZQB'), UNREACHABLE_KEY);
    await prisma.agency.deleteMany({ where: { id: { startsWith: 'E2E_LUAS_' } } });
    await prisma.stop.deleteMany({ where: { id: { startsWith: 'E2E_LUAS_' } } });
    await prisma.calendar.deleteMany({ where: { serviceId: { startsWith: 'E2E_LUAS_' } } });
  }

  const pickable = (body: unknown) =>
    (body as StopList).stops.filter((stop) => stop.id.startsWith('E2E_LUAS_'));

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule, LuasModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    luas = app.get(LuasStopsService);
    redis = app.get(REDIS_CLIENT);
    await clean();

    // Alpha has one platform per direction; Beta has one; a bus stop sits next to Alpha.
    await prisma.agency.create({
      data: {
        id: 'E2E_LUAS_AGENCY',
        name: 'Luas',
        url: 'https://example.test',
        timezone: 'Europe/Dublin',
      },
    });
    await prisma.route.createMany({
      data: [
        { id: 'E2E_LUAS_GREEN', agencyId: 'E2E_LUAS_AGENCY', shortName: 'Green', type: 0 },
        { id: 'E2E_LUAS_BUS', agencyId: 'E2E_LUAS_AGENCY', shortName: '46A', type: 3 },
      ],
    });
    await prisma.stop.createMany({
      data: [
        { id: 'E2E_LUAS_A1', code: '990101', name: 'Zzqx Luas Alpha', lat: 50.1001, lon: -20.0 },
        { id: 'E2E_LUAS_A2', code: '990101', name: 'Zzqx Luas Alpha', lat: 50.0999, lon: -20.0 },
        { id: 'E2E_LUAS_B1', code: '990102', name: 'Zzqx Luas Beta', lat: 50.12, lon: -20.0 },
        {
          id: 'E2E_LUAS_BUS1',
          code: '990103',
          name: 'Zzqx Luas Alpha Bus',
          lat: 50.1,
          lon: -20.001,
        },
      ],
    });
    await prisma.calendar.create({
      data: {
        serviceId: 'E2E_LUAS_DAILY',
        monday: true,
        tuesday: true,
        wednesday: true,
        thursday: true,
        friday: true,
        saturday: true,
        sunday: true,
        startDate: new Date('2026-01-01'),
        endDate: new Date('2027-12-31'),
      },
    });
    await prisma.trip.createMany({
      data: [
        { id: 'E2E_LUAS_OUT', routeId: 'E2E_LUAS_GREEN', headsign: 'Beta' },
        { id: 'E2E_LUAS_IN', routeId: 'E2E_LUAS_GREEN', headsign: 'Alpha' },
        { id: 'E2E_LUAS_BUS_TRIP', routeId: 'E2E_LUAS_BUS', headsign: 'Town' },
      ].map((trip) => ({ ...trip, serviceId: 'E2E_LUAS_DAILY' })),
    });
    await prisma.stopTime.createMany({
      data: [
        { tripId: 'E2E_LUAS_OUT', stopSequence: 1, stopId: 'E2E_LUAS_A1', time: hms(10, 5) },
        { tripId: 'E2E_LUAS_OUT', stopSequence: 2, stopId: 'E2E_LUAS_B1', time: hms(10, 8) },
        { tripId: 'E2E_LUAS_IN', stopSequence: 1, stopId: 'E2E_LUAS_B1', time: hms(10, 1) },
        { tripId: 'E2E_LUAS_IN', stopSequence: 2, stopId: 'E2E_LUAS_A2', time: hms(10, 4) },
        { tripId: 'E2E_LUAS_BUS_TRIP', stopSequence: 1, stopId: 'E2E_LUAS_BUS1', time: hms(10, 6) },
      ].map(({ time, ...row }) => ({ ...row, arrivalSeconds: time, departureSeconds: time })),
    });

    jest.spyOn(globalThis, 'fetch').mockImplementation(luasApi);
    await luas.refresh();
  });

  afterEach(() => {
    jest.spyOn(Date, 'now').mockRestore();
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await clean();
    await app.close();
  });

  it('stores the Luas stops and links each to its platforms', async () => {
    const stops = await prisma.luasStop.findMany({
      orderBy: { code: 'asc' },
      include: { platforms: { orderBy: { stopId: 'asc' } } },
    });

    expect(stops).toEqual([
      {
        code: 'ZQA',
        name: 'Zzqx Luas Alpha',
        line: 'green',
        lat: 50.1,
        lon: -20,
        parkRide: false,
        cycleRide: true,
        platforms: [
          { stopId: 'E2E_LUAS_A1', luasCode: 'ZQA' },
          { stopId: 'E2E_LUAS_A2', luasCode: 'ZQA' },
        ],
      },
      {
        code: 'ZQB',
        name: 'Zzqx Luas Beta',
        line: 'green',
        lat: 50.12,
        lon: -20,
        parkRide: true,
        cycleRide: false,
        platforms: [{ stopId: 'E2E_LUAS_B1', luasCode: 'ZQB' }],
      },
    ]);
  });

  it('lists a Luas stop once in a search, with its line', async () => {
    const response = await request(app.getHttpServer()).get('/stops?q=zzqx luas').expect(200);

    expect(pickable(response.body)).toEqual([
      {
        id: 'E2E_LUAS_A1',
        code: '990101',
        name: 'Zzqx Luas Alpha',
        lat: 50.1001,
        lon: -20,
        isStation: true,
        luas: { code: 'ZQA', line: 'green' },
      },
      {
        id: 'E2E_LUAS_BUS1',
        code: '990103',
        name: 'Zzqx Luas Alpha Bus',
        lat: 50.1,
        lon: -20.001,
        isStation: false,
        luas: null,
      },
      {
        id: 'E2E_LUAS_B1',
        code: '990102',
        name: 'Zzqx Luas Beta',
        lat: 50.12,
        lon: -20,
        isStation: true,
        luas: { code: 'ZQB', line: 'green' },
      },
    ]);
  });

  it('lists a Luas stop once on the map', async () => {
    const response = await request(app.getHttpServer())
      .get('/stops?bbox=-20.1,50.0,-19.9,50.2')
      .expect(200);

    expect(pickable(response.body).map((stop) => stop.id)).toEqual([
      'E2E_LUAS_A1',
      'E2E_LUAS_BUS1',
      'E2E_LUAS_B1',
    ]);
  });

  it.each(['E2E_LUAS_A1', 'E2E_LUAS_A2'])(
    'shows the live forecast in both directions from platform %s',
    async (stopId) => {
      jest.spyOn(Date, 'now').mockReturnValue(NOW);

      const response = await request(app.getHttpServer())
        .get(`/stops/${stopId}/arrivals`)
        .expect(200);

      const body = response.body as StopArrivals;
      expect(body.luas).toEqual({
        code: 'ZQA',
        line: 'green',
        source: 'forecast',
        message: 'Green Line services operating normally',
      });
      expect(body.realtimeUpdatedAt).toBe('2026-12-17T10:00:00.000Z');
      expect(
        body.arrivals.map(({ headsign, direction, minutes, status, tripId }) => [
          headsign,
          direction,
          minutes,
          status,
          tripId,
        ]),
      ).toEqual([
        ['Beta', 'outbound', 0, 'realtime', null],
        ['Alpha', 'inbound', 5, 'realtime', null],
        ['Beta', 'outbound', 12, 'realtime', null],
      ]);
      expect(body.arrivals[0].route).toMatchObject({ shortName: 'Green', type: 0 });
    },
  );

  it('falls back to the timetable of both platforms when the Luas API fails', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    await redis.del(forecastKey('ZQA'));
    jest.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('fetch failed'));

    const response = await request(app.getHttpServer())
      .get('/stops/E2E_LUAS_A1/arrivals')
      .expect(200);

    const body = response.body as StopArrivals;
    expect(body.luas).toEqual({
      code: 'ZQA',
      line: 'green',
      source: 'timetable',
      message: null,
    });
    expect(body.arrivals.map((arrival) => arrival.tripId)).toEqual(['E2E_LUAS_IN', 'E2E_LUAS_OUT']);
  });

  it('links the platforms again after a new timetable', async () => {
    await prisma.stop.delete({ where: { id: 'E2E_LUAS_A2' } });

    const result = await luas.linkPlatforms();

    expect(result).toMatchObject({ stops: 2, stopsWithoutPlatforms: 0 });
    const platforms = await prisma.luasPlatform.findMany({ where: { luasCode: 'ZQA' } });
    expect(platforms).toEqual([{ stopId: 'E2E_LUAS_A1', luasCode: 'ZQA' }]);
  });

  it('keeps the stored stops when the Luas API fails', async () => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));

    const result = await luas.refreshOrLink();

    expect(result).toMatchObject({ stops: 2, platforms: 2 });
    await expect(luas.refresh()).rejects.toThrow('Could not reach the Luas API');
  });

  describe('when an update of the stops goes wrong', () => {
    const stored = () =>
      prisma.luasStop.findMany({ orderBy: { code: 'asc' }, include: { platforms: true } });

    it('refuses a list that lost many of the stops of a line', async () => {
      const before = await stored();
      const [, , withoutBeta] = /^(.*?)(<stop abrev="ZQB".*?<\/stop>)/.exec(LUAS_XML)!;
      jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response(LUAS_XML.replace(withoutBeta, '')));

      await expect(luas.refresh()).rejects.toThrow(
        'The Luas list has only 1 of the 2 green line stops',
      );

      expect(await stored()).toEqual(before);
    });

    it('keeps the links when it cannot read the platforms', async () => {
      const before = await stored();
      jest.spyOn(globalThis, 'fetch').mockImplementation(luasApi);
      jest.spyOn(prisma, '$queryRaw').mockRejectedValueOnce(new Error('Connection lost'));

      await expect(luas.refresh()).rejects.toThrow('Connection lost');

      expect(before.flatMap((stop) => stop.platforms)).not.toEqual([]);
      expect(await stored()).toEqual(before);
    });
  });
});
