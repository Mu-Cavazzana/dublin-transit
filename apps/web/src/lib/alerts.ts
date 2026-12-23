import {
  ApiError,
  type Arrival,
  cancelAlert,
  createAlert,
  getAlert,
  getAlertKey,
  type NewAlert,
} from './api';
import type { AlertRide } from './arrivals';
import { forgetAlert, forgetAllAlerts, keepAlert, readAlerts, updateAlert } from './kept-alerts';

/** "Time to leave" alerts: what this browser needs to get their notifications. */

/**
 * - `ready`: it can get them, although it may still have to ask the user.
 * - `blocked`: the user refused notifications from this site.
 * - `insecure`: browsers allow them only on HTTPS sites and on localhost.
 * - `not-installed`: an iPhone or iPad, where only apps on the Home Screen can have them.
 * - `outdated`: such an app, before iOS 16.4.
 * - `unsupported`: any other browser without them.
 */
export type AlertSupport =
  'ready' | 'blocked' | 'insecure' | 'not-installed' | 'outdated' | 'unsupported';

export function alertSupport(): AlertSupport {
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) {
    return Notification.permission === 'denied' ? 'blocked' : 'ready';
  }
  if (!window.isSecureContext) {
    return 'insecure';
  }
  // Only Safari has this: true in an app on the Home Screen, false in a tab.
  const { standalone } = navigator as { standalone?: boolean };
  if (standalone === undefined) {
    return 'unsupported';
  }
  return standalone ? 'outdated' : 'not-installed';
}

/** Why there is no alert, in words for the user. */
export class AlertError extends Error {
  override name = 'AlertError';
}

/** Gives up on a browser that takes longer than this to turn on notifications. */
export const SUBSCRIBE_TIMEOUT_MS = 15_000;

/**
 * Asks the server for an alert, in the place of the one that this device already has for the same
 * bus or tram, if any. Call it from a click: some browsers only ask for permission then.
 */
export async function setAlert(
  alert: AlertRide & { walkMinutes: number },
  replacedId?: string,
): Promise<void> {
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new AlertError('Allow notifications to get the alert.');
  }
  try {
    const { publicKey } = await getAlertKey();
    const subscription = await subscribe(publicKey);
    const { id } = await createAlert({ ...alert, subscription });
    await keepAlert({ ...alert, id }, replacedId);
  } catch (error) {
    if (error instanceof AlertError) {
      throw error;
    }
    // The bus or tram is gone or canceled, or the device has too many alerts: the API says which.
    if (error instanceof ApiError && (error.status === 404 || error.status === 409)) {
      throw new AlertError(`${error.message}.`);
    }
    throw new AlertError('Could not set the alert. Try again.', { cause: error });
  }
}

/** Cancels an alert. If the server cannot be reached it stays, as its notification will come. */
export async function unsetAlert(id: string): Promise<void> {
  try {
    await cancelAlert(id);
  } catch (error) {
    throw new AlertError('Could not cancel the alert. Try again.', { cause: error });
  }
  await forgetAlert(id);
}

/**
 * Asks the server when the trams of the alerts at a stop arrive now. The page tells a tram from the
 * others only by its time, and that can change a lot while the page is closed.
 */
export async function followTrams(stopId: string): Promise<void> {
  const alerts = (await readAlerts()).filter((alert) => alert.stopId === stopId);
  await Promise.all(
    alerts.map(async (alert) => {
      if ('tripId' in alert) return;
      try {
        const { expectedArrival } = await getAlert(alert.id);
        await updateAlert({ ...alert, expectedArrival });
      } catch (error) {
        // Without a connection, the last time that is known stays.
        if (error instanceof ApiError && error.status === 404) {
          await forgetAlert(alert.id);
        }
      }
    }),
  );
}

/** Where the server can send notifications to this browser. */
async function subscribe(publicKey: string): Promise<NewAlert['subscription']> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('Took too long')), SUBSCRIBE_TIMEOUT_MS);
  });
  try {
    const { endpoint, keys } = (
      await Promise.race([findOrMakeSubscription(publicKey), timeout])
    ).toJSON() as NewAlert['subscription'];
    return { endpoint, keys };
  } catch (error) {
    throw new AlertError('Your browser could not turn on notifications.', { cause: error });
  } finally {
    clearTimeout(timer);
  }
}

async function findOrMakeSubscription(publicKey: string): Promise<PushSubscription> {
  const { pushManager } = await navigator.serviceWorker.ready;
  const current = await pushManager.getSubscription();
  if (current && toBase64Url(current.options.applicationServerKey) === publicKey) {
    return current;
  }
  // The server lost its database, and the alerts with it. A browser has one subscription at a
  // time, and the push service would refuse a message signed with another key.
  await current?.unsubscribe();
  await forgetAllAlerts();
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
}

function toBase64Url(bytes: ArrayBuffer | null): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes ?? [])))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

/** When to leave for a bus or tram, in epoch milliseconds. The server works it out the same way. */
export function leaveTime({ expectedArrival }: Arrival, walkMinutes: number): number {
  return Date.parse(expectedArrival) - walkMinutes * 60_000;
}

const WALK_KEY = 'dublin-transit:walk-minutes';
const DEFAULT_WALK_MINUTES = 5;
/** The longest walk that the API takes. */
export const MAX_WALK_MINUTES = 60;

/** How long the walk to the stop took in the last alert: most people use the same few stops. */
export function readWalkMinutes(): number {
  try {
    const minutes = Number(window.localStorage.getItem(WALK_KEY));
    const valid = Number.isInteger(minutes) && minutes >= 1 && minutes <= MAX_WALK_MINUTES;
    return valid ? minutes : DEFAULT_WALK_MINUTES;
  } catch {
    // Storage can be blocked, for example in some private windows.
    return DEFAULT_WALK_MINUTES;
  }
}

export function keepWalkMinutes(minutes: number): void {
  try {
    window.localStorage.setItem(WALK_KEY, String(minutes));
  } catch {
    // Full or blocked storage: the next alert starts from the default again.
  }
}
