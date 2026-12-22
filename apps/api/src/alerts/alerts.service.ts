import type { Alert, NewAlert } from '@dublin-transit/contract';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { activeServiceIds } from '../arrivals/active-services';
import { LOOKAHEAD_SECONDS } from '../arrivals/arrivals.service';
import { serviceDayStartingAt, toGtfsDate } from '../arrivals/service-day';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AlertPredictor } from './alert-predictor.service';
import { leaveTime } from './next-step';

export const MAX_ALERTS_PER_DEVICE = 5;
/** Any fixed number: it tells these locks apart from the other advisory locks in the database. */
const DEVICE_LOCK = 5921;

const TRAM = 0;

const toIso = (epochSeconds: number) => new Date(epochSeconds * 1000).toISOString();

@Injectable()
export class AlertsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly predictor: AlertPredictor,
  ) {}

  /** Keeps an alert until it is time to leave, or says why there is no point in it. */
  async create(
    { walkMinutes, subscription, ...bus }: NewAlert,
    now = Date.now() / 1000,
  ): Promise<Alert> {
    if (Date.parse(bus.scheduledArrival) / 1000 > now + LOOKAHEAD_SECONDS) {
      const hours = LOOKAHEAD_SECONDS / 3600;
      throw new BadRequestException(`The bus must be due in the next ${hours} hours`);
    }
    const run = await this.findRun(bus);

    const [{ status, expectedTime, delay }] = await this.predictor.predict([
      { ...run, delaySeconds: null },
    ]);
    if (status === 'canceled') {
      throw new ConflictException('This bus was canceled');
    }
    if (status === 'skipped') {
      throw new ConflictException('This bus will not stop here');
    }
    const leaveAt = leaveTime(expectedTime, walkMinutes);
    if (leaveAt < now) {
      throw new ConflictException('It is too late to walk to the stop for this bus');
    }

    const id = await this.save({
      ...run,
      endpoint: subscription.endpoint,
      ...subscription.keys,
      walkMinutes,
      delaySeconds: delay,
    });
    return { id, expectedArrival: toIso(expectedTime), leaveAt: toIso(leaveAt) };
  }

  async cancel(id: string): Promise<void> {
    await this.prisma.alert.deleteMany({ where: { id } });
  }

  /** Finds a bus in the timetable as the page of the stop names it: by its trip and its time. */
  private async findRun({
    stopId,
    tripId,
    scheduledArrival,
  }: Pick<NewAlert, 'stopId' | 'tripId' | 'scheduledArrival'>) {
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
    for (const { stop, trip, ...stopTime } of stopTimes) {
      const dayStart = Date.parse(scheduledArrival) / 1000 - stopTime.arrivalSeconds;
      const date = serviceDayStartingAt(dayStart);
      if (!date || !(await activeServiceIds(this.prisma, date)).includes(trip.serviceId)) {
        continue;
      }
      if (trip.route.type === TRAM) {
        throw new BadRequestException('Alerts are only for buses');
      }
      return {
        tripId,
        serviceDate: toGtfsDate(date),
        stopId: stop.id,
        stopSequence: stopTime.stopSequence,
        stopName: stop.name,
        routeName: trip.route.shortName ?? trip.route.id,
        headsign: stopTime.stopHeadsign ?? trip.headsign,
        scheduledArrival: new Date(scheduledArrival),
      };
    }
    throw new NotFoundException('No such bus at this stop in the timetable');
  }

  /** Saves an alert in the place of the one that the device had for the same bus, if any. */
  private async save(alert: Prisma.AlertCreateInput): Promise<string> {
    const { endpoint, tripId, serviceDate, stopId, stopSequence } = alert;
    return this.prisma.$transaction(async (transaction) => {
      // Requests of one device wait for each other here. Otherwise some that arrive together
      // would all count the alerts before any of them is saved.
      await transaction.$executeRaw`
        SELECT pg_advisory_xact_lock(${DEVICE_LOCK}::int, hashtext(${endpoint}))`;
      await transaction.alert.deleteMany({
        where: { endpoint, tripId, serviceDate, stopId, stopSequence },
      });
      if ((await transaction.alert.count({ where: { endpoint } })) >= MAX_ALERTS_PER_DEVICE) {
        throw new ConflictException(`This device already has ${MAX_ALERTS_PER_DEVICE} alerts`);
      }
      const { id } = await transaction.alert.create({ data: alert, select: { id: true } });
      return id;
    });
  }
}
