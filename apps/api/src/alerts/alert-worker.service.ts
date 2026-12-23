import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ArrivalPrediction } from '../arrivals/arrival-prediction';
import type { Env } from '../config/env.validation';
import type { Alert } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AlertPredictor, type AlertRun } from './alert-predictor.service';
import { CHECK_INTERVAL_SECONDS, nextStep } from './next-step';
import { PushClient } from './push.client';

/**
 * Looks at the bus or tram of every alert again and again, and sends the notification when it is time to
 * leave. It runs inside the API process, and stays off in tests.
 */
@Injectable()
export class AlertWorkerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(AlertWorkerService.name);
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly prisma: PrismaService,
    private readonly predictor: AlertPredictor,
    private readonly push: PushClient,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get('NODE_ENV', { infer: true }) !== 'test') {
      void this.run();
    }
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  /** The interval counts from the end of a check, so two of them never send the same alert. */
  private async run(): Promise<void> {
    try {
      await this.check();
    } catch (error) {
      this.logger.error(`Could not check the alerts: ${(error as Error).message}`);
    }
    if (!this.stopped) {
      this.timer = setTimeout(() => void this.run(), CHECK_INTERVAL_SECONDS * 1000);
    }
  }

  /** Looks at every alert once. One that fails stays for the next time, and holds no other. */
  async check(now = Date.now() / 1000): Promise<void> {
    const alerts = (await this.prisma.alert.findMany()) as (Alert & AlertRun)[];
    const predictions = await this.predictor.predict(alerts);
    await Promise.all(
      alerts.map(async (alert, index) => {
        try {
          await this.follow(alert, predictions[index], now);
        } catch (error) {
          this.logger.error(`Could not send an alert: ${(error as Error).message}`);
        }
      }),
    );
  }

  private async follow(alert: Alert, prediction: ArrivalPrediction, now: number): Promise<void> {
    const { id, endpoint } = alert;
    const { expectedTime, delay } = prediction;
    const step = nextStep(prediction, alert.walkMinutes, now);

    if (step === 'wait') {
      if (delay !== alert.delaySeconds) {
        await this.prisma.alert.updateMany({ where: { id }, data: { delaySeconds: delay } });
      }
      return;
    }

    if (step !== 'give up') {
      const result = await this.push.send(
        alert,
        {
          type: step,
          alertId: id,
          stop: { id: alert.stopId, name: alert.stopName },
          route: alert.routeName,
          headsign: alert.headsign,
          expectedArrival: new Date(expectedTime * 1000).toISOString(),
        },
        // After the bus or tram is gone, the message is useless.
        Math.max(1, Math.ceil(expectedTime - now)),
      );
      if (result === 'unavailable') {
        return;
      }
      if (result === 'unsubscribed') {
        await this.prisma.alert.deleteMany({ where: { endpoint } });
        return;
      }
    }
    await this.prisma.alert.deleteMany({ where: { id } });
  }
}
