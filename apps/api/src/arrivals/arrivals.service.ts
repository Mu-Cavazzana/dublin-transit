import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeCacheService } from '../realtime/realtime-cache.service';
import { predictArrival, type ArrivalStatus } from './arrival-prediction';
import {
  addDays,
  localDateAt,
  serviceDayStart,
  toDbDate,
  toGtfsDate,
  weekdayOf,
  type LocalDate,
} from './service-day';

/** How far ahead to look for arrivals. */
export const LOOKAHEAD_SECONDS = 2 * 3600;
/** How far back to look, so buses running late are still listed. */
export const LOOKBACK_SECONDS = 30 * 60;
/** Upper bound on scheduled rows read per service day. */
const MAX_CANDIDATES = 300;

export interface Arrival {
  tripId: string;
  route: { id: string; shortName: string | null; longName: string | null; type: number };
  headsign: string | null;
  status: ArrivalStatus;
  scheduledArrival: string;
  expectedArrival: string;
  /** Seconds late (positive) or early (negative), or null without realtime data. */
  delaySeconds: number | null;
  /** Whole minutes from now until the expected arrival. */
  minutes: number;
}

export interface StopArrivals {
  stop: { id: string; code: string | null; name: string; lat: number; lon: number };
  /** When this response was computed. */
  generatedAt: string;
  /** When the realtime feed used here was generated, or null when there is none. */
  realtimeUpdatedAt: string | null;
  arrivals: Arrival[];
}

const toIso = (epochSeconds: number) => new Date(epochSeconds * 1000).toISOString();

@Injectable()
export class ArrivalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeCacheService,
  ) {}

  /** Next arrivals at a stop, or at every platform of a station or a Luas stop. */
  async getArrivals(stopId: string, limit: number, now = Date.now() / 1000): Promise<StopArrivals> {
    const stop = await this.prisma.stop.findUnique({ where: { id: stopId } });
    if (!stop) {
      throw new NotFoundException(`Stop "${stopId}" not found`);
    }
    const [children, luasPlatforms] = await Promise.all([
      this.prisma.stop.findMany({ where: { parentStation: stopId }, select: { id: true } }),
      // A Luas stop has one platform per direction: either one shows both.
      this.prisma.luasPlatform.findMany({
        where: { luasStop: { platforms: { some: { stopId } } } },
        select: { stopId: true },
      }),
    ]);
    const stopIds = [
      ...new Set([
        stop.id,
        ...children.map((child) => child.id),
        ...luasPlatforms.map((platform) => platform.stopId),
      ]),
    ];

    // Trips after midnight belong to the previous service day (times such as 25:10:00).
    const today = localDateAt(now);
    const candidates = (
      await Promise.all(
        [addDays(today, -1), today].map((date) => this.scheduledStops(stopIds, date, now)),
      )
    ).flat();

    const [tripUpdates, feedTimestamp] = await Promise.all([
      this.realtime.getTripUpdates([...new Set(candidates.map((c) => c.tripId))]),
      this.realtime.getFeedTimestamp(),
    ]);

    const arrivals = candidates
      .map((candidate) => {
        const update = tripUpdates.get(candidate.tripId);
        // An update for another day's run of the same trip does not apply.
        const matchingUpdate =
          update && (update.startDate === null || update.startDate === candidate.serviceDate)
            ? update
            : undefined;
        const prediction = predictArrival(candidate, matchingUpdate);
        return { candidate, prediction };
      })
      .filter(({ prediction }) => prediction.expectedTime >= now)
      .sort((a, b) => a.prediction.expectedTime - b.prediction.expectedTime)
      .slice(0, limit)
      .map(({ candidate, prediction }): Arrival => ({
        tripId: candidate.tripId,
        route: candidate.route,
        headsign: candidate.headsign,
        status: prediction.status,
        scheduledArrival: toIso(candidate.scheduledTime),
        expectedArrival: toIso(prediction.expectedTime),
        delaySeconds: prediction.delay,
        minutes: Math.floor((prediction.expectedTime - now) / 60),
      }));

    return {
      stop: { id: stop.id, code: stop.code, name: stop.name, lat: stop.lat, lon: stop.lon },
      generatedAt: toIso(now),
      realtimeUpdatedAt: feedTimestamp === null ? null : toIso(feedTimestamp),
      arrivals,
    };
  }

  /** Scheduled stops on one service day that fall inside the time window around now. */
  private async scheduledStops(stopIds: string[], date: LocalDate, now: number) {
    const serviceIds = await this.activeServiceIds(date);
    if (serviceIds.length === 0) {
      return [];
    }
    const dayStart = serviceDayStart(date);
    const stopTimes = await this.prisma.stopTime.findMany({
      where: {
        stopId: { in: stopIds },
        arrivalSeconds: {
          gte: Math.floor(now - dayStart - LOOKBACK_SECONDS),
          lte: Math.ceil(now - dayStart + LOOKAHEAD_SECONDS),
        },
        trip: { serviceId: { in: serviceIds } },
      },
      include: { trip: { include: { route: true } } },
      orderBy: { arrivalSeconds: 'asc' },
      take: MAX_CANDIDATES,
    });

    const serviceDate = toGtfsDate(date);
    return stopTimes.map((stopTime) => ({
      tripId: stopTime.tripId,
      stopId: stopTime.stopId,
      stopSequence: stopTime.stopSequence,
      scheduledTime: dayStart + stopTime.arrivalSeconds,
      serviceDate,
      headsign: stopTime.stopHeadsign ?? stopTime.trip.headsign,
      route: {
        id: stopTime.trip.route.id,
        shortName: stopTime.trip.route.shortName,
        longName: stopTime.trip.route.longName,
        type: stopTime.trip.route.type,
      },
    }));
  }

  /** Services that run on a date: calendar.txt, plus or minus the calendar_dates.txt exceptions. */
  private async activeServiceIds(date: LocalDate): Promise<string[]> {
    const dbDate = toDbDate(date);
    const [regular, exceptions] = await Promise.all([
      this.prisma.calendar.findMany({
        where: { [weekdayOf(date)]: true, startDate: { lte: dbDate }, endDate: { gte: dbDate } },
        select: { serviceId: true },
      }),
      this.prisma.calendarDate.findMany({
        where: { date: dbDate },
        select: { serviceId: true, exceptionType: true },
      }),
    ]);

    const services = new Set(regular.map((row) => row.serviceId));
    for (const { serviceId, exceptionType } of exceptions) {
      if (exceptionType === 1) {
        services.add(serviceId);
      } else if (exceptionType === 2) {
        services.delete(serviceId);
      }
    }
    return [...services];
  }
}
