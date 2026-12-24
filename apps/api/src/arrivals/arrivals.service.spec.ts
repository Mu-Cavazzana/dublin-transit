import { Logger, NotFoundException } from '@nestjs/common';
import type { CachedForecast, LuasForecastService } from '../luas/luas-forecast.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { RealtimeTripUpdate } from '../realtime/gtfs-realtime-decoder';
import type { RealtimeCacheService, TripRun } from '../realtime/realtime-cache.service';
import { ArrivalsService } from './arrivals.service';

interface FakeStopTime {
  tripId: string;
  serviceId: string;
  stopId: string;
  stopSequence: number;
  arrivalSeconds: number;
}

interface FakeTimetable {
  calendars: { serviceId: string; days: string[] }[];
  exceptions: { serviceId: string; date: string; exceptionType: number }[];
  stopTimes: FakeStopTime[];
}

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
const epoch = (iso: string) => Date.parse(iso) / 1000;
const hms = (h: number, m: number) => h * 3600 + m * 60;
const route = { id: '46A', agencyId: null, shortName: '46A', longName: null, type: 3 };

interface Where {
  stopId: { in: string[] };
  arrivalSeconds: { gte: number; lte: number } | { gt: number };
  trip: { serviceId: { in: string[] } };
}

/** The rows of the timetable that a query asks for, soonest first. */
function findStopTimes({ stopTimes }: FakeTimetable, { stopId, arrivalSeconds, trip }: Where) {
  const inTime = (seconds: number) =>
    'gt' in arrivalSeconds
      ? seconds > arrivalSeconds.gt
      : seconds >= arrivalSeconds.gte && seconds <= arrivalSeconds.lte;
  return stopTimes
    .filter(
      (row) =>
        stopId.in.includes(row.stopId) &&
        trip.serviceId.in.includes(row.serviceId) &&
        inTime(row.arrivalSeconds),
    )
    .sort((a, b) => a.arrivalSeconds - b.arrivalSeconds)
    .map((row) => ({
      ...row,
      departureSeconds: row.arrivalSeconds,
      stopHeadsign: null,
      trip: { id: row.tripId, headsign: 'Dun Laoghaire', route },
    }));
}

/** A PrismaService stand-in that answers the queries ArrivalsService makes from fixtures. */
function createPrisma(timetable: FakeTimetable) {
  return {
    stop: {
      findUnique: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(
          where.id === 'S1'
            ? { id: 'S1', code: '1234', name: 'Main St', lat: 53.35, lon: -6.26, locationType: 0 }
            : null,
        ),
      ),
      findMany: jest.fn().mockResolvedValue([]),
    },
    luasPlatform: {
      findUnique: jest.fn().mockResolvedValue(null),
    },
    route: {
      findMany: jest.fn().mockResolvedValue([
        { id: '10000_RED_g_a', shortName: 'Red', longName: 'Tallaght - The Point', type: 0 },
        { id: '10000_GREEN_g_a', shortName: 'Green', longName: 'Parnell - Brides Glen', type: 0 },
      ]),
    },
    calendar: {
      findMany: jest.fn(({ where }: { where: Record<string, unknown> }) =>
        Promise.resolve(
          timetable.calendars
            .filter((calendar) => calendar.days.some((day) => where[day] === true))
            .map(({ serviceId }) => ({ serviceId })),
        ),
      ),
    },
    calendarDate: {
      findMany: jest.fn(({ where }: { where: { date: Date } }) =>
        Promise.resolve(
          timetable.exceptions.filter(
            (exception) => exception.date === where.date.toISOString().slice(0, 10),
          ),
        ),
      ),
    },
    stopTime: {
      findMany: jest.fn(({ where, take }: { where: Where; take: number }) =>
        Promise.resolve(findStopTimes(timetable, where).slice(0, take)),
      ),
      findFirst: jest.fn(({ where }: { where: Where }) =>
        Promise.resolve(findStopTimes(timetable, where).at(0) ?? null),
      ),
    },
  };
}

const tripUpdate = (tripId: string, update: Partial<RealtimeTripUpdate>): RealtimeTripUpdate => ({
  tripId,
  routeId: null,
  startDate: null,
  scheduleRelationship: 'SCHEDULED',
  delay: null,
  timestamp: null,
  stopTimeUpdates: [],
  ...update,
});

function createService(timetable: FakeTimetable, updates: RealtimeTripUpdate[] = []) {
  const prisma = createPrisma(timetable);
  const realtime = {
    getTripUpdates: jest.fn((runs: TripRun[]) =>
      Promise.resolve(
        runs.map(
          ({ tripId, serviceDate }) =>
            updates.find(
              (update) =>
                update.tripId === tripId && [null, serviceDate].includes(update.startDate),
            ) ?? null,
        ),
      ),
    ),
    getFeedTimestamp: jest.fn().mockResolvedValue(epoch('2026-12-17T09:59:30Z')),
  };
  const luasForecasts = { getForecast: jest.fn().mockResolvedValue(null) };
  const service = new ArrivalsService(
    prisma as unknown as PrismaService,
    realtime as unknown as RealtimeCacheService,
    luasForecasts as unknown as LuasForecastService,
  );
  return { service, prisma, realtime, luasForecasts };
}

const stopTime = (tripId: string, arrivalSeconds: number, serviceId = 'WEEKDAY') => ({
  tripId,
  serviceId,
  stopId: 'S1',
  stopSequence: 10,
  arrivalSeconds,
});

describe('ArrivalsService', () => {
  // Thursday 17 December 2026, 10:00 in Dublin (GMT in winter).
  const now = epoch('2026-12-17T10:00:00Z');
  const weekdayTimetable = (stopTimes: FakeStopTime[]): FakeTimetable => ({
    calendars: [{ serviceId: 'WEEKDAY', days: WEEKDAYS }],
    exceptions: [],
    stopTimes,
  });

  it('merges the timetable with realtime delays and sorts by expected time', async () => {
    const { service } = createService(
      weekdayTimetable([
        stopTime('ON_TIME', hms(10, 20)),
        stopTime('LATE', hms(10, 5)),
        stopTime('VERY_LATE', hms(9, 55)),
        stopTime('GONE', hms(9, 50)),
      ]),
      [tripUpdate('LATE', { delay: 120 }), tripUpdate('VERY_LATE', { delay: 600 })],
    );

    const result = await service.getArrivals('S1', 10, now);

    expect(result.stop).toEqual({
      id: 'S1',
      code: '1234',
      name: 'Main St',
      lat: 53.35,
      lon: -6.26,
      isStation: false,
    });
    expect(result.generatedAt).toBe('2026-12-17T10:00:00.000Z');
    expect(result.realtimeUpdatedAt).toBe('2026-12-17T09:59:30.000Z');
    expect(result.arrivals.map(({ tripId, minutes, status }) => [tripId, minutes, status])).toEqual(
      [
        ['VERY_LATE', 5, 'realtime'],
        ['LATE', 7, 'realtime'],
        ['ON_TIME', 20, 'scheduled'],
      ],
    );
    expect(result.arrivals[1]).toEqual({
      tripId: 'LATE',
      route: { id: '46A', shortName: '46A', longName: null, type: 3 },
      headsign: 'Dun Laoghaire',
      direction: null,
      status: 'realtime',
      scheduledArrival: '2026-12-17T10:05:00.000Z',
      expectedArrival: '2026-12-17T10:07:00.000Z',
      delaySeconds: 120,
      minutes: 7,
    });
  });

  it('returns at most `limit` arrivals', async () => {
    const { service } = createService(
      weekdayTimetable([10, 20, 30].map((minute) => stopTime(`T${minute}`, hms(10, minute)))),
    );

    const result = await service.getArrivals('S1', 2, now);

    expect(result.arrivals.map((arrival) => arrival.tripId)).toEqual(['T10', 'T20']);
  });

  it('keeps canceled trips in the list, marked as canceled', async () => {
    const { service } = createService(weekdayTimetable([stopTime('T1', hms(10, 10))]), [
      tripUpdate('T1', { scheduleRelationship: 'CANCELED' }),
    ]);

    const [arrival] = (await service.getArrivals('S1', 10, now)).arrivals;

    expect(arrival).toMatchObject({ tripId: 'T1', status: 'canceled', delaySeconds: null });
  });

  it('ignores a realtime update for another day', async () => {
    const { service } = createService(weekdayTimetable([stopTime('T1', hms(10, 10))]), [
      tripUpdate('T1', { startDate: '20261216', delay: 300 }),
    ]);

    const [arrival] = (await service.getArrivals('S1', 10, now)).arrivals;

    expect(arrival.status).toBe('scheduled');
  });

  it('includes trips from the previous service day that run past midnight', async () => {
    // Wednesday's night bus at 24:40:00 reaches the stop at 00:40 on Thursday.
    const { service } = createService({
      calendars: [{ serviceId: 'WEDNESDAY_NIGHT', days: ['wednesday'] }],
      exceptions: [],
      stopTimes: [stopTime('NIGHT', hms(24, 40), 'WEDNESDAY_NIGHT')],
    });

    const result = await service.getArrivals('S1', 10, epoch('2026-12-17T00:30:00Z'));

    expect(result.arrivals).toEqual([
      expect.objectContaining({
        tripId: 'NIGHT',
        scheduledArrival: '2026-12-17T00:40:00.000Z',
        minutes: 10,
      }),
    ]);
  });

  it('includes early trips of the next service day before midnight', async () => {
    // Friday's first bus, at 00:20:00, seen from 23:50 on Thursday.
    const { service } = createService(
      {
        calendars: [{ serviceId: 'FRIDAY', days: ['friday'] }],
        exceptions: [],
        stopTimes: [stopTime('EARLY', hms(0, 20), 'FRIDAY')],
      },
      [tripUpdate('EARLY', { startDate: '20261218', delay: 120 })],
    );

    const result = await service.getArrivals('S1', 10, epoch('2026-12-17T23:50:00Z'));

    expect(result.arrivals).toEqual([
      expect.objectContaining({
        tripId: 'EARLY',
        scheduledArrival: '2026-12-18T00:20:00.000Z',
        expectedArrival: '2026-12-18T00:22:00.000Z',
        minutes: 32,
      }),
    ]);
  });

  it('keeps listing a bus that is more than half an hour late', async () => {
    const { service } = createService(weekdayTimetable([stopTime('T1', hms(9, 25))]), [
      tripUpdate('T1', { delay: 40 * 60 }),
    ]);

    const result = await service.getArrivals('S1', 10, now);

    expect(result.arrivals).toEqual([
      expect.objectContaining({ tripId: 'T1', delaySeconds: 2400, minutes: 5 }),
    ]);
  });

  it('lists the next buses of a very busy stop, however many have already left', async () => {
    // One bus every 20 seconds for the last two hours.
    const gone = Array.from({ length: 359 }, (_, index) =>
      stopTime(`GONE${index}`, hms(8, 0) + (index + 1) * 20),
    );
    const { service } = createService(weekdayTimetable([...gone, stopTime('NEXT', hms(10, 5))]));

    const result = await service.getArrivals('S1', 10, now);

    expect(result.arrivals.map((arrival) => arrival.tripId)).toEqual(['NEXT']);
  });

  it('applies calendar_dates exceptions', async () => {
    const { service } = createService({
      calendars: [{ serviceId: 'WEEKDAY', days: WEEKDAYS }],
      exceptions: [
        { serviceId: 'WEEKDAY', date: '2026-12-17', exceptionType: 2 },
        { serviceId: 'SPECIAL', date: '2026-12-17', exceptionType: 1 },
      ],
      stopTimes: [stopTime('REGULAR', hms(10, 10)), stopTime('EXTRA', hms(10, 15), 'SPECIAL')],
    });

    const result = await service.getArrivals('S1', 10, now);

    expect(result.arrivals.map((arrival) => arrival.tripId)).toEqual(['EXTRA']);
  });

  it('looks at every platform of a station', async () => {
    const { service, prisma } = createService(weekdayTimetable([]));
    prisma.stop.findMany.mockResolvedValue([{ id: 'S1A' }, { id: 'S1B' }]);

    await service.getArrivals('S1', 10, now);

    const { where } = prisma.stopTime.findMany.mock.calls[0][0];
    expect(where.stopId.in).toEqual(['S1', 'S1A', 'S1B']);
  });

  describe('with nothing to board in the next two hours', () => {
    it('gives the first bus after them', async () => {
      const { service } = createService(
        weekdayTimetable([stopTime('LATER', hms(16, 0)), stopTime('NEXT', hms(15, 30))]),
      );

      const result = await service.getArrivals('S1', 10, now);

      expect(result.arrivals).toEqual([]);
      expect(result.nextScheduled).toEqual({
        route: { id: '46A', shortName: '46A', longName: null, type: 3 },
        headsign: 'Dun Laoghaire',
        scheduledArrival: '2026-12-17T15:30:00.000Z',
      });
    });

    it('skips the days without buses, such as Christmas Day', async () => {
      const { service } = createService({
        calendars: [
          { serviceId: 'WEEKDAY', days: WEEKDAYS },
          { serviceId: 'SATURDAY', days: ['saturday'] },
        ],
        exceptions: [{ serviceId: 'WEEKDAY', date: '2026-12-25', exceptionType: 2 }],
        stopTimes: [stopTime('T1', hms(7, 0)), stopTime('T2', hms(9, 5), 'SATURDAY')],
      });

      const result = await service.getArrivals('S1', 10, epoch('2026-12-24T22:00:00Z'));

      expect(result.nextScheduled?.scheduledArrival).toBe('2026-12-26T09:05:00.000Z');
    });

    it('compares the night buses of a day with the first ones of the next day', async () => {
      const { service } = createService({
        calendars: [
          { serviceId: 'THURSDAY', days: ['thursday'] },
          { serviceId: 'FRIDAY', days: ['friday'] },
        ],
        exceptions: [],
        stopTimes: [
          stopTime('NIGHT', hms(25, 30), 'THURSDAY'),
          stopTime('EARLY', hms(0, 50), 'FRIDAY'),
        ],
      });

      const result = await service.getArrivals('S1', 10, epoch('2026-12-17T22:00:00Z'));

      expect(result.nextScheduled?.scheduledArrival).toBe('2026-12-18T00:50:00.000Z');
    });

    it('finds a night bus that belongs to the day before', async () => {
      const { service } = createService({
        calendars: [{ serviceId: 'THURSDAY', days: ['thursday'] }],
        exceptions: [],
        stopTimes: [stopTime('NIGHT', hms(28, 0), 'THURSDAY')],
      });

      const result = await service.getArrivals('S1', 10, epoch('2026-12-18T01:00:00Z'));

      expect(result.nextScheduled?.scheduledArrival).toBe('2026-12-18T04:00:00.000Z');
    });

    it('looks past the buses that are canceled', async () => {
      const { service } = createService(
        weekdayTimetable([stopTime('CANCELED', hms(10, 10)), stopTime('NEXT', hms(13, 0))]),
        [tripUpdate('CANCELED', { scheduleRelationship: 'CANCELED' })],
      );

      const result = await service.getArrivals('S1', 10, now);

      expect(result.arrivals.map(({ status }) => status)).toEqual(['canceled']);
      expect(result.nextScheduled?.scheduledArrival).toBe('2026-12-17T13:00:00.000Z');
    });

    it('gives nothing when no bus comes for two weeks', async () => {
      const { service } = createService({
        calendars: [],
        exceptions: [{ serviceId: 'SPECIAL', date: '2027-01-02', exceptionType: 1 }],
        stopTimes: [stopTime('T1', hms(10, 0), 'SPECIAL')],
      });

      const result = await service.getArrivals('S1', 10, now);

      expect(result.nextScheduled).toBeNull();
    });
  });

  it('gives no later bus while one is coming, even one that the limit leaves out', async () => {
    const { service } = createService(
      weekdayTimetable([
        stopTime('CANCELED', hms(10, 10)),
        stopTime('COMING', hms(10, 20)),
        stopTime('LATER', hms(15, 0)),
      ]),
      [tripUpdate('CANCELED', { scheduleRelationship: 'CANCELED' })],
    );

    const result = await service.getArrivals('S1', 1, now);

    expect(result.arrivals.map(({ tripId }) => tripId)).toEqual(['CANCELED']);
    expect(result.nextScheduled).toBeNull();
  });

  describe('at a Luas stop', () => {
    // S1 and S2 are the two platforms of Ranelagh.
    const luasLink = {
      luasStop: { code: 'RAN', line: 'green', platforms: [{ stopId: 'S1' }, { stopId: 'S2' }] },
    };
    const forecast: CachedForecast = {
      stopCode: 'RAN',
      stopName: 'Ranelagh',
      message: 'Green Line services operating normally',
      // Fetched 15 seconds ago.
      fetchedAt: now - 15,
      trams: [
        { direction: 'inbound', destination: 'Broombridge', dueMinutes: 0 },
        { direction: 'inbound', destination: 'Parnell', dueMinutes: 4 },
        { direction: 'outbound', destination: 'Brides Glen', dueMinutes: 2 },
      ],
    };

    it('lists the trams of the live forecast, soonest first', async () => {
      const { service, prisma, luasForecasts } = createService(weekdayTimetable([]));
      prisma.luasPlatform.findUnique.mockResolvedValue(luasLink);
      luasForecasts.getForecast.mockResolvedValue(forecast);

      const result = await service.getArrivals('S1', 10, now);

      expect(luasForecasts.getForecast).toHaveBeenCalledWith('RAN');
      expect(result.stop.isStation).toBe(true);
      expect(result.luas).toEqual({
        code: 'RAN',
        line: 'green',
        source: 'forecast',
        message: 'Green Line services operating normally',
      });
      expect(result.realtimeUpdatedAt).toBe('2026-12-17T09:59:45.000Z');
      expect(
        result.arrivals.map(({ headsign, direction, minutes }) => [headsign, direction, minutes]),
      ).toEqual([
        ['Broombridge', 'inbound', 0],
        ['Brides Glen', 'outbound', 1],
        ['Parnell', 'inbound', 3],
      ]);
      expect(result.arrivals[1]).toEqual({
        tripId: null,
        route: {
          id: '10000_GREEN_g_a',
          shortName: 'Green',
          longName: 'Parnell - Brides Glen',
          type: 0,
        },
        headsign: 'Brides Glen',
        direction: 'outbound',
        status: 'realtime',
        scheduledArrival: null,
        expectedArrival: '2026-12-17T10:01:45.000Z',
        delaySeconds: null,
        minutes: 1,
      });
      expect(result.nextScheduled).toBeNull();
      expect(prisma.stopTime.findMany).not.toHaveBeenCalled();
      expect(prisma.stopTime.findFirst).not.toHaveBeenCalled();
    });

    it('gives the first tram of the timetable when the forecast is empty', async () => {
      const { service, prisma, luasForecasts } = createService(
        weekdayTimetable([
          stopTime('GONE', hms(9, 50)),
          { ...stopTime('NEXT', hms(10, 30)), stopId: 'S2' },
        ]),
      );
      prisma.luasPlatform.findUnique.mockResolvedValue(luasLink);
      luasForecasts.getForecast.mockResolvedValue({ ...forecast, trams: [] });

      const result = await service.getArrivals('S1', 10, now);

      expect(result.arrivals).toEqual([]);
      // The forecast covers less than two hours, so the next tram can be sooner than that.
      expect(result.nextScheduled?.scheduledArrival).toBe('2026-12-17T10:30:00.000Z');
    });

    it('cuts the forecast at the limit', async () => {
      const { service, prisma, luasForecasts } = createService(weekdayTimetable([]));
      prisma.luasPlatform.findUnique.mockResolvedValue(luasLink);
      luasForecasts.getForecast.mockResolvedValue(forecast);

      const result = await service.getArrivals('S1', 2, now);

      expect(result.arrivals.map((arrival) => arrival.headsign)).toEqual([
        'Broombridge',
        'Brides Glen',
      ]);
    });

    it('finds the route of the line when the timetable gives it a longer name', async () => {
      const { service, prisma, luasForecasts } = createService(weekdayTimetable([]));
      prisma.luasPlatform.findUnique.mockResolvedValue(luasLink);
      prisma.route.findMany.mockResolvedValue([
        { id: 'G', shortName: 'Luas Green Line', longName: null, type: 0 },
      ]);
      luasForecasts.getForecast.mockResolvedValue(forecast);

      const result = await service.getArrivals('S1', 10, now);

      expect(result.arrivals[0].route.id).toBe('G');
    });

    it('names the line itself when the timetable has no route for it', async () => {
      const { service, prisma, luasForecasts } = createService(weekdayTimetable([]));
      prisma.luasPlatform.findUnique.mockResolvedValue(luasLink);
      prisma.route.findMany.mockResolvedValue([]);
      luasForecasts.getForecast.mockResolvedValue(forecast);

      const result = await service.getArrivals('S1', 10, now);

      expect(result.arrivals[0].route).toEqual({
        id: 'LUAS_GREEN',
        shortName: 'Green',
        longName: null,
        type: 0,
      });
    });

    it('falls back to the timetable of both platforms without a forecast', async () => {
      const { service, prisma } = createService(weekdayTimetable([stopTime('T1', hms(10, 10))]));
      prisma.luasPlatform.findUnique.mockResolvedValue(luasLink);

      const result = await service.getArrivals('S1', 10, now);

      expect(result.luas).toEqual({
        code: 'RAN',
        line: 'green',
        source: 'timetable',
        message: null,
      });
      expect(result.arrivals.map((arrival) => arrival.tripId)).toEqual(['T1']);
      const { where } = prisma.stopTime.findMany.mock.calls[0][0];
      expect(where.stopId.in).toEqual(['S1', 'S2']);
    });
  });

  it('shows the timetable when Redis fails', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const { service, realtime } = createService(weekdayTimetable([stopTime('T1', hms(10, 10))]), [
      tripUpdate('T1', { delay: 120 }),
    ]);
    realtime.getFeedTimestamp.mockRejectedValue(new Error('Connection is closed.'));

    const result = await service.getArrivals('S1', 10, now);

    expect(result.realtimeUpdatedAt).toBeNull();
    expect(result.arrivals).toEqual([
      expect.objectContaining({ tripId: 'T1', status: 'scheduled', minutes: 10 }),
    ]);
  });

  it('says a bus stop is not a Luas stop', async () => {
    const { service, luasForecasts } = createService(weekdayTimetable([]));

    const result = await service.getArrivals('S1', 10, now);

    expect(result.luas).toBeNull();
    expect(luasForecasts.getForecast).not.toHaveBeenCalled();
  });

  it('throws NotFoundException for an unknown stop', async () => {
    const { service } = createService(weekdayTimetable([]));

    await expect(service.getArrivals('NOPE', 10, now)).rejects.toThrow(NotFoundException);
  });
});
