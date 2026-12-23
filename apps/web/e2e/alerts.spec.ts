import type { Alert, AlertMessage } from '@dublin-transit/contract';
import type { Page } from '@playwright/test';
import { createECDH, randomBytes } from 'node:crypto';
import { BUS_STOP, expect, LUAS_STOP, test } from './fixtures';

/**
 * The server of the browser's maker gives each browser its address for notifications, and delivers
 * them. These tests do its part, so they need no internet connection.
 */

test.beforeEach(async ({ page, context }) => {
  await context.grantPermissions(['notifications']);
  const subscription = {
    // Another one for each test: the server allows 5 alerts per device.
    endpoint: `https://fcm.googleapis.com/fcm/send/${randomBytes(8).toString('hex')}`,
    keys: {
      p256dh: createECDH('prime256v1').generateKeys('base64url'),
      auth: randomBytes(16).toString('base64url'),
    },
  };
  await page.addInitScript((given) => {
    PushManager.prototype.subscribe = () =>
      Promise.resolve({ toJSON: () => given } as unknown as PushSubscription);
  }, subscription);
});

/** Delivers a message to the service worker, as the browser does. */
async function deliver(page: Page, message: AlertMessage): Promise<void> {
  const browser = await page.context().newCDPSession(page);
  const registrationId = new Promise<string>((resolve) => {
    browser.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      if (registrations.length > 0) resolve(registrations[0].registrationId);
    });
  });
  await browser.send('ServiceWorker.enable');
  await browser.send('ServiceWorker.deliverPushMessage', {
    origin: new URL(page.url()).origin,
    registrationId: await registrationId,
    data: JSON.stringify(message),
  });
}

/** The time some minutes before another, both like "18:53". */
function before(clock: string, minutes: number): string {
  const [hour, minute] = clock.split(':').map(Number);
  const total = (hour * 60 + minute - minutes + 24 * 60) % (24 * 60);
  return [Math.floor(total / 60), total % 60]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
}

/** When the third 46A that can have an alert arrives: 22 to 32 minutes from now. */
async function timeOfBus(page: Page): Promise<string> {
  const bell = page.getByRole('button', { name: /^Remind me .* 46A to Dun Laoghaire/ }).nth(2);
  return (await bell.getAttribute('aria-label'))!.slice(-'00:00'.length);
}

test('sets, changes and cancels the alert of a bus', async ({ page }) => {
  await page.goto(BUS_STOP);
  const time = await timeOfBus(page);
  const bell = (label: string) =>
    page.getByRole('button', { name: `${label} for the 46A to Dun Laoghaire at ${time}` });
  const sheet = page.getByRole('dialog', { name: '46A Dun Laoghaire' });

  await bell('Remind me when to leave').click();
  await expect(sheet.getByText(`Arrives at ${time} · Live · 3 min late`)).toBeVisible();
  await sheet.getByLabel('Walk to the stop').selectOption('10 min');
  await sheet.getByRole('button', { name: 'Remind me' }).click();
  await expect(sheet).toBeHidden();
  await expect(bell(`Leave at ${before(time, 10)}`)).toBeVisible();

  await page.reload();
  await bell(`Leave at ${before(time, 10)}`).click();
  await sheet.getByLabel('Walk to the stop').selectOption('12 min');
  await sheet.getByRole('button', { name: 'Update alert' }).click();
  await bell(`Leave at ${before(time, 12)}`).click();
  await sheet.getByRole('button', { name: 'Cancel alert' }).click();

  await expect(bell('Remind me when to leave')).toBeVisible();
});

test('shows the notification of a bus, which ends its alert', async ({ page, request }) => {
  await page.goto(BUS_STOP);
  const time = await timeOfBus(page);
  await page.getByRole('button', { name: `46A to Dun Laoghaire at ${time}` }).click();
  const answer = page.waitForResponse((response) => response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Remind me', exact: true }).click();
  const { id, expectedArrival } = (await (await answer).json()) as Alert;
  const bell = page.getByRole('button', { name: /^Leave at/ });
  await expect(bell).toBeVisible();

  // What the server does when it is time to leave.
  await request.delete(`http://localhost:3000/alerts/${id}`);
  await deliver(page, {
    type: 'leave',
    alertId: id,
    stop: { id: '8220DB000319', name: 'Westmoreland Street' },
    route: '46A',
    headsign: 'Dun Laoghaire',
    expectedArrival,
  });

  await expect(bell).toBeHidden();
  const notifications = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return (await registration.getNotifications()).map(({ title, body }) => ({ title, body }));
  });
  expect(notifications).toEqual([
    {
      title: expect.stringMatching(/^Time to leave: 46A in \d+ min$/),
      body: `${time} at Westmoreland Street, to Dun Laoghaire`,
    },
  ]);
});

test('sets and cancels the alert of a tram', async ({ page }) => {
  await page.goto(LUAS_STOP);
  const bell = (label: string) =>
    page.getByRole('button', { name: new RegExp(`^${label} .* Green tram to Sandyford`) });

  await bell('Remind me').click();
  await page.getByRole('button', { name: 'Remind me', exact: true }).click();
  await bell('Leave at').click();
  await page.getByRole('button', { name: 'Cancel alert' }).click();

  await expect(bell('Remind me')).toBeVisible();
});
