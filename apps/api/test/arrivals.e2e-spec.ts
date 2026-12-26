import type { StopArrivals } from '@dublin-transit/contract';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type Redis from 'ioredis';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import type { RealtimeFeed } from '../src/realtime/gtfs-realtime-decoder';
import {
  FEED_TIMESTAMP_KEY,
  LAST_PREDICTION_PREFIX,
  RealtimeCacheService,
  TRIP_UPDATES_KEY,
} from '../src/realtime/realtime-cache.service';
import { REDIS_CLIENT } from '../src/redis/redis.constants';

// Thursday 17 December 2026, 10:00 in Dublin (GMT in winter).
const NOW = Date.parse('2026-12-17T10:00:00Z');
const hms = (h: number, m: number) => h * 3600 + m * 60;

/** T1 is four minutes late. */
const feed: RealtimeFeed = {
  timestamp: NOW / 1000 - 30,
  tripUpdates: [
    {
      tripId: 'E2E_T1',
      routeId: 'E2E_ROUTE',
      startDate: '20261217',
      scheduleRelationship: 'SCHEDULED',
      delay: null,
      timestamp: null,
      stopTimeUpdates: [
        {
          stopSequence: 2,
          stopId: null,
          arrival: { delay: 240, time: null },
          departure: null,
          scheduleRelationship: 'SCHEDULED',
        },
      ],
    },
  ],
};

// Needs PostgreSQL and Redis running with migrations applied (`docker compose up -d`).
describe('GET /stops/:id/arrivals (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: Redis;

  async function clean(): Promise<void> {
    await prisma.agency.deleteMany({ where: { id: { startsWith: 'E2E_' } } });
    await prisma.stop.deleteMany({ where: { id: { startsWith: 'E2E_' } } });
    await prisma.calendar.deleteMany({ where: { serviceId: { startsWith: 'E2E_' } } });
    const lastPredictions = await redis.keys(`${LAST_PREDICTION_PREFIX}*`);
    await redis.del(TRIP_UPDATES_KEY, FEED_TIMESTAMP_KEY, ...lastPredictions);
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    redis = app.get(REDIS_CLIENT);
    await clean();

    // A station with one platform, served by two trips of the same route.
    await prisma.agency.create({
      data: {
        id: 'E2E_AGENCY',
        name: 'Test',
        url: 'https://example.test',
        timezone: 'Europe/Dublin',
      },
    });
    await prisma.route.create({
      data: { id: 'E2E_ROUTE', agencyId: 'E2E_AGENCY', shortName: '46A', type: 3 },
    });
    await prisma.stop.createMany({
      data: [
        { id: 'E2E_STATION', name: 'Test Station', lat: 53.35, lon: -6.26, locationType: 1 },
        {
          id: 'E2E_PLATFORM',
          name: 'Test Station, platform 1',
          lat: 53.35,
          lon: -6.26,
          parentStation: 'E2E_STATION',
        },
        { id: 'E2E_FIRST', name: 'Where T1 starts', lat: 53.34, lon: -6.26 },
      ],
    });
    await prisma.calendar.create({
      data: {
        serviceId: 'E2E_WEEKDAY',
        monday: true,
        tuesday: true,
        wednesday: true,
        thursday: true,
        friday: true,
        saturday: false,
        sunday: false,
        startDate: new Date('2026-01-01'),
        endDate: new Date('2027-12-31'),
      },
    });
    await prisma.trip.createMany({
      data: ['E2E_T1', 'E2E_T2'].map((id) => ({
        id,
        routeId: 'E2E_ROUTE',
        serviceId: 'E2E_WEEKDAY',
        headsign: 'Dun Laoghaire',
      })),
    });
    await prisma.stopTime.createMany({
      data: [
        { tripId: 'E2E_T1', stopSequence: 1, stopId: 'E2E_FIRST', arrival: hms(9, 50) },
        { tripId: 'E2E_T1', stopSequence: 4, stopId: 'E2E_PLATFORM', arrival: hms(10, 10) },
        { tripId: 'E2E_T2', stopSequence: 4, stopId: 'E2E_PLATFORM', arrival: hms(10, 12) },
      ].map(({ arrival, ...row }) => ({
        ...row,
        arrivalSeconds: arrival,
        departureSeconds: arrival,
      })),
    });
  });

  beforeEach(async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    await app.get(RealtimeCacheService).saveFeed(feed);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await clean();
    await app.close();
  });

  it('returns the next arrivals at a station, with realtime delays', async () => {
    const response = await request(app.getHttpServer())
      .get('/stops/E2E_STATION/arrivals')
      .expect(200);

    expect(response.body).toEqual({
      stop: {
        id: 'E2E_STATION',
        code: null,
        name: 'Test Station',
        lat: 53.35,
        lon: -6.26,
        isStation: true,
      },
      luas: null,
      generatedAt: '2026-12-17T10:00:00.000Z',
      realtimeUpdatedAt: '2026-12-17T09:59:30.000Z',
      arrivals: [
        {
          tripId: 'E2E_T2',
          route: { id: 'E2E_ROUTE', shortName: '46A', longName: null, type: 3 },
          headsign: 'Dun Laoghaire',
          direction: null,
          status: 'scheduled',
          scheduledArrival: '2026-12-17T10:12:00.000Z',
          expectedArrival: '2026-12-17T10:12:00.000Z',
          delaySeconds: null,
          minutes: 12,
          noSignal: null,
        },
        {
          tripId: 'E2E_T1',
          route: { id: 'E2E_ROUTE', shortName: '46A', longName: null, type: 3 },
          headsign: 'Dun Laoghaire',
          direction: null,
          status: 'realtime',
          scheduledArrival: '2026-12-17T10:10:00.000Z',
          expectedArrival: '2026-12-17T10:14:00.000Z',
          delaySeconds: 240,
          minutes: 14,
          noSignal: null,
        },
      ],
      nextScheduled: null,
    });
  });

  it('says what is known about a bus that lost its live signal', async () => {
    const later = NOW + 5 * 60_000;
    jest.spyOn(Date, 'now').mockReturnValue(later);
    await app.get(RealtimeCacheService).saveFeed({ timestamp: later / 1000, tripUpdates: [] });

    const response = await request(app.getHttpServer())
      .get('/stops/E2E_PLATFORM/arrivals')
      .expect(200);

    const { arrivals } = response.body as StopArrivals;
    expect(arrivals[0]).toMatchObject({
      tripId: 'E2E_T1',
      status: 'scheduled',
      expectedArrival: '2026-12-17T10:10:00.000Z',
      noSignal: { lastSeenAt: '2026-12-17T09:59:30.000Z', delaySeconds: 240 },
    });
    // The other one has not left its first stop.
    expect(arrivals[1]).toMatchObject({ tripId: 'E2E_T2', status: 'scheduled', noSignal: null });
  });

  it('tells a platform from a station', async () => {
    const response = await request(app.getHttpServer())
      .get('/stops/E2E_PLATFORM/arrivals')
      .expect(200);

    expect((response.body as StopArrivals).stop.isStation).toBe(false);
  });

  it('does not mix up the same trip on two service days', async () => {
    const { tripUpdates, timestamp } = feed;
    const yesterday = { ...tripUpdates[0], startDate: '20261216', stopTimeUpdates: [], delay: 900 };
    await app
      .get(RealtimeCacheService)
      .saveFeed({ timestamp, tripUpdates: [...tripUpdates, yesterday] });

    const response = await request(app.getHttpServer())
      .get('/stops/E2E_PLATFORM/arrivals')
      .expect(200);

    const { arrivals } = response.body as StopArrivals;
    expect(arrivals.find((arrival) => arrival.tripId === 'E2E_T1')).toMatchObject({
      status: 'realtime',
      delaySeconds: 240,
    });
  });

  it('leaves out a bus that riders cannot board', async () => {
    const id = { tripId_stopSequence: { tripId: 'E2E_T2', stopSequence: 4 } };
    await prisma.stopTime.update({ where: id, data: { pickupType: 1 } });

    const response = await request(app.getHttpServer())
      .get('/stops/E2E_PLATFORM/arrivals')
      .expect(200);

    const { arrivals } = response.body as StopArrivals;
    expect(arrivals.map((arrival) => arrival.tripId)).toEqual(['E2E_T1']);
    await prisma.stopTime.update({ where: id, data: { pickupType: 0 } });
  });

  it('says when the next bus that riders can board comes, after hours without any', async () => {
    // Friday evening: the next weekday is Monday. The first bus then ends its trip here.
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-18T20:00:00Z'));
    const id = { tripId_stopSequence: { tripId: 'E2E_T1', stopSequence: 4 } };
    await prisma.stopTime.update({ where: id, data: { pickupType: 1 } });

    const response = await request(app.getHttpServer())
      .get('/stops/E2E_STATION/arrivals')
      .expect(200);

    const { arrivals, nextScheduled } = response.body as StopArrivals;
    expect(arrivals).toEqual([]);
    expect(nextScheduled).toEqual({
      route: { id: 'E2E_ROUTE', shortName: '46A', longName: null, type: 3 },
      headsign: 'Dun Laoghaire',
      scheduledArrival: '2026-12-21T10:12:00.000Z',
    });
    await prisma.stopTime.update({ where: id, data: { pickupType: 0 } });
  });

  describe('at a stop with many kinds of trips', () => {
    const calendar = (serviceId: string, startDate: string, endDate: string) => ({
      serviceId,
      monday: true,
      tuesday: true,
      wednesday: true,
      thursday: true,
      friday: true,
      saturday: true,
      sunday: true,
      startDate: new Date(startDate),
      endDate: new Date(endDate),
    });
    const trips = [
      { id: 'E2E_LEFT', serviceId: 'E2E_CURRENT', time: hms(9, 49) },
      { id: 'E2E_NEXT', serviceId: 'E2E_CURRENT', time: hms(10, 1), stopHeadsign: 'City Centre' },
      { id: 'E2E_LAST_IN_WINDOW', serviceId: 'E2E_CURRENT', time: hms(12, 0) },
      { id: 'E2E_PAST_WINDOW', serviceId: 'E2E_CURRENT', time: hms(12, 1) },
      { id: 'E2E_EXPIRED', serviceId: 'E2E_ENDED_YESTERDAY', time: hms(10, 30) },
      { id: 'E2E_FUTURE', serviceId: 'E2E_STARTS_TOMORROW', time: hms(10, 30) },
      { id: 'E2E_AFTER_MIDNIGHT', serviceId: 'E2E_STARTS_TOMORROW', time: hms(0, 20) },
    ];

    const listTrips = async () => {
      const response = await request(app.getHttpServer())
        .get('/stops/E2E_STREET/arrivals')
        .expect(200);
      return (response.body as StopArrivals).arrivals.map(({ tripId, headsign }) => [
        tripId,
        headsign,
      ]);
    };

    beforeAll(async () => {
      await prisma.stop.create({
        data: { id: 'E2E_STREET', name: 'Test Street', lat: 53.36, lon: -6.27 },
      });
      await prisma.calendar.createMany({
        data: [
          calendar('E2E_CURRENT', '2026-12-17', '2026-12-17'),
          calendar('E2E_ENDED_YESTERDAY', '2026-01-01', '2026-12-16'),
          calendar('E2E_STARTS_TOMORROW', '2026-12-18', '2027-12-31'),
        ],
      });
      await prisma.trip.createMany({
        data: trips.map(({ id, serviceId }) => ({
          id,
          serviceId,
          routeId: 'E2E_ROUTE',
          headsign: 'Dun Laoghaire',
        })),
      });
      await prisma.stopTime.createMany({
        data: trips.map(({ id, time, stopHeadsign }) => ({
          tripId: id,
          stopId: 'E2E_STREET',
          stopSequence: 1,
          arrivalSeconds: time,
          departureSeconds: time,
          stopHeadsign,
        })),
      });
    });

    it('lists the next two hours of the services that run today', async () => {
      expect(await listTrips()).toEqual([
        ['E2E_NEXT', 'City Centre'],
        ['E2E_LAST_IN_WINDOW', 'Dun Laoghaire'],
      ]);
    });

    it('lists the first trips of tomorrow before midnight', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-17T23:50:00Z'));

      expect(await listTrips()).toEqual([['E2E_AFTER_MIDNIGHT', 'Dun Laoghaire']]);
    });
  });

  it('honours the limit', async () => {
    const response = await request(app.getHttpServer())
      .get('/stops/E2E_PLATFORM/arrivals?limit=1')
      .expect(200);

    expect((response.body as { arrivals: unknown[] }).arrivals).toHaveLength(1);
  });

  it('shows the timetable while Redis is down', async () => {
    redis.disconnect();

    const response = await request(app.getHttpServer()).get('/stops/E2E_STATION/arrivals');
    await redis.connect();

    expect(response.status).toBe(200);
    const { realtimeUpdatedAt, arrivals } = response.body as StopArrivals;
    expect(realtimeUpdatedAt).toBeNull();
    expect(arrivals.map(({ tripId, status }) => [tripId, status])).toEqual([
      ['E2E_T1', 'scheduled'],
      ['E2E_T2', 'scheduled'],
    ]);
  });

  it('answers 400 for an invalid limit', async () => {
    await request(app.getHttpServer()).get('/stops/E2E_STATION/arrivals?limit=0').expect(400);
    await request(app.getHttpServer()).get('/stops/E2E_STATION/arrivals?limit=abc').expect(400);
  });

  it('answers 404 for an unknown stop', async () => {
    await request(app.getHttpServer()).get('/stops/E2E_UNKNOWN/arrivals').expect(404);
  });
});
