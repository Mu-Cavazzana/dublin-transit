import { createECDH, randomBytes } from 'node:crypto';
import type { Alert, AlertKey, NewBusAlert, NewTramAlert } from '@dublin-transit/contract';
import { type INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type Redis from 'ioredis';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AlertWorkerService } from '../src/alerts/alert-worker.service';
import { PushClient } from '../src/alerts/push.client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { forecastKey, UNREACHABLE_KEY } from '../src/luas/luas-forecast.service';
import { LuasClient, LuasUnreachableError } from '../src/luas/luas.client';
import type { LuasTram } from '../src/luas/luas-xml';
import { PrismaService } from '../src/prisma/prisma.service';
import type { RealtimeTripUpdate } from '../src/realtime/gtfs-realtime-decoder';
import {
  FEED_TIMESTAMP_KEY,
  RealtimeCacheService,
  TRIP_UPDATES_KEY,
} from '../src/realtime/realtime-cache.service';
import { REDIS_CLIENT } from '../src/redis/redis.constants';

// Thursday 17 December 2026, 10:00 in Dublin (GMT in winter).
const NOW = Date.parse('2026-12-17T10:00:00Z');
const hms = (h: number, m: number) => h * 3600 + m * 60;
const at = (time: string) => `2026-12-17T${time}:00.000Z`;

const browser = createECDH('prime256v1');
const keys = {
  p256dh: browser.generateKeys('base64url'),
  auth: randomBytes(16).toString('base64url'),
};
const phone = { endpoint: 'https://fcm.googleapis.com/fcm/send/phone', keys };
const laptop = { endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/laptop', keys };

/** The buses of the test, by their time at the stop. */
const TRIPS = [
  { id: 'E2E_1020', arrival: hms(10, 20) },
  { id: 'E2E_1025', arrival: hms(10, 25) },
  { id: 'E2E_1030', arrival: hms(10, 30) },
  { id: 'E2E_1035', arrival: hms(10, 35) },
  { id: 'E2E_1040', arrival: hms(10, 40) },
  { id: 'E2E_1045', arrival: hms(10, 45) },
  { id: 'E2E_1300', arrival: hms(13, 0) },
  { id: 'E2E_LAST_STOP', arrival: hms(10, 20), pickupType: 1 },
  { id: 'E2E_SATURDAY', arrival: hms(10, 20), serviceId: 'E2E_SATURDAY' },
  { id: 'E2E_TRAM', arrival: hms(10, 20), routeId: 'E2E_LUAS' },
];

const LUAS_CODE = 'E2E';

// Needs PostgreSQL and Redis running with migrations applied (`docker compose up -d`).
describe('Time to leave alerts (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let redis: Redis;
  const push = { send: jest.fn<ReturnType<PushClient['send']>, Parameters<PushClient['send']>>() };
  const luas = { fetchForecast: jest.fn<ReturnType<LuasClient['fetchForecast']>, [string]>() };

  const clearLiveTimes = () =>
    redis.del(TRIP_UPDATES_KEY, FEED_TIMESTAMP_KEY, forecastKey(LUAS_CODE), UNREACHABLE_KEY);

  async function clean(): Promise<void> {
    await prisma.alert.deleteMany();
    await prisma.agency.deleteMany({ where: { id: { startsWith: 'E2E_' } } });
    await prisma.stop.deleteMany({ where: { id: { startsWith: 'E2E_' } } });
    await prisma.calendar.deleteMany({ where: { serviceId: { startsWith: 'E2E_' } } });
    await prisma.luasStop.deleteMany({ where: { code: LUAS_CODE } });
    await clearLiveTimes();
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PushClient)
      .useValue(push)
      .overrideProvider(LuasClient)
      .useValue(luas)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    redis = app.get(REDIS_CLIENT);
    await clean();

    await prisma.agency.create({
      data: { id: 'E2E_AGENCY', name: 'Test', url: 'https://x.test', timezone: 'Europe/Dublin' },
    });
    await prisma.route.createMany({
      data: [
        { id: 'E2E_ROUTE', agencyId: 'E2E_AGENCY', shortName: '46A', type: 3 },
        { id: 'E2E_LUAS', agencyId: 'E2E_AGENCY', shortName: 'Green', type: 0 },
      ],
    });
    await prisma.stop.createMany({
      data: [
        { id: 'E2E_STATION', name: 'Test Station', lat: 53.35, lon: -6.26, locationType: 1 },
        {
          id: 'E2E_STOP',
          name: 'Test Street',
          lat: 53.35,
          lon: -6.26,
          parentStation: 'E2E_STATION',
        },
        { id: 'E2E_PLATFORM', name: 'Ranelagh', lat: 53.33, lon: -6.26 },
      ],
    });
    await prisma.luasStop.create({
      data: {
        code: LUAS_CODE,
        name: 'Ranelagh',
        line: 'green',
        lat: 53.33,
        lon: -6.26,
        parkRide: false,
        cycleRide: false,
        platforms: { create: { stopId: 'E2E_PLATFORM' } },
      },
    });
    const everyDay = {
      monday: true,
      tuesday: true,
      wednesday: true,
      thursday: true,
      friday: true,
      saturday: true,
      sunday: true,
      startDate: new Date('2026-01-01'),
      endDate: new Date('2027-12-31'),
    };
    await prisma.calendar.createMany({
      data: [
        { ...everyDay, serviceId: 'E2E_DAILY' },
        { ...everyDay, serviceId: 'E2E_SATURDAY', thursday: false },
      ],
    });
    await prisma.trip.createMany({
      data: TRIPS.map(({ id, serviceId = 'E2E_DAILY', routeId = 'E2E_ROUTE' }) => ({
        id,
        serviceId,
        routeId,
        headsign: 'Dun Laoghaire',
      })),
    });
    await prisma.stopTime.createMany({
      data: TRIPS.map(({ id, arrival, pickupType }) => ({
        tripId: id,
        stopId: 'E2E_STOP',
        stopSequence: 4,
        arrivalSeconds: arrival,
        departureSeconds: arrival,
        pickupType,
      })),
    });
  });

  beforeEach(async () => {
    setTime(NOW);
    push.send.mockReset().mockResolvedValue('sent');
    await prisma.alert.deleteMany();
    await clearLiveTimes();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await clean();
    await app.close();
  });

  function setTime(time: number): void {
    jest.spyOn(Date, 'now').mockReturnValue(time);
  }

  /** Puts live times in the cache, as the worker that asks the NTA does. */
  async function liveTimes(
    update: Partial<RealtimeTripUpdate>,
    tripId = 'E2E_1020',
  ): Promise<void> {
    await app.get(RealtimeCacheService).saveFeed({
      timestamp: Date.now() / 1000,
      tripUpdates: [
        {
          tripId,
          routeId: null,
          startDate: '20261217',
          scheduleRelationship: 'SCHEDULED',
          delay: null,
          timestamp: null,
          stopTimeUpdates: [],
          ...update,
        },
      ],
    });
  }

  const post = (change: Partial<NewBusAlert> = {}) =>
    request(app.getHttpServer())
      .post('/alerts')
      .send({
        stopId: 'E2E_STOP',
        tripId: 'E2E_1020',
        scheduledArrival: at('10:20'),
        walkMinutes: 7,
        subscription: phone,
        ...change,
      } satisfies NewBusAlert);

  /** Asks for the alert of one of the TRIPS, by its time. */
  const postFor = (time: string, change: Partial<NewBusAlert> = {}) =>
    post({ tripId: `E2E_${time.replace(':', '')}`, scheduledArrival: at(time), ...change });

  const createAlert = async (change?: Partial<NewBusAlert>) =>
    (await post(change).expect(201)).body as Alert;

  const activeTrips = async () =>
    (await prisma.alert.findMany({ orderBy: { tripId: 'asc' } })).map(({ tripId }) => tripId);

  const refusal = (response: { body: unknown }) => (response.body as { message: string }).message;

  describe('GET /alerts/key', () => {
    it('gives every browser the same key, also when the first two ask together', async () => {
      await prisma.pushKeys.deleteMany();
      const getKey = async () =>
        ((await request(app.getHttpServer()).get('/alerts/key').expect(200)).body as AlertKey)
          .publicKey;

      const [first, second] = await Promise.all([getKey(), getKey()]);

      // A point of the P-256 curve, as PushManager.subscribe() takes it.
      expect(Buffer.from(first, 'base64url')).toHaveLength(65);
      expect(second).toBe(first);
      expect(await getKey()).toBe(first);
    });
  });

  describe('POST /alerts', () => {
    it('says when to leave, by the live times', async () => {
      await liveTimes({ delay: 180 });

      const response = await post().expect(201);

      expect(response.body).toEqual({
        id: expect.any(String) as string,
        expectedArrival: at('10:23'),
        leaveAt: at('10:16'),
      });
    });

    it('finds the bus from the page of its station too', async () => {
      await createAlert({ stopId: 'E2E_STATION' });

      expect(await prisma.alert.findMany()).toEqual([
        expect.objectContaining({ stopId: 'E2E_STOP', stopName: 'Test Street' }),
      ]);
    });

    it('works from the timetable while Redis is down', async () => {
      redis.disconnect();

      const response = await post();
      await redis.connect();

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({ leaveAt: at('10:13') });
    });

    it('replaces the alert of the same bus, for example with another walk', async () => {
      await createAlert();
      const { leaveAt } = await createAlert({ walkMinutes: 5 });

      expect(leaveAt).toBe(at('10:15'));
      expect(await prisma.alert.findMany()).toEqual([expect.objectContaining({ walkMinutes: 5 })]);
    });

    it('keeps up to five for each device, also when they arrive together', async () => {
      const times = ['10:20', '10:25', '10:30', '10:35', '10:40', '10:45'];

      const responses = await Promise.all(times.map((time) => postFor(time)));

      const refused = responses.filter(({ status }) => status !== 201);
      expect(refused.map(({ status }) => status)).toEqual([409]);
      expect(refusal(refused[0])).toBe('This device already has 5 alerts');
      // Another device has its own five.
      await postFor('10:20', { subscription: laptop }).expect(201);
      // Changing one of the five is not a sixth.
      const time = times[responses.findIndex(({ status }) => status === 201)];
      await postFor(time, { walkMinutes: 3 }).expect(201);
    });

    it.each([
      ['an unknown trip', { tripId: 'E2E_NOTHING' }],
      ['an unknown stop', { stopId: 'E2E_NOTHING' }],
      ['another time', { scheduledArrival: at('10:21') }],
      ['a day without that bus', { tripId: 'E2E_SATURDAY' }],
      ['a bus that nobody can board there', { tripId: 'E2E_LAST_STOP' }],
    ])('answers 404 for %s', async (_case, change) => {
      const response = await post(change).expect(404);

      expect(refusal(response)).toBe('No such bus at this stop in the timetable');
    });

    it.each([
      [
        'a tram of the timetable',
        { tripId: 'E2E_TRAM' },
        'Alerts for trams need a live Luas forecast',
      ],
      [
        'a bus that is hours away',
        { tripId: 'E2E_1300', scheduledArrival: at('13:00') },
        'The bus must be due in the next 2 hours',
      ],
      [
        'a body with mistakes, all at once',
        { walkMinutes: 0, subscription: { ...phone, endpoint: 'https://example.com/' } },
        'walkMinutes: Too small: expected number to be >=1; ' +
          'subscription.endpoint: must be the push service of a browser',
      ],
    ])('answers 400 for %s', async (_case, change, message) => {
      const response = await post(change).expect(400);

      expect(response.body).toEqual({ message, error: 'Bad Request', statusCode: 400 });
    });

    it('answers 409 when there is no time to walk to the stop', async () => {
      const response = await post({ walkMinutes: 21 }).expect(409);

      expect(refusal(response)).toBe('It is too late to walk to the stop for this bus');
      expect(await activeTrips()).toEqual([]);
    });

    it.each([
      ['canceled', { scheduleRelationship: 'CANCELED' as const }, 'This bus was canceled'],
      [
        'skipped',
        {
          stopTimeUpdates: [
            {
              stopSequence: 4,
              stopId: null,
              arrival: null,
              departure: null,
              scheduleRelationship: 'SKIPPED' as const,
            },
          ],
        },
        'This bus will not stop here',
      ],
    ])('answers 409 for a bus that is %s', async (_case, update, message) => {
      await liveTimes(update);

      const response = await post().expect(409);

      expect(refusal(response)).toBe(message);
    });

    it('lets the web app on another origin ask for it', async () => {
      const response = await request(app.getHttpServer())
        .options('/alerts')
        .set('Origin', 'http://localhost:3001')
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'content-type')
        .expect(204);

      expect(response.headers).toMatchObject({
        'access-control-allow-origin': 'http://localhost:3001',
        'access-control-allow-methods': 'GET,POST,DELETE',
        'access-control-allow-headers': 'content-type',
      });
    });
  });

  describe('GET /alerts/:id', () => {
    it('says when to leave by the live times of now', async () => {
      const { id } = await createAlert();
      await liveTimes({ delay: 240 });

      const response = await request(app.getHttpServer()).get(`/alerts/${id}`).expect(200);

      expect(response.body).toEqual({ id, expectedArrival: at('10:24'), leaveAt: at('10:17') });
    });

    it('answers 404 once the alert is over', async () => {
      const { id } = await createAlert();
      await request(app.getHttpServer()).delete(`/alerts/${id}`).expect(204);

      const response = await request(app.getHttpServer()).get(`/alerts/${id}`).expect(404);

      expect(refusal(response)).toBe('This alert is over');
    });
  });

  describe('DELETE /alerts/:id', () => {
    it('cancels the alert, and answers the same when it is already over', async () => {
      const { id } = await createAlert();
      await postFor('10:25').expect(201);

      await request(app.getHttpServer()).delete(`/alerts/${id}`).expect(204);
      await request(app.getHttpServer()).delete(`/alerts/${id}`).expect(204);

      expect(await activeTrips()).toEqual(['E2E_1025']);
    });

    it('answers 400 for an id that is not one', async () => {
      await request(app.getHttpServer()).delete('/alerts/1').expect(400);
    });
  });

  describe('the check of every 30 seconds', () => {
    const check = () => app.get(AlertWorkerService).check();
    const clock = (time: string) => setTime(Date.parse(at(time)));

    it('sends the alert when it is time to leave, once', async () => {
      const { id } = await createAlert();

      clock('10:12');
      await check();
      expect(push.send).not.toHaveBeenCalled();

      clock('10:13');
      await check();
      await check();

      expect(push.send).toHaveBeenCalledTimes(1);
      const [subscription, message, ttlSeconds] = push.send.mock.calls[0];
      expect(subscription).toMatchObject({ endpoint: phone.endpoint, ...keys });
      expect(message).toEqual({
        type: 'leave',
        alertId: id,
        stop: { id: 'E2E_STOP', name: 'Test Street' },
        route: '46A',
        headsign: 'Dun Laoghaire',
        expectedArrival: at('10:20'),
      });
      // After the bus is gone, the message is useless.
      expect(ttlSeconds).toBe(7 * 60);
      expect(await activeTrips()).toEqual([]);
    });

    it('follows the bus when it runs late', async () => {
      await createAlert();
      await liveTimes({ delay: 600 });

      clock('10:13');
      await check();
      expect(push.send).not.toHaveBeenCalled();

      // The live times stop here, and the last delay still counts.
      await redis.del(TRIP_UPDATES_KEY, FEED_TIMESTAMP_KEY);
      clock('10:22');
      await check();
      expect(push.send).not.toHaveBeenCalled();

      clock('10:23');
      await check();
      expect(push.send.mock.calls[0][1]).toMatchObject({ expectedArrival: at('10:30') });
    });

    it('sends it earlier when the bus runs early', async () => {
      await createAlert();
      await liveTimes({ delay: -240 });

      clock('10:09');
      await check();

      expect(push.send.mock.calls[0][1]).toMatchObject({
        type: 'leave',
        expectedArrival: at('10:16'),
      });
    });

    it('says at once that the bus was canceled', async () => {
      await createAlert();
      await liveTimes({ scheduleRelationship: 'CANCELED' });

      await check();

      expect(push.send.mock.calls[0][1]).toMatchObject({
        type: 'canceled',
        expectedArrival: at('10:20'),
      });
      expect(await activeTrips()).toEqual([]);
    });

    it('works without the trip, which the daily import can replace', async () => {
      await postFor('10:45').expect(201);
      const { stopTimes, ...trip } = await prisma.trip.delete({
        where: { id: 'E2E_1045' },
        include: { stopTimes: true },
      });

      clock('10:38');
      await check();
      await prisma.trip.create({ data: trip });
      await prisma.stopTime.createMany({ data: stopTimes });

      expect(push.send.mock.calls[0][1]).toMatchObject({ type: 'leave', route: '46A' });
    });

    it('tries again later when the push service is down', async () => {
      await createAlert();
      push.send.mockResolvedValueOnce('unavailable');

      clock('10:13');
      await check();
      expect(await activeTrips()).toEqual(['E2E_1020']);

      await check();
      expect(push.send).toHaveBeenCalledTimes(2);
      expect(await activeTrips()).toEqual([]);
    });

    it('forgets an alert that the push service refuses', async () => {
      await createAlert();
      push.send.mockResolvedValue('refused');

      clock('10:13');
      await check();

      expect(await activeTrips()).toEqual([]);
    });

    it('forgets every alert of a browser that no longer wants them, and no other', async () => {
      await createAlert();
      await postFor('10:40').expect(201);
      await postFor('10:45', { subscription: laptop }).expect(201);
      push.send.mockResolvedValue('unsubscribed');

      clock('10:13');
      await check();

      expect(await activeTrips()).toEqual(['E2E_1045']);
    });

    it('forgets a bus that left while the server was off, without a message', async () => {
      await createAlert();

      clock('10:21');
      await check();

      expect(push.send).not.toHaveBeenCalled();
      expect(await activeTrips()).toEqual([]);
    });

    it('sends the other alerts when one of them fails', async () => {
      const logError = jest.spyOn(Logger.prototype, 'error').mockImplementation();
      await createAlert();
      await createAlert({ subscription: laptop });
      push.send.mockImplementation(({ endpoint }) =>
        endpoint === phone.endpoint
          ? Promise.reject(new Error('Something is wrong'))
          : Promise.resolve('sent'),
      );

      clock('10:13');
      await check();

      const left = await prisma.alert.findMany();
      expect(left.map(({ endpoint }) => endpoint)).toEqual([phone.endpoint]);
      expect(logError).toHaveBeenCalledWith(expect.stringContaining('Something is wrong'));
    });
  });

  describe('for trams', () => {
    const tram = (
      dueMinutes: number,
      destination = 'Brides Glen',
      direction: LuasTram['direction'] = 'outbound',
    ): LuasTram => ({ direction, destination, dueMinutes });

    /** What the Luas API answers from now on. */
    async function forecast(...trams: LuasTram[]): Promise<void> {
      luas.fetchForecast.mockResolvedValue({
        stopCode: LUAS_CODE,
        stopName: 'Ranelagh',
        message: null,
        trams,
      });
      await clearLiveTimes();
    }

    async function luasIsDown(): Promise<void> {
      jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      luas.fetchForecast.mockRejectedValue(
        new LuasUnreachableError('Could not reach the Luas API'),
      );
      await clearLiveTimes();
    }

    const postTram = (change: Partial<NewTramAlert> = {}) =>
      request(app.getHttpServer())
        .post('/alerts')
        .send({
          stopId: 'E2E_PLATFORM',
          direction: 'outbound',
          headsign: 'Brides Glen',
          expectedArrival: at('10:20'),
          walkMinutes: 7,
          subscription: phone,
          ...change,
        } satisfies NewTramAlert);

    const createTramAlert = async (change?: Partial<NewTramAlert>) =>
      (await postTram(change).expect(201)).body as Alert;

    const check = () => app.get(AlertWorkerService).check();
    const clock = (time: string) => setTime(Date.parse(at(time)));

    beforeEach(() => forecast(tram(12), tram(20), tram(20, 'Sandyford'), tram(28)));

    it('takes the tram of the live forecast that the page showed', async () => {
      await forecast(tram(12), tram(21), tram(20, 'Sandyford'), tram(28));

      expect(await createTramAlert()).toEqual({
        id: expect.any(String) as string,
        expectedArrival: at('10:21'),
        leaveAt: at('10:14'),
      });
    });

    it('follows the tram, and sends the alert when it is time to leave', async () => {
      const { id } = await createTramAlert();

      // Every tram is late, by more than the time to the next one.
      for (const [time, late] of [
        ['10:03', 3],
        ['10:06', 6],
        ['10:09', 9],
      ] as const) {
        clock(time);
        const passed = Number(time.slice(-2));
        await forecast(...[12, 20, 28].map((due) => tram(due - passed + late)));
        await check();
      }
      clock('10:13');
      await forecast(tram(8), tram(16), tram(24));
      await check();
      expect(push.send).not.toHaveBeenCalled();
      expect(
        (await request(app.getHttpServer()).get(`/alerts/${id}`).expect(200)).body,
      ).toMatchObject({ expectedArrival: at('10:29') });

      clock('10:22');
      await forecast(tram(7), tram(15));
      await check();

      expect(push.send).toHaveBeenCalledTimes(1);
      expect(push.send.mock.calls[0][1]).toEqual({
        type: 'leave',
        alertId: id,
        stop: { id: 'E2E_PLATFORM', name: 'Ranelagh' },
        route: 'Green Line',
        headsign: 'Brides Glen',
        expectedArrival: at('10:29'),
      });
      expect(await prisma.alert.count()).toBe(0);
    });

    it('goes by the last time that is known when the forecast loses the tram', async () => {
      await createTramAlert();
      clock('10:02');
      await forecast(tram(10), tram(20), tram(26));
      await check();

      clock('10:05');
      await forecast(tram(7), tram(24));
      await check();
      await luasIsDown();
      clock('10:14');
      await check();
      expect(push.send).not.toHaveBeenCalled();

      clock('10:15');
      await check();
      expect(push.send.mock.calls[0][1]).toMatchObject({
        type: 'leave',
        expectedArrival: at('10:22'),
      });
    });

    it('replaces the alert of the same tram, and no other', async () => {
      await createTramAlert();
      await createTramAlert({ expectedArrival: at('10:28') });
      await createTramAlert({ headsign: 'Sandyford' });
      await createAlert();

      clock('10:01');
      await forecast(tram(12), tram(20), tram(20, 'Sandyford'), tram(28));
      await createTramAlert({ expectedArrival: at('10:21'), walkMinutes: 5 });

      const alerts = await prisma.alert.findMany({ orderBy: { walkMinutes: 'asc' } });
      expect(alerts).toHaveLength(4);
      expect(alerts[0]).toMatchObject({
        walkMinutes: 5,
        headsign: 'Brides Glen',
        scheduledArrival: new Date(at('10:21')),
      });
    });

    it('answers 404 when the forecast has no such tram', async () => {
      const gone = await postTram({ expectedArrival: at('10:24') }).expect(404);
      expect(refusal(gone)).toBe('This tram is no longer in the live times of the stop');

      const elsewhere = await postTram({ stopId: 'E2E_STOP' }).expect(404);
      expect(refusal(elsewhere)).toBe('No such Luas stop');
    });

    it('answers 409 when there is no time to walk to the stop', async () => {
      const response = await postTram({ walkMinutes: 21 }).expect(409);

      expect(refusal(response)).toBe('It is too late to walk to the stop for this tram');
    });

    it('answers 503 while the Luas API is down', async () => {
      await luasIsDown();

      const response = await postTram().expect(503);

      expect(refusal(response)).toBe('There are no live Luas times right now');
    });
  });
});
