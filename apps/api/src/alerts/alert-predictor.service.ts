import type { LuasDirection } from '@dublin-transit/contract';
import { Injectable, Logger } from '@nestjs/common';
import { type ArrivalPrediction, predictArrival } from '../arrivals/arrival-prediction';
import { findTram, tramTime } from '../luas/find-tram';
import { type CachedForecast, LuasForecastService } from '../luas/luas-forecast.service';
import type { LuasTram } from '../luas/luas-xml';
import type { RealtimeTripUpdate } from '../realtime/gtfs-realtime-decoder';
import { RealtimeCacheService } from '../realtime/realtime-cache.service';

/** The bus of an alert, at the stop where the rider waits. */
export interface BusRun {
  tripId: string;
  /** Service day, as YYYYMMDD. */
  serviceDate: string;
  stopId: string;
  stopSequence: number;
  luasCode: null;
  scheduledArrival: Date;
  /** The last delay that the live times gave. */
  delaySeconds: number | null;
}

/** The tram of an alert, which only its time tells apart from the others to the same place. */
export interface TramRun {
  /** The code of the Luas stop where the rider waits. */
  luasCode: string;
  direction: LuasDirection;
  headsign: string;
  /** When the forecast expected it at the time of the request. */
  scheduledArrival: Date;
  /** How much later it is now, by the last forecast that had it. */
  delaySeconds: number | null;
}

/** An alert in the database has the fields of one of the two, and null in the other ones. */
export type AlertRun = BusRun | TramRun;

/** Works out when the bus or tram of each alert arrives, as the page of the stop does. */
@Injectable()
export class AlertPredictor {
  private readonly logger = new Logger(AlertPredictor.name);

  constructor(
    private readonly realtime: RealtimeCacheService,
    private readonly luasForecasts: LuasForecastService,
  ) {}

  /** One prediction for each run, in the same order. */
  async predict(runs: AlertRun[]): Promise<ArrivalPrediction[]> {
    const [tripUpdates, forecasts] = await Promise.all([
      this.tripUpdatesOf(runs.filter((run) => run.luasCode === null)),
      this.forecastsOf(runs.filter((run) => run.luasCode !== null)),
    ]);
    return runs.map((run) => {
      const scheduledTime = run.scheduledArrival.getTime() / 1000;
      const prediction =
        run.luasCode === null
          ? predictArrival({ ...run, scheduledTime }, tripUpdates.get(run))
          : predictTram(run, forecasts.get(run.luasCode));
      // Without a new delay the last one still applies. By the timetable alone, a bus that is
      // running late would seem to be gone already.
      const delay = prediction.delay ?? run.delaySeconds;
      return { status: prediction.status, delay, expectedTime: scheduledTime + (delay ?? 0) };
    });
  }

  /** The live times of the buses that have them. While Redis fails there are none. */
  private async tripUpdatesOf(buses: BusRun[]): Promise<Map<BusRun, RealtimeTripUpdate>> {
    try {
      const updates = await this.realtime.getTripUpdates(buses);
      return new Map(
        buses.flatMap((bus, index) => {
          const update = updates[index];
          return update ? [[bus, update]] : [];
        }),
      );
    } catch (error) {
      this.logger.warn(`No live times for the alerts: ${(error as Error).message}`);
      return new Map();
    }
  }

  /** The live forecast of each stop, by its code. All the trams of a stop share one. */
  private async forecastsOf(trams: TramRun[]): Promise<Map<string, CachedForecast | null>> {
    const codes = [...new Set(trams.map(({ luasCode }) => luasCode))];
    return new Map(
      await Promise.all(
        codes.map(async (code) => [code, await this.luasForecasts.getForecast(code)] as const),
      ),
    );
  }
}

/** The tram of an alert in a forecast, or null when the forecast does not have it. */
export function tramOf(
  { direction, headsign, scheduledArrival, delaySeconds }: TramRun,
  forecast: CachedForecast,
): LuasTram | null {
  const expectedTime = scheduledArrival.getTime() / 1000 + (delaySeconds ?? 0);
  return findTram(forecast, { direction, destination: headsign, expectedTime });
}

/** Without a forecast that has the tram there is no new delay, as for a bus without live times. */
function predictTram(
  run: TramRun,
  forecast: CachedForecast | null | undefined,
): Pick<ArrivalPrediction, 'status' | 'delay'> {
  const tram = forecast && tramOf(run, forecast);
  if (!tram) {
    return { status: 'scheduled', delay: null };
  }
  const delay = tramTime(forecast, tram) - run.scheduledArrival.getTime() / 1000;
  return { status: 'realtime', delay: Math.round(delay) };
}
