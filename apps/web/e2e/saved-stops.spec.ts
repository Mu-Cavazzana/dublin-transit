import type { Page } from '@playwright/test';
import { BUS_STOP, expect, test } from './fixtures';

/** The stop in the list of saved stops, with its next bus. */
const savedStop = (page: Page) => page.getByRole('link', { name: 'Westmoreland Street Stop 319' });

test('keeps a stop on the home page until it is removed', async ({ page }) => {
  await page.goto(BUS_STOP);
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('link', { name: 'Back to the map' }).click();
  await expect(savedStop(page)).toContainText(/Stop 319 · (46A Dun Laoghaire|16 Ballinteer)/);

  await page.reload();
  await savedStop(page).click();
  await page.getByRole('button', { name: 'Saved' }).click();
  await page.getByRole('link', { name: 'Back to the map' }).click();

  await expect(page.getByText('Tap Save on a stop')).toBeVisible();
  await expect(savedStop(page)).toBeHidden();
});

test('shows the last times of a saved stop without a connection', async ({ page, context }) => {
  await page.goto(BUS_STOP);
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('link', { name: 'Back to the map' }).click();
  await expect(savedStop(page)).toContainText(/Live|Scheduled/);
  // From here on, the app can open by itself.
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No connection' })).toBeVisible();
  await savedStop(page).click();
  await expect(page.getByText('Offline · updated')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Dun Laoghaire' })).not.toHaveCount(0);

  await context.setOffline(false);
  await expect(page.getByText(/^Updated/)).toBeVisible();
});
