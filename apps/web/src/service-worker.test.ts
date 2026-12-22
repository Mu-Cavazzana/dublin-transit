import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ORIGIN = 'http://localhost';
const SCRIPT = '/_next/static/chunks/app.js';
const FONT = '/_next/static/media/inter.woff2';

/** What the server has now, by path. A path that is missing answers 404. */
let server: Record<string, string>;
let online: boolean;
const requested: string[] = [];

/** What the browser keeps, by path. */
let kept: Map<string, Response>;
let handlers: Record<string, (event: unknown) => void>;

const pathOf = (request: string | { url: string }) =>
  typeof request === 'string' ? request : new URL(request.url).pathname;

const fetchStub = (request: string | { url: string }) => {
  const path = pathOf(request);
  requested.push(path);
  if (!online) return Promise.reject(new TypeError('Failed to fetch'));
  const body = server[path];
  return Promise.resolve(new Response(body ?? '', { status: body === undefined ? 404 : 200 }));
};

const cache = {
  keys: () => Promise.resolve([...kept.keys()].map((path) => ({ url: ORIGIN + path }))),
  put: (path: string, response: Response) => Promise.resolve(void kept.set(path, response)),
  delete: (path: string) => Promise.resolve(kept.delete(path)),
  addAll: async (paths: string[]) => {
    const responses = await Promise.all(paths.map(fetchStub));
    if (responses.some((response) => !response.ok)) throw new TypeError('Request failed');
    paths.forEach((path, index) => kept.set(path, responses[index]));
  },
};

/** Sends an event to the service worker and waits until it is done with it. */
async function dispatch(type: string, request?: { url: string; mode: string }) {
  const work: Promise<unknown>[] = [];
  let answer: Promise<Response> | undefined;
  handlers[type]({
    request,
    waitUntil: (promise: Promise<unknown>) => work.push(promise),
    respondWith: (promise: Promise<Response>) => (answer = promise),
  });
  return { answer, done: () => Promise.all(work) };
}

const open = (path: string) => dispatch('fetch', { url: ORIGIN + path, mode: 'navigate' });
const load = (path: string) => dispatch('fetch', { url: ORIGIN + path, mode: 'cors' });

async function install() {
  const { done } = await dispatch('install');
  await done();
  requested.length = 0;
}

describe('service worker', () => {
  beforeEach(async () => {
    online = true;
    requested.length = 0;
    kept = new Map();
    handlers = {};
    server = {
      '/': 'home',
      '/offline': `<link href="${FONT}"/><script src="${SCRIPT}"></script><script>push("[\\"${SCRIPT}\\"]")</script>`,
      [SCRIPT]: 'script',
      [FONT]: 'font',
      '/_next/static/chunks/other.js': 'other',
    };
    vi.stubGlobal('fetch', fetchStub);
    vi.stubGlobal('caches', {
      open: () => Promise.resolve(cache),
      match: (request: string | { url: string }) =>
        Promise.resolve(kept.get(pathOf(request))?.clone()),
    });
    vi.stubGlobal('self', {
      addEventListener: (type: string, handler: (event: unknown) => void) => {
        handlers[type] = handler;
      },
      location: { origin: ORIGIN },
      skipWaiting: () => Promise.resolve(),
      clients: { claim: () => Promise.resolve() },
    });
    vi.resetModules();
    await import('./service-worker');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the offline page with the files that it needs', async () => {
    await install();

    expect([...kept.keys()].sort()).toEqual([FONT, SCRIPT, '/offline'].sort());
  });

  it('does not install without all of them, so that the browser tries again', async () => {
    delete server[SCRIPT];

    await expect(install()).rejects.toThrow();
    expect(kept.has('/offline')).toBe(false);
  });

  it('opens pages from the network', async () => {
    await install();

    const { answer } = await open('/');
    expect(await (await answer!).text()).toBe('home');
  });

  it('shows the offline page when the server cannot be reached', async () => {
    await install();
    online = false;

    const { answer, done } = await open('/stops/8220DB000319');
    expect(await (await answer!).text()).toBe(server['/offline']);
    await expect(done()).resolves.toBeDefined();

    const script = await load(SCRIPT);
    expect(await (await script.answer!).text()).toBe('script');
  });

  it.each([
    [502, 'offline'],
    [500, 'error'],
    [404, 'error'],
  ])('answers %i from the server with the %s page', async (status, shown) => {
    await install();
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('error page', { status })));

    const { answer } = await open('/');
    const expected = shown === 'offline' ? server['/offline'] : 'error page';
    expect(await (await answer!).text()).toBe(expected);
  });

  it('shows it when a weak signal leaves the page waiting', async () => {
    await install();
    vi.useFakeTimers();
    vi.stubGlobal('fetch', () => new Promise(() => {}));

    const { answer } = await open('/');
    await vi.advanceTimersByTimeAsync(10_000);

    expect(await (await answer!).text()).toBe(server['/offline']);
  });

  it('fails like the browser does when it has no offline page', async () => {
    online = false;

    const { answer } = await open('/');
    await expect(answer).rejects.toThrow('Failed to fetch');
  });

  it('takes the offline page of a new version and drops the old files', async () => {
    await install();
    const newScript = '/_next/static/chunks/new.js';
    server['/offline'] = `<link href="${FONT}"/><script src="${newScript}"></script>`;
    server[newScript] = 'new script';

    const { done } = await open('/');
    await done();

    expect([...kept.keys()].sort()).toEqual([FONT, newScript, '/offline'].sort());
    // The font did not change, so it is not downloaded again.
    expect(requested).toEqual(['/', '/offline', newScript]);
  });

  it('keeps the old offline page while the new one is not complete', async () => {
    await install();
    const old = server['/offline'];
    server['/offline'] = '<script src="/_next/static/chunks/missing.js"></script>';

    const { done } = await open('/');
    await done();

    expect(await kept.get('/offline')!.clone().text()).toBe(old);
    expect(kept.has(SCRIPT)).toBe(true);
  });

  it('gets other files of the app from the network', async () => {
    await install();

    const { answer } = await load('/_next/static/chunks/other.js');
    expect(await (await answer!).text()).toBe('other');
  });

  it.each(['/api/stops/8220DB000319/arrivals', '/credits'])(
    'stays out of the way of %s, which must never be old',
    async (path) => {
      await install();

      const { answer } = await load(path);
      expect(answer).toBeUndefined();
    },
  );
});
