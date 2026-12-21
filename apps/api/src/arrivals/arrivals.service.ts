import type { Arrival, ArrivalRoute, LuasLine, StopArrivals } from '@dublin-transit/contract';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { type CachedForecast, LuasForecastService } from '../luas/luas-forecast.service';
import { lineOf } from '../luas/luas-line';
import { PrismaService } from '../prisma/prisma.service';
import type { RealtimeTripUpdate } from '../realtime/gtfs-realtime-decoder';
import { RealtimeCacheService, type TripRun } from '../realtime/realtime-cache.service';
import { predictArrival } from './arrival-prediction';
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
/** How far back to look, so buses running up to this late are still listed. */
export const LOOKBACK_SECONDS = 2 * 3600;
/**
 * Upper bound on scheduled rows read per service day. Buses that already left count too, so it
 * leaves room for a very busy stop: one bus every 15 seconds.
 */
const MAX_CANDIDATES = 1000;

const toIso = (epochSeconds: number) => new Date(epochSeconds * 1000).toISOString();

/**
 * The service days whose trips can fall inside the time window around now. Trips after midnight
 * belong to the previous day (times such as 25:10:00) or to the next one (00:20:00).
 */
function serviceDatesAround(now: number): LocalDate[] {
  const today = localDateAt(now);
  const tomorrow = addDays(today, 1);
  const dates = [addDays(today, -1), today];
  return serviceDayStart(tomorrow) <= now + LOOKAHEAD_SECONDS ? [...dates, tomorrow] : dates;
}

@Injectable()
export class ArrivalsService {
  private readonly logger = new Logger(ArrivalsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeCacheService,
    private readonly luasForecasts: LuasForecastService,
  ) {}

  /** Next arrivals at a stop, or at every platform of a station or a Luas stop. */
  async getArrivals(stopId: string, limit: number, now = Date.now() / 1000): Promise<StopArrivals> {
    const stop = await this.prisma.stop.findUnique({ where: { id: stopId } });
    if (!stop) {
      throw new NotFoundException(`Stop "${stopId}" not found`);
    }
    const [children, luasLink] = await Promise.all([
      this.prisma.stop.findMany({ where: { parentStation: stopId }, select: { id: true } }),
      this.prisma.luasPlatform.findUnique({
        where: { stopId },
        select: {
          luasStop: { select: { code: true, line: true, platforms: { select: { stopId: true } } } },
        },
      }),
    ]);
    const luasStop = luasLink?.luasStop ?? null;
    const stopSummary = {
      id: stop.id,
      code: stop.code,
      name: stop.name,
      lat: stop.lat,
      lon: stop.lon,
      isStation: stop.locationType === 1 || luasStop !== null,
    };

    if (luasStop) {
      const forecast = await this.luasForecasts.getForecast(luasStop.code);
      if (forecast) {
        return {
          stop: stopSummary,
          luas: {
            code: luasStop.code,
            line: luasStop.line,
            source: 'forecast',
            message: forecast.message,
          },
          generatedAt: toIso(now),
          realtimeUpdatedAt: toIso(forecast.fetchedAt),
          arrivals: await this.luasArrivals(luasStop.line, forecast, limit, now),
        };
      }
    }

    // A Luas stop has one platform per direction: either one shows both.
    const stopIds = [
      ...new Set([
        stop.id,
        ...children.map((child) => child.id),
        ...(luasStop?.platforms.map((platform) => platform.stopId) ?? []),
      ]),
    ];

    const candidates = (
      await Promise.all(
        serviceDatesAround(now).map((date) => this.scheduledStops(stopIds, date, now)),
      )
    ).flat();

    const { tripUpdates, feedTimestamp } = await this.realtimeOf(candidates);

    const arrivals = candidates
      .map((candidate, index) => ({
        candidate,
        prediction: predictArrival(candidate, tripUpdates[index] ?? undefined),
      }))
      .filter(({ prediction }) => prediction.expectedTime >= now)
      .sort((a, b) => a.prediction.expectedTime - b.prediction.expectedTime)
      .slice(0, limit)
      .map(({ candidate, prediction }): Arrival => ({
        tripId: candidate.tripId,
        route: candidate.route,
        headsign: candidate.headsign,
        direction: null,
        status: prediction.status,
        scheduledArrival: toIso(candidate.scheduledTime),
        expectedArrival: toIso(prediction.expectedTime),
        delaySeconds: prediction.delay,
        minutes: Math.floor((prediction.expectedTime - now) / 60),
      }));

    return {
      stop: stopSummary,
      luas: luasStop && {
        code: luasStop.code,
        line: luasStop.line,
        source: 'timetable',
        message: null,
      },
      generatedAt: toIso(now),
      realtimeUpdatedAt: feedTimestamp === null ? null : toIso(feedTimestamp),
      arrivals,
    };
  }

  /** Realtime data for the runs. While Redis fails there is none, and the timetable applies. */
  private async realtimeOf(runs: TripRun[]): Promise<{
    tripUpdates: (RealtimeTripUpdate | null)[];
    feedTimestamp: number | null;
  }> {
    try {
      const [tripUpdates, feedTimestamp] = await Promise.all([
        this.realtime.getTripUpdates(runs),
        this.realtime.getFeedTimestamp(),
      ]);
      return { tripUpdates, feedTimestamp };
    } catch (error) {
      this.logger.warn(`No realtime data, using the timetable: ${(error as Error).message}`);
      return { tripUpdates: [], feedTimestamp: null };
    }
  }

  /** Trams from a live Luas forecast, soonest first. Minutes count from when it was fetched. */
  private async luasArrivals(
    line: LuasLine,
    forecast: CachedForecast,
    limit: number,
    now: number,
  ): Promise<Arrival[]> {
    const route = await this.luasRoute(line);
    return forecast.trams
      .map((tram) => ({ tram, expectedTime: forecast.fetchedAt + tram.dueMinutes * 60 }))
      .sort((a, b) => a.expectedTime - b.expectedTime)
      .slice(0, limit)
      .map(({ tram, expectedTime }) => ({
        tripId: null,
        route,
        headsign: tram.destination,
        direction: tram.direction,
        status: 'realtime',
        scheduledArrival: null,
        expectedArrival: toIso(expectedTime),
        delaySeconds: null,
        minutes: Math.max(0, Math.floor((expectedTime - now) / 60)),
      }));
  }

  /** The GTFS route of a Luas line ("Green" or "Red"), so trams look like the timetable's. */
  private async luasRoute(line: LuasLine): Promise<ArrivalRoute> {
    const trams = await this.prisma.route.findMany({
      where: { type: 0 },
      orderBy: { id: 'asc' },
      select: { id: true, shortName: true, longName: true, type: true },
    });
    const route = trams.find(({ shortName }) => lineOf(shortName) === line);
    const name = line === 'red' ? 'Red' : 'Green';
    return route ?? { id: `LUAS_${name.toUpperCase()}`, shortName: name, longName: null, type: 0 };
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
        // 1 means that nobody can board, such as at the last stop of a trip.
        pickupType: { not: 1 },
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
