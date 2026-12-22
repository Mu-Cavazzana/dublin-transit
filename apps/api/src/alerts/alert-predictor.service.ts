import { Injectable, Logger } from '@nestjs/common';
import { type ArrivalPrediction, predictArrival } from '../arrivals/arrival-prediction';
import type { Alert } from '../generated/prisma/client';
import type { RealtimeTripUpdate } from '../realtime/gtfs-realtime-decoder';
import { RealtimeCacheService } from '../realtime/realtime-cache.service';

/** The bus of an alert, at the stop where the rider waits. */
export type AlertRun = Pick<
  Alert,
  'tripId' | 'serviceDate' | 'stopId' | 'stopSequence' | 'scheduledArrival' | 'delaySeconds'
>;

/** Works out when the bus of each alert arrives, as the page of the stop does. */
@Injectable()
export class AlertPredictor {
  private readonly logger = new Logger(AlertPredictor.name);

  constructor(private readonly realtime: RealtimeCacheService) {}

  /** One prediction for each run, in the same order. */
  async predict(runs: AlertRun[]): Promise<ArrivalPrediction[]> {
    const tripUpdates = await this.tripUpdatesOf(runs);
    return runs.map((run, index) => {
      const scheduledTime = run.scheduledArrival.getTime() / 1000;
      const prediction = predictArrival({ ...run, scheduledTime }, tripUpdates[index] ?? undefined);
      // Without a new delay the last one still applies. By the timetable alone, a bus that is
      // running late would seem to be gone already.
      const delay = prediction.delay ?? run.delaySeconds;
      return { status: prediction.status, delay, expectedTime: scheduledTime + (delay ?? 0) };
    });
  }

  /** The live times of the runs. While Redis fails there are none. */
  private async tripUpdatesOf(runs: AlertRun[]): Promise<(RealtimeTripUpdate | null)[]> {
    try {
      return await this.realtime.getTripUpdates(runs);
    } catch (error) {
      this.logger.warn(`No live times for the alerts: ${(error as Error).message}`);
      return [];
    }
  }
}
