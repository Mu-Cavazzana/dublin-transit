import type {
  Arrival,
  ArrivalRoute,
  ArrivalStatus,
  LuasLine,
  NextScheduled,
  StopArrivals,
} from '@dublin-transit/contract';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { tramTime } from '../luas/find-tram';
import { type CachedForecast, LuasForecastService } from '../luas/luas-forecast.service';
import { lineOf } from '../luas/luas-line';
import { PrismaService } from '../prisma/prisma.service';
import type { RealtimeTripUpdate } from '../realtime/gtfs-realtime-decoder';
import {
  type LastPrediction,
  RealtimeCacheService,
  type TripRun,
} from '../realtime/realtime-cache.service';
import { activeServiceIds } from './active-services';
import { predictArrival } from './arrival-prediction';
import {
  isListed,
  type KnownArrival,
  NO_DELAY_SECONDS,
  NO_SIGNAL_LISTED_SECONDS,
  repeatsTimetable,
  withoutLiveTime,
} from './live-signal';
import { addDays, localDateAt, serviceDayStart, toGtfsDate, type LocalDate } from './service-day';

/** How far ahead to look for arrivals. */
export const LOOKAHEAD_SECONDS = 2 * 3600;
/** How far back to look, so buses running up to this late are still listed. */
export const LOOKBACK_SECONDS = 2 * 3600;
/** GTFS pickup_type where nobody can board, such as at the last stop of a trip. */
const NO_PICKUP = 1;
/** GTFS route_type of a tram. The feed never has the Luas, so its trams cannot lose a signal. */
const TRAM = 0;
/**
 * How many days ahead to look for the next bus when none comes in the next hours. Some stops only
 * have school buses, which stop for the Christmas holidays.
 */
const NEXT_WITHIN_DAYS = 14;
/**
 * Upper bound on scheduled rows read per service day. Buses that already left count too, so it
 * leaves room for a very busy stop: one bus every 15 seconds.
 */
const MAX_CANDIDATES = 1000;

const toIso = (epochSeconds: number) => new Date(epochSeconds * 1000).toISOString();

/** False when the bus is canceled or will not stop here. */
const canBoard = (status: ArrivalStatus) => status === 'realtime' || status === 'scheduled';

/** A stop time of the timetable, on one service day. */
type Candidate = Awaited<ReturnType<ArrivalsService['scheduledStops']>>[number];

/** The route and the destination of a bus or tram of the timetable, as the API answers them. */
function rideOf({
  stopHeadsign,
  trip,
}: {
  stopHeadsign: string | null;
  trip: { headsign: string | null; route: ArrivalRoute };
}): Pick<Arrival, 'route' | 'headsign'> {
  const { id, shortName, longName, type } = trip.route;
  return {
    route: { id, shortName, longName, type },
    headsign: stopHeadsign ?? trip.headsign,
  };
}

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

    // A Luas stop has one platform per direction: either one shows both.
    const stopIds = [
      ...new Set([
        stop.id,
        ...children.map((child) => child.id),
        ...(luasStop?.platforms.map((platform) => platform.stopId) ?? []),
      ]),
    ];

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
          nextScheduled:
            forecast.trams.length === 0 ? await this.firstScheduledAfter(stopIds, now) : null,
        };
      }
    }

    const candidates = (
      await Promise.all(
        serviceDatesAround(now).map((date) => this.scheduledStops(stopIds, date, now)),
      )
    ).flat();

    const { predictions, feedTimestamp } = await this.predict(candidates, now);
    const expected = candidates
      .flatMap((candidate, index) => {
        const prediction = predictions[index];
        return prediction && isListed(prediction, now) ? [{ candidate, prediction }] : [];
      })
      .sort((a, b) => a.prediction.expectedTime - b.prediction.expectedTime);

    const arrivals = expected.slice(0, limit).map(({ candidate, prediction }): Arrival => ({
      tripId: candidate.tripId,
      route: candidate.route,
      headsign: candidate.headsign,
      direction: null,
      status: prediction.status,
      scheduledArrival: toIso(candidate.scheduledTime),
      expectedArrival: toIso(prediction.expectedTime),
      delaySeconds: prediction.delay,
      minutes: Math.max(0, Math.floor((prediction.expectedTime - now) / 60)),
      noSignal: prediction.noSignal && {
        lastSeenAt:
          prediction.noSignal.lastSeenAt === null ? null : toIso(prediction.noSignal.lastSeenAt),
        delaySeconds: prediction.noSignal.delay,
      },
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
      nextScheduled: expected.some(
        ({ prediction: { status, noSignal } }) => canBoard(status) && noSignal === null,
      )
        ? null
        : await this.firstScheduledAfter(stopIds, now + LOOKAHEAD_SECONDS),
    };
  }

  /** What is known about each candidate, in the same order, or null for a bus that has passed. */
  private async predict(
    candidates: Candidate[],
    now: number,
  ): Promise<{ predictions: (KnownArrival | null)[]; feedTimestamp: number | null }> {
    const { tripUpdates, lastPredictions, feedTimestamp } = await this.realtimeOf(candidates);
    const fromFeed = candidates.map((candidate, index) =>
      predictArrival(candidate, tripUpdates[index] ?? undefined),
    );
    // Without a fresh feed no bus has a signal, which says nothing about any of them.
    if (feedTimestamp === null) {
      return {
        predictions: fromFeed.map((known) => ({ ...known, noSignal: null })),
        feedTimestamp,
      };
    }
    // Only a bus that had a delay can still be listed after this.
    const oldest = now - NO_SIGNAL_LISTED_SECONDS - NO_DELAY_SECONDS;
    const starts = await this.tripStarts(
      candidates.filter(
        ({ route, scheduledTime }) => route.type !== TRAM && scheduledTime >= oldest,
      ),
    );

    const predictions = candidates.map((candidate, index): KnownArrival | null => {
      const known = { ...fromFeed[index], noSignal: null };
      const start = starts.get(candidate.tripId);
      const startsAt = start === undefined ? null : candidate.dayStart + start;
      if (known.status === 'scheduled' && candidate.route.type !== TRAM) {
        return withoutLiveTime(candidate, lastPredictions[index] ?? null, startsAt, now);
      }
      return known.status === 'realtime' && repeatsTimetable(known.delay, now, startsAt)
        ? { ...known, status: 'scheduled', expectedTime: candidate.scheduledTime, delay: null }
        : known;
    });
    return { predictions, feedTimestamp };
  }

  /** When each trip leaves its first stop, in seconds after midnight of its service day. */
  private async tripStarts(runs: TripRun[]): Promise<Map<string, number>> {
    if (runs.length === 0) {
      return new Map();
    }
    const starts = await this.prisma.stopTime.groupBy({
      by: ['tripId'],
      where: { tripId: { in: runs.map(({ tripId }) => tripId) } },
      _min: { departureSeconds: true },
    });
    return new Map(starts.map(({ tripId, _min }) => [tripId, _min.departureSeconds ?? 0]));
  }

  /** Realtime data for the runs. While Redis fails there is none, and the timetable applies. */
  private async realtimeOf(runs: TripRun[]): Promise<{
    tripUpdates: (RealtimeTripUpdate | null)[];
    lastPredictions: (LastPrediction | null)[];
    feedTimestamp: number | null;
  }> {
    try {
      const [tripUpdates, lastPredictions, feedTimestamp] = await Promise.all([
        this.realtime.getTripUpdates(runs),
        this.realtime.getLastPredictions(runs),
        this.realtime.getFeedTimestamp(),
      ]);
      return { tripUpdates, lastPredictions, feedTimestamp };
    } catch (error) {
      this.logger.warn(`No realtime data, using the timetable: ${(error as Error).message}`);
      return { tripUpdates: [], lastPredictions: [], feedTimestamp: null };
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
      .map((tram) => ({ tram, expectedTime: tramTime(forecast, tram) }))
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
        noSignal: null,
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

  /** The first bus or tram of the timetable after an instant, or null when none comes for days. */
  private async firstScheduledAfter(
    stopIds: string[],
    after: number,
  ): Promise<NextScheduled | null> {
    const today = localDateAt(after);
    let first: { time: number; next: NextScheduled } | null = null;
    // Trips after midnight can belong to the service day before.
    for (let day = -1; day <= NEXT_WITHIN_DAYS; day++) {
      const date = addDays(today, day);
      const dayStart = serviceDayStart(date);
      // This day and the ones after it can only have later trips.
      if (first && first.time <= dayStart) {
        break;
      }
      const stopTime = await this.prisma.stopTime.findFirst({
        where: {
          stopId: { in: stopIds },
          arrivalSeconds: { gt: Math.ceil(after - dayStart) },
          pickupType: { not: NO_PICKUP },
          trip: { serviceId: { in: await activeServiceIds(this.prisma, date) } },
        },
        include: { trip: { include: { route: true } } },
        orderBy: { arrivalSeconds: 'asc' },
      });
      if (!stopTime) {
        continue;
      }
      const time = dayStart + stopTime.arrivalSeconds;
      if (!first || time < first.time) {
        first = { time, next: { ...rideOf(stopTime), scheduledArrival: toIso(time) } };
      }
    }
    return first?.next ?? null;
  }

  /** Scheduled stops on one service day that fall inside the time window around now. */
  private async scheduledStops(stopIds: string[], date: LocalDate, now: number) {
    const serviceIds = await activeServiceIds(this.prisma, date);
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
        pickupType: { not: NO_PICKUP },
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
      dayStart,
      ...rideOf(stopTime),
    }));
  }
}
