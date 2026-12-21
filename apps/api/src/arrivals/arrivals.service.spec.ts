import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import type { RealtimeTripUpdate } from '../realtime/gtfs-realtime-decoder';
import type { RealtimeCacheService } from '../realtime/realtime-cache.service';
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
  arrivalSeconds: { gte: number; lte: number };
  trip: { serviceId: { in: string[] } };
}

/** A PrismaService stand-in that answers the queries ArrivalsService makes from fixtures. */
function createPrisma(timetable: FakeTimetable) {
  return {
    stop: {
      findUnique: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(
          where.id === 'S1'
            ? { id: 'S1', code: '1234', name: 'Main St', lat: 53.35, lon: -6.26 }
            : null,
        ),
      ),
      findMany: jest.fn().mockResolvedValue([]),
    },
    luasPlatform: {
      findMany: jest.fn().mockResolvedValue([]),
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
      findMany: jest.fn(({ where }: { where: Where }) =>
        Promise.resolve(
          timetable.stopTimes
            .filter(
              (row) =>
                where.stopId.in.includes(row.stopId) &&
                where.trip.serviceId.in.includes(row.serviceId) &&
                row.arrivalSeconds >= where.arrivalSeconds.gte &&
                row.arrivalSeconds <= where.arrivalSeconds.lte,
            )
            .sort((a, b) => a.arrivalSeconds - b.arrivalSeconds)
            .map((row) => ({
              ...row,
              departureSeconds: row.arrivalSeconds,
              stopHeadsign: null,
              trip: { id: row.tripId, headsign: 'Dun Laoghaire', route },
            })),
        ),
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
    getTripUpdates: jest.fn((tripIds: string[]) =>
      Promise.resolve(
        new Map(
          updates
            .filter((update) => tripIds.includes(update.tripId))
            .map((update) => [update.tripId, update]),
        ),
      ),
    ),
    getFeedTimestamp: jest.fn().mockResolvedValue(epoch('2026-12-17T09:59:30Z')),
  };
  const service = new ArrivalsService(
    prisma as unknown as PrismaService,
    realtime as unknown as RealtimeCacheService,
  );
  return { service, prisma, realtime };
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

  it('looks at both platforms of a Luas stop', async () => {
    const { service, prisma } = createService(weekdayTimetable([]));
    // The platforms of the Luas stop that S1 belongs to, S1 included.
    prisma.luasPlatform.findMany.mockResolvedValue([{ stopId: 'S1' }, { stopId: 'S2' }]);

    await service.getArrivals('S1', 10, now);

    expect(prisma.luasPlatform.findMany).toHaveBeenCalledWith({
      where: { luasStop: { platforms: { some: { stopId: 'S1' } } } },
      select: { stopId: true },
    });
    const { where } = prisma.stopTime.findMany.mock.calls[0][0];
    expect(where.stopId.in).toEqual(['S1', 'S2']);
  });

  it('throws NotFoundException for an unknown stop', async () => {
    const { service } = createService(weekdayTimetable([]));

    await expect(service.getArrivals('NOPE', 10, now)).rejects.toThrow(NotFoundException);
  });
});
