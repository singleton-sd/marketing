import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_UMAMI_WEBSITE_ID } from '../src/lib/analytics.mjs';

const LEADS_URL =
  process.env.PUBLIC_LEADS_API_URL || 'https://api.singletonsd.com/v1/leads';
const WEBSITE_ID = process.env.PUBLIC_UMAMI_WEBSITE_ID || DEFAULT_UMAMI_WEBSITE_ID;
const CAMPAIGN =
  '/?utm_source=linkedin&utm_medium=social&utm_campaign=launch&email=ada@example.com';

type Tracked = [string, Record<string, unknown>?];

/** A fake tracker that keeps its events over page loads, and no real request. */
async function stubServices(page: Page) {
  await page.route('https://analytics.singletonsd.com/**', (route) => route.abort());
  await page.route('https://faro-collector-prod-au-southeast-1.grafana.net/**', (route) =>
    route.abort(),
  );
  await page.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: '' }),
  );
  await page.addInitScript(() => {
    const read = () => JSON.parse(sessionStorage.getItem('pw:events') ?? '[]');
    Object.assign(window, {
      umami: {
        track: (...args: unknown[]) =>
          sessionStorage.setItem('pw:events', JSON.stringify([...read(), args])),
      },
      turnstile: {
        render(_el: unknown, opts: { callback: (token: string) => void }) {
          queueMicrotask(() => opts.callback('test-turnstile-token'));
          return 'pw-widget';
        },
        reset() {},
      },
    });
  });
}

const trackedEvents = (page: Page): Promise<Tracked[]> =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('pw:events') ?? '[]'));

async function answerLeads(page: Page, status: number) {
  const bodies: Record<string, unknown>[] = [];
  await page.route(LEADS_URL, async (route) => {
    if (route.request().method() === 'POST') bodies.push(route.request().postDataJSON());
    await route.fulfill({
      status: route.request().method() === 'POST' ? status : 204,
      contentType: 'application/json',
      body: '{}',
    });
  });
  return bodies;
}

async function sendContact(page: Page) {
  await page.getByLabel('Name').fill('Ada Lovelace');
  await page.getByLabel('Email').fill('ada@example.com');
  await page.getByLabel('What are you after?').fill('Please contact me.');
  await page.getByRole('checkbox', { name: /I agree to the/ }).check();
  await page.getByRole('button', { name: 'Send message' }).click();
}

test.beforeEach(({ page }) => stubServices(page));

for (const path of ['/', '/services/', '/contact/', '/waitlist/', '/privacy/', '/changelog/']) {
  test(`${path} loads the tracker at most once, for the two production hosts`, async ({ page }) => {
    await page.goto(path);
    const tracker = page.locator('script[data-website-id]');
    await expect(tracker).toHaveCount(WEBSITE_ID && WEBSITE_ID !== 'off' ? 1 : 0);
    for (const script of await tracker.all()) {
      await expect(script).toHaveAttribute('data-website-id', WEBSITE_ID);
      await expect(script).toHaveAttribute('data-domains', 'www.singletonsd.com,singletonsd.com');
      await expect(script).toHaveAttribute('data-before-send', /.+/);
    }
  });
}

test('a contact message carries the first touch and counts once', async ({ page }) => {
  const bodies = await answerLeads(page, 202);
  await page.goto(CAMPAIGN);
  await page.goto('/contact/?utm_source=other');
  await sendContact(page);
  await expect(page.getByText(/your message was sent/)).toBeVisible();

  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toMatchObject({
    utmSource: 'linkedin',
    utmMedium: 'social',
    utmCampaign: 'launch',
    sourcePage: '/contact/',
  });
  expect(bodies[0].landingPage).toContain('utm_source=linkedin');
  expect(String(bodies[0].landingPage)).not.toContain('ada');
  expect(await trackedEvents(page)).toEqual([['contact_submitted']]);
});

test('a waitlist sign-up counts with its product and no personal details', async ({ page }) => {
  await answerLeads(page, 202);
  await page.goto('/waitlist/');
  await page.getByLabel('Name').fill('Ada Lovelace');
  await page.getByLabel('Email').fill('ada@example.com');
  await page.getByLabel('Product', { exact: true }).selectOption('inkads');
  await page.getByRole('checkbox', { name: /I agree to the/ }).check();
  await page.getByRole('button', { name: 'Join waitlist' }).click();
  await expect(page.getByText('You are on the list.')).toBeVisible();
  expect(await trackedEvents(page)).toEqual([['waitlist_signup', { product: 'inkads' }]]);
});

test('a bot that fills the hidden field does not count', async ({ page }) => {
  const bodies = await answerLeads(page, 202);
  await page.goto('/contact/');
  await page.locator('input[name="ssd_hp_trap"]').evaluate((input: HTMLInputElement) => {
    input.value = 'spam';
  });
  await sendContact(page);
  await expect(page.getByText(/your message was sent/)).toBeVisible();
  expect(bodies[0].website).toBe('spam');
  expect(await trackedEvents(page)).toEqual([]);
});

test('a refused message does not count', async ({ page }) => {
  await answerLeads(page, 500);
  await page.goto('/contact/');
  await sendContact(page);
  await expect(page.getByText(/could not send your message/)).toBeVisible();
  expect(await trackedEvents(page)).toEqual([]);
});

test('a message is still sent when the browser blocks storage', async ({ page }) => {
  const bodies = await answerLeads(page, 202);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
  });
  await page.goto('/contact/?utm_source=linkedin');
  await sendContact(page);
  await expect(page.getByText(/your message was sent/)).toBeVisible();
  expect(bodies).toHaveLength(1);
});

test('a click on a booking button counts, other links do not', async ({ page }) => {
  await page.route('https://calendar.app.google/**', (route) =>
    route.fulfill({ status: 204, body: '' }),
  );
  await page.goto('/');
  const booking = page.locator('main a[href^="https://calendar.app.google/"]').first();
  await booking.click();
  await expect.poll(() => trackedEvents(page)).toEqual([['discovery_call_clicked']]);
  await page.locator('footer a[href*="/privacy"]').first().click();
  await page.waitForURL(/\/privacy\/?$/);
  expect(await trackedEvents(page)).toEqual([['discovery_call_clicked']]);
});
