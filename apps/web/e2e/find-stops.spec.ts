import { BUS_STOP, expect, LUAS_STOP, test } from './fixtures';

test('finds a stop by its name and shows its next buses', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Find a stop' }).click();
  await page.getByRole('searchbox', { name: 'Search stops' }).fill('westmoreland');
  await page.getByRole('link', { name: 'Westmoreland Street Stop 319' }).click();

  await expect(page.getByRole('heading', { name: 'Westmoreland Street' })).toBeVisible();
  await expect(page).toHaveTitle('Westmoreland Street · Dublin Transit');
  const busTo = (destination: string) =>
    page.getByRole('listitem').filter({ hasText: destination }).first();
  await expect(busTo('Dun Laoghaire')).toContainText(/46A.*Live · 3 min late/);
  await expect(busTo('Ballinteer')).toContainText(/16.*Scheduled/);
  await expect(busTo('Ballywaltrim')).toContainText(/145.*Cancelled/);
});

test('shows only the buses of one line', async ({ page }) => {
  await page.goto(BUS_STOP);
  const lines = page.getByRole('group', { name: 'Show only one line' });
  await expect(lines.getByRole('button')).toHaveText(['All', '16', '46A', '145']);

  await lines.getByRole('button', { name: '16' }).click();

  await expect(page.getByRole('region', { name: 'Next: 16 to Ballinteer' })).toBeVisible();
  const rows = page.getByRole('listitem');
  await expect(rows.first()).toContainText('Ballinteer');
  await expect(rows.filter({ hasNotText: 'Ballinteer' })).toHaveCount(0);
});

test('finds a stop on the map', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Westmoreland Street' })).toBeVisible();

  // The stop is in the middle of the map, but it can take a moment until the map draws it.
  const preview = page.getByRole('heading', { name: 'Westmoreland Street' });
  await expect(async () => {
    await page.getByRole('region', { name: 'Map of stops' }).click();
    await expect(preview).toBeVisible({ timeout: 500 });
  }).toPass();
  await page.getByRole('link', { name: 'See all arrivals' }).click();

  await expect(page.getByRole('heading', { name: 'Next arrivals' })).toBeVisible();
});

test('finds the stops nearby', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 53.3274, longitude: -6.2562 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Nearby' }).click();

  await expect(page.getByRole('heading', { name: 'Near you' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Ranelagh Luas · Green line · 1 min walk' }),
  ).toBeVisible();
});

test('opens the map where it was on the last visit', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 53.3274, longitude: -6.2562 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Westmoreland Street' })).toBeVisible();
  await page.getByRole('button', { name: 'Nearby' }).click();
  await expect(page.getByRole('button', { name: 'Ranelagh Luas · Green line' })).toBeVisible();

  await page.reload();

  // The app does not ask where the user is again: it only opens the same part of the map.
  await expect(page.getByRole('heading', { name: 'Stops on the map' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ranelagh Luas · Green line' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Westmoreland Street' })).toBeHidden();
});

test('shows the trams of a Luas stop in each direction', async ({ page }) => {
  await page.goto(LUAS_STOP);

  await expect(page.getByText('Green Line services operating normally')).toBeVisible();
  const inbound = page.getByRole('region', { name: 'Inbound' });
  await expect(inbound.getByRole('region', { name: 'Next: Green to Parnell' })).toBeVisible();
  await expect(inbound.getByRole('listitem')).toHaveText(/Broombridge/);
  const outbound = page.getByRole('region', { name: 'Outbound' });
  await expect(outbound.getByRole('region', { name: 'Next: Green to Brides Glen' })).toBeVisible();
  await expect(outbound.getByRole('listitem')).toHaveText(/Sandyford/);
});
