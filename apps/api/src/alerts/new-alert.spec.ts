import { createECDH, randomBytes } from 'node:crypto';
import { newAlertSchema } from './new-alert';

const browser = createECDH('prime256v1');
browser.generateKeys();

const keys = {
  p256dh: browser.getPublicKey('base64url'),
  auth: randomBytes(16).toString('base64url'),
};
const request = {
  walkMinutes: 7,
  subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc:def', keys },
};
const alert = {
  ...request,
  stopId: '8220DB000319',
  tripId: '5249_1001',
  scheduledArrival: '2026-12-17T10:05:00.000Z',
};
const tramAlert = {
  ...request,
  stopId: '8220GA00074',
  direction: 'outbound',
  headsign: 'Brides Glen',
  expectedArrival: '2026-12-17T10:05:00.000Z',
};

const problems = (body: unknown) =>
  newAlertSchema.safeParse(body).error?.issues.map(({ path }) => path.join('.')) ?? [];

describe('newAlertSchema', () => {
  it('takes what the browser has, and leaves out what the alert does not need', () => {
    const body = { ...alert, subscription: { ...alert.subscription, expirationTime: null } };

    expect(newAlertSchema.parse(body)).toEqual(alert);
  });

  it('takes a tram of a live Luas forecast, as its arrival names it', () => {
    const body = { ...tramAlert, tripId: null, scheduledArrival: null };

    expect(newAlertSchema.parse(body)).toEqual(tramAlert);
  });

  it.each([
    ['another direction', { direction: 'north' }, 'direction'],
    ['no destination', { headsign: null }, 'headsign'],
    ['no time', { expectedArrival: undefined }, 'expectedArrival'],
  ])('refuses a tram with %s', (_case, change, field) => {
    expect(problems({ ...tramAlert, ...change })).toEqual([field]);
  });

  it.each([1, 60])('takes a walk of %i minutes', (walkMinutes) => {
    expect(problems({ ...alert, walkMinutes })).toEqual([]);
  });

  it.each([0, 61, 2.5, '7'])('refuses a walk of %p minutes', (walkMinutes) => {
    expect(problems({ ...alert, walkMinutes })).toEqual(['walkMinutes']);
  });

  it.each([
    ['no trip', { tripId: null }, 'tripId'],
    ['a text that PostgreSQL cannot search for', { stopId: 'S1\0' }, 'stopId'],
    ['an endless text', { tripId: 'T'.repeat(256) }, 'tripId'],
    ['a time without its time zone', { scheduledArrival: '2026-12-17T10:05' }, 'scheduledArrival'],
  ])('refuses %s', (_case, change, field) => {
    expect(problems({ ...alert, ...change })).toEqual([field]);
  });

  it('refuses to send notifications to a server that is not of a browser', () => {
    const subscription = { endpoint: 'https://example.com/', keys };

    expect(problems({ ...alert, subscription })).toEqual(['subscription.endpoint']);
  });

  it.each([
    ['a key that is not on the curve', { p256dh: Buffer.alloc(65, 4).toString('base64url') }],
    ['a short key', { p256dh: keys.p256dh.slice(0, 40) }],
    ['a short secret', { auth: keys.auth.slice(0, 10) }],
  ])('refuses %s, which could not encrypt a notification', (_case, change) => {
    const subscription = { ...alert.subscription, keys: { ...keys, ...change } };

    expect(problems({ ...alert, subscription })).toEqual([
      `subscription.keys.${Object.keys(change)[0]}`,
    ]);
  });

  it.each([undefined, null, 'text', []])('refuses %p as a body', (body) => {
    expect(problems(body)).toEqual(['']);
  });
});
