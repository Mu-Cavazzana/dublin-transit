import type { AlertMessage } from '@dublin-transit/contract';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { generateRequestDetails } from 'web-push';
import type { Env } from '../config/env.validation';
import type { Alert } from '../generated/prisma/client';
import { PushKeysService } from './push-keys.service';

/** Gives up on a request that hangs, so one slow push service never holds the other alerts. */
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * - `sent`: the push service has the message and delivers it.
 * - `unsubscribed`: the browser no longer wants notifications.
 * - `refused`: the message is wrong for the push service, and would be again.
 * - `unavailable`: it may work later.
 */
export type PushResult = 'sent' | 'unsubscribed' | 'refused' | 'unavailable';

/** Where a browser gets its notifications, and the keys that encrypt them. */
export type Subscription = Pick<Alert, 'endpoint' | 'p256dh' | 'auth'>;

/** Sends notifications to browsers with the Web Push protocol (RFC 8030). */
@Injectable()
export class PushClient {
  private readonly logger = new Logger(PushClient.name);

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly keys: PushKeysService,
  ) {}

  /** Sends a message. The push service forgets it if the device stays offline for `ttlSeconds`. */
  async send(
    { endpoint, p256dh, auth }: Subscription,
    message: AlertMessage,
    ttlSeconds: number,
  ): Promise<PushResult> {
    const { publicKey, privateKey } = await this.keys.get();
    const { method, headers, body } = generateRequestDetails(
      { endpoint, keys: { p256dh, auth } },
      JSON.stringify(message),
      {
        TTL: ttlSeconds,
        // Wakes up a phone that is saving battery.
        urgency: 'high',
        vapidDetails: {
          subject: this.config.get('PUSH_CONTACT', { infer: true }),
          publicKey,
          privateKey,
        },
      },
    );

    // Only the name of the server goes to the log: with the whole address, anyone could try to
    // send notifications to the device.
    const { host } = new URL(endpoint);
    let response: Response;
    let answer: string;
    try {
      response = await fetch(endpoint, {
        method,
        headers,
        body,
        // The address was checked, but the one of a redirect was not.
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      answer = await response.text();
    } catch (error) {
      // fetch() only says that it failed: the reason is in the cause.
      const { message: failure, cause } = error as Error & { cause?: Error };
      this.logger.warn(`Could not reach ${host}: ${cause?.message || failure}`);
      return 'unavailable';
    }

    const { ok, status } = response;
    if (ok) {
      return 'sent';
    }
    if (status === 404 || status === 410) {
      return 'unsubscribed';
    }
    if (status === 429 || status >= 500) {
      this.logger.warn(`${host} cannot take a notification now: it answered ${status}`);
      return 'unavailable';
    }
    this.logger.error(`${host} refused a notification: ${status} ${answer.slice(0, 200)}`);
    return 'refused';
  }
}
