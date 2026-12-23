import { test as base } from '@playwright/test';
import { MAP_STYLE_URL } from '../src/lib/geo';

export { expect } from '@playwright/test';

/** What the stand-ins have: see stand-ins.mts. */
export const BUS_STOP = '/stops/8220DB000319';
export const LUAS_STOP = '/stops/8220GA00074';

/** Every test has a blank map under its stops, so it needs no other server. */
export const test = base.extend({
  page: async ({ page }, provide) => {
    await page.route(MAP_STYLE_URL, (route) =>
      route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
    );
    await provide(page);
  },
});
