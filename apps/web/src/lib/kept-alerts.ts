import type { AlertRide } from './arrivals';

/**
 * The alerts that this device is waiting for. No endpoint lists them, so the page only knows the
 * ones that it keeps here. They are in the browser's Cache storage because the service worker
 * takes them out when their notification arrives, and it cannot use localStorage.
 */

export type KeptAlert = AlertRide & {
  /** Reads and cancels the alert on the server. */
  id: string;
  walkMinutes: number;
};

const CACHE = 'alerts';
/** Tells every page and tab that the alerts changed. */
const CHANNEL = 'dublin-transit:alerts';

/**
 * The API lists a late bus for this long after its scheduled time, so its alert ends by then. The
 * alert of a tram ends sooner, because its time follows the live forecast.
 */
const LATEST_MS = 2 * 60 * 60 * 1000;

const pathOf = (id: string) => `/alerts/${encodeURIComponent(id)}`;

/** The alerts, oldest first. Forgets the ones of buses and trams that are long gone. */
export async function readAlerts(): Promise<KeptAlert[]> {
  const cache = await caches.open(CACHE);
  const kept = await Promise.all(
    (await cache.matchAll()).map((entry) => entry.json() as Promise<KeptAlert>),
  );
  const isOver = (alert: KeptAlert) => {
    const due = 'tripId' in alert ? alert.scheduledArrival : alert.expectedArrival;
    return Date.parse(due) + LATEST_MS < Date.now();
  };
  await Promise.all(kept.filter(isOver).map(({ id }) => cache.delete(pathOf(id))));
  return kept.filter((alert) => !isOver(alert));
}

/** Keeps an alert. `replacedId` is the one that this device had for the same bus or tram. */
export async function keepAlert(alert: KeptAlert, replacedId?: string): Promise<void> {
  const cache = await caches.open(CACHE);
  await cache.put(pathOf(alert.id), Response.json(alert));
  await remove(replacedId === undefined ? [] : [replacedId]);
}

/** Changes an alert, unless it is over: its notification can arrive in the meantime. */
export async function updateAlert(alert: KeptAlert): Promise<void> {
  const cache = await caches.open(CACHE);
  if (await cache.match(pathOf(alert.id))) {
    await cache.put(pathOf(alert.id), Response.json(alert));
    tellPages();
  }
}

export async function forgetAlert(id: string): Promise<void> {
  await remove([id]);
}

export async function forgetAllAlerts(): Promise<void> {
  await remove((await readAlerts()).map(({ id }) => id));
}

async function remove(ids: string[]): Promise<void> {
  const cache = await caches.open(CACHE);
  await Promise.all(ids.map((id) => cache.delete(pathOf(id))));
  tellPages();
}

function tellPages(): void {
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
