/// <reference lib="webworker" />

/**
 * Keeps one page on the device, to show when the app opens and its server cannot be reached. Pages
 * and times always come from the network first, so nobody sees an old version of the app.
 */
const worker = self as unknown as ServiceWorkerGlobalScope;

const OFFLINE_PAGE = '/offline';
const CACHE = 'offline-page';
/** The scripts, styles and fonts of the app. Their names change when their content does. */
const FILES = '/_next/static/';
/** A weak signal can leave a page loading for minutes. After this long, show the offline page. */
const PAGE_TIMEOUT_MS = 10_000;

worker.addEventListener('install', (event) => {
  event.waitUntil(keepOfflinePage().then(() => worker.skipWaiting()));
});

worker.addEventListener('activate', (event) => {
  event.waitUntil(worker.clients.claim());
});

worker.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.mode === 'navigate') {
    const page = fetch(request);
    event.respondWith(pageOrOffline(page));
    // The app may have a new version. If this fails, the page that is already here stays.
    event.waitUntil(page.then(keepOfflinePage).catch(() => undefined));
  } else if (origin === worker.location.origin && pathname.startsWith(FILES)) {
    event.respondWith(keptOrNetwork(request));
  }
});

async function pageOrOffline(page: Promise<Response>): Promise<Response> {
  const timeout = new Promise<never>((_resolve, reject) => {
    setTimeout(() => reject(new Error('The page takes too long')), PAGE_TIMEOUT_MS);
  });
  try {
    const response = await Promise.race([page, timeout]);
    // Caddy answers 502 while the web app behind it starts or is down.
    if (response.status > 500) {
      throw new Error(`The server answered ${response.status}`);
    }
    return response;
  } catch {
    return (await caches.match(OFFLINE_PAGE)) ?? page;
  }
}

async function keptOrNetwork(request: Request): Promise<Response> {
  return (await caches.match(request)) ?? fetch(request);
}

/** Gets the offline page of the current version, with the files that it needs. */
async function keepOfflinePage(): Promise<void> {
  const page = await fetch(OFFLINE_PAGE, { cache: 'no-cache' });
  if (!page.ok) {
    throw new Error(`The offline page answered ${page.status}`);
  }
  const files = new Set((await page.clone().text()).match(/\/_next\/static\/[^"\\]+/g));

  const cache = await caches.open(CACHE);
  const kept = (await cache.keys()).map(({ url }) => new URL(url).pathname);
  await cache.addAll([...files].filter((file) => !kept.includes(file)));
  await cache.put(OFFLINE_PAGE, page);
  await Promise.all(
    kept
      .filter((path) => path !== OFFLINE_PAGE && !files.has(path))
      .map((path) => cache.delete(path)),
  );
}

// TypeScript needs this to treat the file as a module, with names of its own.
export {};
