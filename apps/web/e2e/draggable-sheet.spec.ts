import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

test.use({ hasTouch: true });

const SCREEN = { width: 390, height: 844 };

/** Drags a finger up or down, in steps, from a point of the page. */
async function drag(page: Page, from: { x: number; y: number }, distance: number) {
  const session = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: y === undefined ? [] : [{ x: from.x, y }],
    });
  await touch('touchStart', from.y);
  for (let step = 1; step <= 10; step++) {
    await touch('touchMove', from.y + (distance * step) / 10);
  }
  await touch('touchEnd');
  await session.detach();
}

const searchField = (page: Page) => page.getByRole('link', { name: 'Find a stop' });
const title = (page: Page) => page.getByRole('heading', { name: 'Catch your bus' });

/** The point in the middle of something on the page. */
async function middleOf(locator: ReturnType<Page['locator']>) {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Waits until the sheet stops moving, and returns where the search field is. */
async function restingPlace(page: Page) {
  let place = await middleOf(searchField(page));
  for (;;) {
    await page.waitForTimeout(100);
    const now = await middleOf(searchField(page));
    if (now.y === place.y) return now;
    place = now;
  }
}

async function openHome(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Westmoreland Street' })).toBeVisible();
  return restingPlace(page);
}

test('drags the sheet down to see more of the map, and back up', async ({ page }) => {
  const open = await openHome(page);

  await drag(page, await middleOf(title(page)), 300);

  await expect(title(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Westmoreland Street' })).toBeHidden();
  const down = await restingPlace(page);
  expect(down.y).toBeGreaterThan(SCREEN.height - 80);
  const map = (await page.getByRole('region', { name: 'Map of stops' }).boundingBox())!;
  expect(map.height).toBeGreaterThan(SCREEN.height * 0.85);

  await drag(page, down, -300);

  await expect(title(page)).toBeVisible();
  expect((await restingPlace(page)).y).toBeCloseTo(open.y, 0);
});

test('puts the sheet back in its place when the drag is short', async ({ page }) => {
  const open = await openHome(page);
  const session = await page.context().newCDPSession(page);
  const { x, y } = await middleOf(title(page));

  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (const moved of [20, 40, 60]) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y: y + moved }],
    });
  }
  expect((await middleOf(title(page))).y).toBeGreaterThan(y + 20);
  // The finger rests before it leaves, so this is not a flick.
  await page.waitForTimeout(150);
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  await expect(title(page)).toBeVisible();
  expect((await restingPlace(page)).y).toBeCloseTo(open.y, 0);
});

test('opens the search with the keyboard from the bottom of the screen', async ({ page }) => {
  const open = await openHome(page);
  await page.getByRole('button', { name: 'Show more of the map' }).click();
  await expect(title(page)).toBeHidden();

  // Twice: the browser keeps the search page after the first visit.
  for (let visit = 1; visit <= 2; visit++) {
    await searchField(page).tap();
    await expect(page).toHaveURL('/search');
    await expect(page.getByRole('searchbox', { name: 'Search stops' })).toBeFocused();

    await page.getByRole('link', { name: 'Back to the map' }).tap();
    await expect(title(page)).toBeVisible();
    expect((await restingPlace(page)).y).toBeCloseTo(open.y, 0);
  }
});

test('shows a stop picked on the bigger map', async ({ page }) => {
  await openHome(page);
  // The stop is in the middle of the map. It stays there on the screen when the map grows.
  const stop = await middleOf(page.getByRole('region', { name: 'Map of stops' }));
  await page.getByRole('button', { name: 'Show more of the map' }).click();
  await expect(title(page)).toBeHidden();

  const preview = page.getByRole('heading', { name: 'Westmoreland Street' });
  await expect(async () => {
    await page.touchscreen.tap(stop.x, stop.y);
    await expect(preview).toBeVisible({ timeout: 500 });
  }).toPass();

  await page.getByRole('button', { name: 'Close stop' }).tap();
  await expect(searchField(page)).toBeFocused();
  expect((await restingPlace(page)).y).toBeGreaterThan(SCREEN.height - 80);
});
