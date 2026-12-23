import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakePush, removeFakePush } from '@/testing/fake-push';
import {
  alertSupport,
  followTrams,
  keepWalkMinutes,
  readWalkMinutes,
  setAlert,
  SUBSCRIBE_TIMEOUT_MS,
  unsetAlert,
} from './alerts';
import { keepAlert, readAlerts } from './kept-alerts';

const KEY =
  'BAePo8Ge_Jkg4MB1Te6qoMUD7qCa5nk_5hEcUZcVbAkY-7kxtTAApKevoAGJcELKeHjMXqADYZvXnyuHISFIkBE';
const OTHER_KEY =
  'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM';

const bus = {
  stopId: '8220DB000319',
  tripId: 'T1',
  scheduledArrival: '2026-12-21T22:55:00.000Z',
  walkMinutes: 5,
};

describe('alertSupport', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    removeFakePush();
    Reflect.deleteProperty(navigator, 'standalone');
  });

  const onIphone = (standalone: boolean) =>
    Object.defineProperty(navigator, 'standalone', { configurable: true, value: standalone });

  it('is ready before and after the user allows notifications', () => {
    const { notification } = fakePush();
    expect(alertSupport()).toBe('ready');
    notification.permission = 'granted';
    expect(alertSupport()).toBe('ready');
  });

  it('is blocked once the user refuses them', () => {
    fakePush().notification.permission = 'denied';
    expect(alertSupport()).toBe('blocked');
  });

  it('needs HTTPS', () => {
    vi.stubGlobal('isSecureContext', false);
    onIphone(false);
    expect(alertSupport()).toBe('insecure');
  });

  it('needs the app on the Home Screen of an iPhone', () => {
    vi.stubGlobal('isSecureContext', true);
    onIphone(false);
    expect(alertSupport()).toBe('not-installed');
  });

  it('needs an iPhone that is up to date', () => {
    vi.stubGlobal('isSecureContext', true);
    onIphone(true);
    expect(alertSupport()).toBe('outdated');
  });

  it('does not work in other browsers without notifications', () => {
    vi.stubGlobal('isSecureContext', true);
    expect(alertSupport()).toBe('unsupported');
  });
});

describe('setAlert', () => {
  let push: ReturnType<typeof fakePush>;
  let serverKey: string;
  let requests: { method: string; path: string; body?: unknown }[];
  let refusal: Response | null;

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout'],
      now: new Date('2026-12-21T22:40:00Z'),
    });
    push = fakePush();
    serverKey = KEY;
    requests = [];
    refusal = null;
    vi.stubGlobal('fetch', (url: string, { method, body }: RequestInit) => {
      const path = new URL(url).pathname;
      requests.push({ method: method!, path, ...(body && { body: JSON.parse(body as string) }) });
      if (path === '/alerts/key') return Promise.resolve(Response.json({ publicKey: serverKey }));
      if (refusal) return Promise.resolve(refusal);
      if (method === 'DELETE') return Promise.resolve(new Response(null, { status: 204 }));
      return Promise.resolve(Response.json({ id: `alert-${requests.length}` }, { status: 201 }));
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    removeFakePush();
  });

  it('subscribes this browser and keeps the alert', async () => {
    await setAlert(bus);

    expect(push.subscribed).toEqual([KEY]);
    expect(push.pushManager.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ userVisibleOnly: true }),
    );
    expect(requests[1]).toEqual({
      method: 'POST',
      path: '/alerts',
      body: {
        ...bus,
        subscription: {
          endpoint: 'https://fcm.googleapis.com/fcm/send/1',
          keys: { p256dh: 'key', auth: 'secret' },
        },
      },
    });
    expect(await readAlerts()).toEqual([{ ...bus, id: 'alert-2' }]);
  });

  it('subscribes only once', async () => {
    await setAlert(bus);
    await setAlert({ ...bus, tripId: 'T2' });

    expect(push.subscribed).toEqual([KEY]);
    expect(await readAlerts()).toHaveLength(2);
  });

  it('subscribes again when the server has a new key, and forgets what the old one knew', async () => {
    await setAlert(bus);
    serverKey = OTHER_KEY;
    await setAlert({ ...bus, tripId: 'T2' });

    expect(push.subscribed).toEqual([KEY, OTHER_KEY]);
    expect(await readAlerts()).toEqual([expect.objectContaining({ tripId: 'T2' })]);
  });

  it('puts it in the place of the one that this device had', async () => {
    await setAlert(bus);
    const [{ id }] = await readAlerts();
    await setAlert({ ...bus, walkMinutes: 8 }, id);

    expect(await readAlerts()).toEqual([expect.objectContaining({ walkMinutes: 8 })]);
  });

  it.each([
    ['default', 'Allow notifications to get the alert.'],
    ['denied', 'Allow notifications to get the alert.'],
  ] as const)('asks nothing of the server without permission (%s)', async (answer, message) => {
    push = fakePush({ answer });

    await expect(setAlert(bus)).rejects.toThrow(message);
    expect(requests).toEqual([]);
  });

  it('says when the browser cannot subscribe', async () => {
    push.pushManager.subscribe.mockRejectedValue(new DOMException('push service error'));

    await expect(setAlert(bus)).rejects.toThrow('Your browser could not turn on notifications.');
    expect(await readAlerts()).toEqual([]);
  });

  // The service worker may fail to install, and `ready` then never ends.
  it('does not wait forever for the service worker', async () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: new Promise(() => {}) },
    });
    const failure = expect(setAlert(bus)).rejects.toThrow(
      'Your browser could not turn on notifications.',
    );
    await vi.advanceTimersByTimeAsync(SUBSCRIBE_TIMEOUT_MS);
    await failure;
  });

  it.each([404, 409])('passes on why the server refuses the alert (%i)', async (status) => {
    refusal = Response.json({ message: 'This device already has 5 alerts' }, { status });

    await expect(setAlert(bus)).rejects.toThrow('This device already has 5 alerts.');
    expect(await readAlerts()).toEqual([]);
  });

  it('does not show the errors that say nothing to the user', async () => {
    refusal = Response.json({ message: 'Internal server error' }, { status: 500 });

    await expect(setAlert(bus)).rejects.toThrow('Could not set the alert. Try again.');
  });

  describe('unsetAlert', () => {
    it('cancels the alert on the server and forgets it', async () => {
      await setAlert(bus);
      const [alert] = await readAlerts();
      await unsetAlert(alert.id);

      expect(requests.at(-1)).toEqual({ method: 'DELETE', path: `/alerts/${alert.id}` });
      expect(await readAlerts()).toEqual([]);
    });

    it('keeps it while the server does not know: its notification will still come', async () => {
      await keepAlert({ ...bus, id: 'a' });
      refusal = new Response(null, { status: 502 });

      await expect(unsetAlert('a')).rejects.toThrow('Could not cancel the alert. Try again.');
      expect(await readAlerts()).toHaveLength(1);
    });
  });
});

describe('followTrams', () => {
  const tram = (id: string, stopId = 'RANELAGH') => ({
    id,
    stopId,
    direction: 'outbound' as const,
    headsign: 'Brides Glen',
    expectedArrival: '2026-12-21T22:55:00.000Z',
    walkMinutes: 5,
  });
  let answers: Record<string, () => Response>;
  let asked: string[];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-21T22:40:00Z') });
    fakePush();
    answers = {};
    asked = [];
    vi.stubGlobal('fetch', (url: string) => {
      const id = new URL(url).pathname.replace('/alerts/', '');
      asked.push(id);
      return answers[id]
        ? Promise.resolve(answers[id]())
        : Promise.reject(new TypeError('Failed to fetch'));
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    removeFakePush();
  });

  it('learns from the server when the trams at a stop arrive now', async () => {
    const expectedArrival = '2026-12-21T23:02:00.000Z';
    answers.a = () => Response.json({ id: 'a', expectedArrival, leaveAt: expectedArrival });
    await keepAlert(tram('a'));
    await keepAlert(tram('elsewhere', 'SANDYFORD'));
    await keepAlert({ ...bus, id: 'bus', stopId: 'RANELAGH' });

    await followTrams('RANELAGH');

    expect(asked).toEqual(['a']);
    expect((await readAlerts()).find(({ id }) => id === 'a')).toEqual({
      ...tram('a'),
      expectedArrival,
    });
  });

  it('forgets an alert that is over', async () => {
    answers.a = () => Response.json({ message: 'This alert is over' }, { status: 404 });
    await keepAlert(tram('a'));

    await followTrams('RANELAGH');

    expect(await readAlerts()).toEqual([]);
  });

  it('keeps the last time that is known without an answer', async () => {
    answers.b = () => new Response(null, { status: 502 });
    await keepAlert(tram('a'));
    await keepAlert(tram('b'));

    await followTrams('RANELAGH');

    expect(await readAlerts()).toEqual([tram('a'), tram('b')]);
  });
});

describe('the walk to the stop', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('is the last answer of the user, or five minutes', () => {
    expect(readWalkMinutes()).toBe(5);
    keepWalkMinutes(12);
    expect(readWalkMinutes()).toBe(12);
  });

  it.each(['', 'soon', '0', '61', '2.5'])('ignores damaged data: "%s"', (raw) => {
    keepWalkMinutes(12);
    localStorage.setItem(localStorage.key(0)!, raw);
    expect(readWalkMinutes()).toBe(5);
  });

  it('does without it when the browser blocks its storage', () => {
    const blocked = () => {
      throw new DOMException('Blocked', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);

    expect(() => keepWalkMinutes(12)).not.toThrow();
    expect(readWalkMinutes()).toBe(5);
  });
});
