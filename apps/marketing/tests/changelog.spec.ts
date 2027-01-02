import { expect, test } from '@playwright/test';

// Astro's `compressHTML: 'jsx'` default joins the label and the summary
// ("FixedStop losing…"); astro.config.mjs turns it off.
test('changelog keeps a space between the change label and its summary', async ({ page }) => {
  await page.goto('/changelog/');
  const changes = page.locator('article li p:first-child');
  expect(await changes.count()).toBeGreaterThan(0);
  for (const text of await changes.allTextContents()) {
    expect(text.trim()).toMatch(/^(Breaking|New|Fixed|Improved)\s+\S/);
  }
});
