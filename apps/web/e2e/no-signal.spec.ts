import { BUS_STOP, expect, test } from './fixtures';

test('warns about a bus without a live signal, above the next one', async ({ page }) => {
  await page.goto(BUS_STOP);

  // The 16 never has live times, and one of them was due in the last ten minutes.
  const warning = page.getByRole('region', { name: 'No live signal' });
  await expect(warning.getByRole('listitem').first()).toContainText(
    /16\s*Ballinteer.*It should be on its way, but it is sending no signal\. It may not come\./,
  );
  const next = page.getByRole('region', { name: /^Next: / });
  expect((await warning.boundingBox())!.y).toBeLessThan((await next.boundingBox())!.y);

  // The ones that have not left yet are only in the timetable.
  const waiting = page.getByRole('listitem').filter({ hasText: /Ballinteer.*Scheduled/ });
  await expect(waiting).not.toHaveCount(0);
});
