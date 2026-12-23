import type {
  Alert,
  LuasLine,
  NewAlert,
  NewBusAlert,
  NewTramAlert,
} from '@dublin-transit/contract';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { activeServiceIds } from '../arrivals/active-services';
import { LOOKAHEAD_SECONDS } from '../arrivals/arrivals.service';
import { serviceDayStartingAt, toGtfsDate } from '../arrivals/service-day';
import type { Alert as StoredAlert, Prisma } from '../generated/prisma/client';
import { findTram, tramTime } from '../luas/find-tram';
import { LuasForecastService } from '../luas/luas-forecast.service';
import { PrismaService } from '../prisma/prisma.service';
import { AlertPredictor, type AlertRun, tramOf } from './alert-predictor.service';
import { leaveTime } from './next-step';

export const MAX_ALERTS_PER_DEVICE = 5;
/** Any fixed number: it tells these locks apart from the other advisory locks in the database. */
const DEVICE_LOCK = 5921;

const TRAM = 0;

const toIso = (epochSeconds: number) => new Date(epochSeconds * 1000).toISOString();

const toAnswer = (id: string, expectedTime: number, walkMinutes: number): Alert => ({
  id,
  expectedArrival: toIso(expectedTime),
  leaveAt: toIso(leaveTime(expectedTime, walkMinutes)),
});

const LINE_NAMES: Record<LuasLine, string> = { red: 'Red Line', green: 'Green Line' };

/** What an alert keeps about its bus or tram. */
type Ride = AlertRun & Pick<StoredAlert, 'stopId' | 'stopName' | 'routeName' | 'headsign'>;

/** A bus or tram that a rider wants to catch. */
interface FoundRide {
  ride: Ride;
  /** Whether another alert is for this same bus or tram. */
  isSame: (alert: AlertRun) => boolean;
}

@Injectable()
export class AlertsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly predictor: AlertPredictor,
    private readonly luasForecasts: LuasForecastService,
  ) {}

  /** Keeps an alert until it is time to leave, or says why there is no point in it. */
  async create(
    { walkMinutes, subscription, ...wanted }: NewAlert,
    now = Date.now() / 1000,
  ): Promise<Alert> {
    const { ride, isSame } =
      'tripId' in wanted ? await this.findBus(wanted, now) : await this.findTram(wanted);

    const [{ status, expectedTime, delay }] = await this.predictor.predict([ride]);
    if (status === 'canceled') {
      throw new ConflictException('This bus was canceled');
    }
    if (status === 'skipped') {
      throw new ConflictException('This bus will not stop here');
    }
    if (leaveTime(expectedTime, walkMinutes) < now) {
      const vehicle = ride.luasCode === null ? 'bus' : 'tram';
      throw new ConflictException(`It is too late to walk to the stop for this ${vehicle}`);
    }

    const { endpoint, keys } = subscription;
    const id = await this.save(
      { ...ride, endpoint, ...keys, walkMinutes, delaySeconds: delay },
      isSame,
    );
    return toAnswer(id, expectedTime, walkMinutes);
  }

  /** An alert that still waits, by the live times of now. */
  async find(id: string): Promise<Alert> {
    const alert = await this.prisma.alert.findUnique({ where: { id } });
    if (!alert) {
      throw new NotFoundException('This alert is over');
    }
    const [{ expectedTime }] = await this.predictor.predict([alert as StoredAlert & AlertRun]);
    return toAnswer(id, expectedTime, alert.walkMinutes);
  }

  async cancel(id: string): Promise<void> {
    await this.prisma.alert.deleteMany({ where: { id } });
  }

  /** Finds a bus in the timetable as the page of the stop names it: by its trip and its time. */
  private async findBus(
    { stopId, tripId, scheduledArrival }: Omit<NewBusAlert, 'walkMinutes' | 'subscription'>,
    now: number,
  ): Promise<FoundRide> {
    if (Date.parse(scheduledArrival) / 1000 > now + LOOKAHEAD_SECONDS) {
      const hours = LOOKAHEAD_SECONDS / 3600;
      throw new BadRequestException(`The bus must be due in the next ${hours} hours`);
    }
    const stopTimes = await this.prisma.stopTime.findMany({
      where: {
        tripId,
        // The page of a station lists the buses of all its platforms.
        stop: { OR: [{ id: stopId }, { parentStation: stopId }] },
        // 1 means that nobody can board.
        pickupType: { not: 1 },
      },
      include: { stop: true, trip: { include: { route: true } } },
    });

    // The same trip runs on many days, and it can pass by a stop twice.
    for (const { stop, trip, stopSequence, ...stopTime } of stopTimes) {
      const dayStart = Date.parse(scheduledArrival) / 1000 - stopTime.arrivalSeconds;
      const date = serviceDayStartingAt(dayStart);
      if (!date || !(await activeServiceIds(this.prisma, date)).includes(trip.serviceId)) {
        continue;
      }
      if (trip.route.type === TRAM) {
        throw new BadRequestException('Alerts for trams need a live Luas forecast');
      }
      const serviceDate = toGtfsDate(date);
      return {
        ride: {
          tripId,
          serviceDate,
          stopId: stop.id,
          stopSequence,
          luasCode: null,
          stopName: stop.name,
          routeName: trip.route.shortName ?? trip.route.id,
          headsign: stopTime.stopHeadsign ?? trip.headsign,
          scheduledArrival: new Date(scheduledArrival),
          delaySeconds: null,
        },
        isSame: (alert) =>
          alert.luasCode === null &&
          alert.tripId === tripId &&
          alert.serviceDate === serviceDate &&
          alert.stopId === stop.id &&
          alert.stopSequence === stopSequence,
      };
    }
    throw new NotFoundException('No such bus at this stop in the timetable');
  }

  /** Finds a tram in the live forecast, which can be newer than the one that the rider saw. */
  private async findTram({
    stopId,
    direction,
    headsign,
    expectedArrival,
  }: Omit<NewTramAlert, 'walkMinutes' | 'subscription'>): Promise<FoundRide> {
    const [stop, platform] = await Promise.all([
      this.prisma.stop.findUnique({ where: { id: stopId } }),
      this.prisma.luasPlatform.findUnique({ where: { stopId }, include: { luasStop: true } }),
    ]);
    if (!stop || !platform) {
      throw new NotFoundException('No such Luas stop');
    }
    const { code, line } = platform.luasStop;
    const forecast = await this.luasForecasts.getForecast(code);
    if (!forecast) {
      throw new ServiceUnavailableException('There are no live Luas times right now');
    }
    const tram = findTram(forecast, {
      direction,
      destination: headsign,
      expectedTime: Date.parse(expectedArrival) / 1000,
    });
    if (!tram) {
      throw new NotFoundException('This tram is no longer in the live times of the stop');
    }
    return {
      ride: {
        luasCode: code,
        direction,
        headsign,
        stopId,
        stopName: stop.name,
        routeName: LINE_NAMES[line],
        scheduledArrival: new Date(tramTime(forecast, tram) * 1000),
        delaySeconds: null,
      },
      isSame: (alert) => alert.luasCode === code && tramOf(alert, forecast) === tram,
    };
  }

  /** Saves an alert in the place of the one that the device had for the same bus or tram. */
  private async save(alert: Prisma.AlertCreateInput, isSame: FoundRide['isSame']): Promise<string> {
    const { endpoint } = alert;
    return this.prisma.$transaction(async (transaction) => {
      // Requests of one device wait for each other here. Otherwise some that arrive together
      // would all count the alerts before any of them is saved.
      await transaction.$executeRaw`
        SELECT pg_advisory_xact_lock(${DEVICE_LOCK}::int, hashtext(${endpoint}))`;
      const kept = await transaction.alert.findMany({ where: { endpoint } });
      const replaced = (kept as (StoredAlert & AlertRun)[]).filter(isSame);
      if (kept.length - replaced.length >= MAX_ALERTS_PER_DEVICE) {
        throw new ConflictException(`This device already has ${MAX_ALERTS_PER_DEVICE} alerts`);
      }
      await transaction.alert.deleteMany({ where: { id: { in: replaced.map(({ id }) => id) } } });
      const { id } = await transaction.alert.create({ data: alert, select: { id: true } });
      return id;
    });
  }
}
