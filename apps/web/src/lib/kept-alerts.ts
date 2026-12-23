import type { NewAlert } from './api';
import type { AlertBus } from './arrivals';

/**
 * The alerts that this device is waiting for. No endpoint lists them, so the page only knows the
 * ones that it keeps here. They are in the browser's Cache storage because the service worker
 * takes them out when their notification arrives, and it cannot use localStorage.
 */

export interface KeptAlert extends Omit<NewAlert, 'subscription'> {
  /** Cancels the alert on the server. */
  id: string;
}

const CACHE = 'alerts';
/** Tells every page and tab that the alerts changed. */
const CHANNEL = 'dublin-transit:alerts';

/** The API lists a late bus for this long after its scheduled time, so its alert ends by then. */
const LATEST_MS = 2 * 60 * 60 * 1000;

const pathOf = (id: string) => `/alerts/${encodeURIComponent(id)}`;

/** Whether an alert is for that bus, or for the same one as another alert. */
export function isSameBus(a: AlertBus, b: AlertBus): boolean {
  return (
    a.stopId === b.stopId && a.tripId === b.tripId && a.scheduledArrival === b.scheduledArrival
  );
}

/** The alerts, oldest first. Forgets the ones of buses that are long gone. */
export async function readAlerts(): Promise<KeptAlert[]> {
  const cache = await caches.open(CACHE);
  const kept = await Promise.all(
    (await cache.matchAll()).map((entry) => entry.json() as Promise<KeptAlert>),
  );
  const isOver = ({ scheduledArrival }: KeptAlert) =>
    Date.parse(scheduledArrival) + LATEST_MS < Date.now();
  await Promise.all(kept.filter(isOver).map(({ id }) => cache.delete(pathOf(id))));
  return kept.filter((alert) => !isOver(alert));
}

/** Keeps an alert, in the place of the one for the same bus, as the server does. */
export async function keepAlert(alert: KeptAlert): Promise<void> {
  const replaced = (await readAlerts()).filter((kept) => isSameBus(kept, alert));
  const cache = await caches.open(CACHE);
  await cache.put(pathOf(alert.id), Response.json(alert));
  await remove(replaced);
}

export async function forgetAlert(id: string): Promise<void> {
  await remove([{ id }]);
}

export async function forgetAllAlerts(): Promise<void> {
  await remove(await readAlerts());
}

async function remove(alerts: Pick<KeptAlert, 'id'>[]): Promise<void> {
  const cache = await caches.open(CACHE);
  await Promise.all(alerts.map(({ id }) => cache.delete(pathOf(id))));
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(null);
  channel.close();
}

/** Calls `onChange` when the alerts change here, in another tab or in the service worker. */
export function subscribeAlerts(onChange: () => void): () => void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = onChange;
  return () => channel.close();
}
