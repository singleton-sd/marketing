import { expect, test, type Page, type Route } from '@playwright/test';

// The URL baked into the build under test (ci.yml builds with one that does not exist).
const LEADS_URL =
  process.env.PUBLIC_LEADS_API_URL || 'https://api.singletonsd.com/v1/leads';
const TURNSTILE_HOST = 'https://challenges.cloudflare.com/**';
const FARO_COLLECTOR = 'https://faro-collector-prod-au-southeast-1.grafana.net/**';

type LeadHandler = (route: Route) => Promise<void>;

async function stubTurnstile(page: Page) {
  await page.route(TURNSTILE_HOST, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `
        window.turnstile = {
          render: function (_el, opts) {
            window.__pwTurnstileCb = opts && opts.callback;
            window.__pwTurnstileError = opts && opts['error-callback'];
            window.__pwTurnstileExpired = opts && opts['expired-callback'];
            queueMicrotask(function () {
              if (opts && opts.callback) opts.callback('test-turnstile-token');
            });
            return 'pw-widget';
          },
          reset: function () {
            window.__pwTurnstileResets = (window.__pwTurnstileResets || 0) + 1;
            var token = 'test-turnstile-token-' + window.__pwTurnstileResets;
            queueMicrotask(function () {
              if (window.__pwTurnstileCb) window.__pwTurnstileCb(token);
            });
          },
        };
      `,
    });
  });
}

async function mockLeads(page: Page, handler: LeadHandler) {
  await page.route(LEADS_URL, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204 });
      return;
    }
    await handler(route);
  });
}

const SUBMIT_FAILED_EVENTS = ['waitlist_submit_failed', 'contact_submit_failed'] as const;

function submitFailedFromCollectorBody(postData: string | null): string[] {
  if (!postData) return [];
  try {
    const body = JSON.parse(postData) as { events?: Array<{ name?: string; attributes?: unknown }> };
    return (body.events ?? [])
      .filter((event) =>
        SUBMIT_FAILED_EVENTS.includes(event?.name as (typeof SUBMIT_FAILED_EVENTS)[number]),
      )
      .map((event) => `${event.name}:${JSON.stringify(event.attributes ?? {})}`);
  } catch {
    const hits: string[] = [];
    for (const name of SUBMIT_FAILED_EVENTS) {
      if (postData.includes(name)) hits.push(name);
    }
    return hits;
  }
}

async function stubFaroCollector(page: Page): Promise<{ events: string[]; posts: string[] }> {
  const events: string[] = [];
  const posts: string[] = [];
  await page.route(FARO_COLLECTOR, async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'POST, OPTIONS',
          'access-control-allow-headers': '*',
        },
      });
      return;
    }
    const postData = route.request().postData();
    if (postData) posts.push(postData);
    events.push(...submitFailedFromCollectorBody(postData));
    await route.fulfill({
      status: 202,
      headers: { 'access-control-allow-origin': '*' },
      body: '',
    });
  });
  return { events, posts };
}

async function fillContact(page: Page) {
  await page.getByLabel('Name').fill('Ada Lovelace');
  await page.getByLabel('Email').fill('ada@example.com');
  await page.getByLabel('Company').fill('Analytical Engines');
  await page.getByLabel('Phone').fill('+61 400 000 000');
  await page.getByLabel('What are you after?').fill('Hello,\nPlease contact me.');
  await page.getByRole('checkbox', { name: /I agree to the/ }).check();
}

async function fillWaitlist(page: Page) {
  await page.getByLabel('Name').fill('Ada Lovelace');
  await page.getByLabel('Email').fill('ada@example.com');
  await page.getByLabel('Product', { exact: true }).selectOption('inkads');
  await page.getByLabel('Feature').fill('venues waitlist');
  await page.getByLabel('Anything else?').fill('Hello,\nPlease contact me.');
  await page.getByRole('checkbox', { name: /I agree to the/ }).check();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.turnstile = {
      render(_el, opts) {
        window.__pwTurnstileCb = opts && opts.callback;
        window.__pwTurnstileError = opts && opts['error-callback'];
        window.__pwTurnstileExpired = opts && opts['expired-callback'];
        queueMicrotask(function () {
          if (opts && opts.callback) opts.callback('test-turnstile-token');
        });
        return 'pw-widget';
      },
      reset() {
        window.__pwTurnstileResets = (window.__pwTurnstileResets || 0) + 1;
        const token = `test-turnstile-token-${window.__pwTurnstileResets}`;
        queueMicrotask(function () {
          if (window.__pwTurnstileCb) window.__pwTurnstileCb(token);
        });
      },
    };
  });
  await stubTurnstile(page);
  // Always stub the collector so no e2e request leaves the box.
  await stubFaroCollector(page);
  await page.route('https://analytics.singletonsd.com/**', (route) => route.abort());
});

test('contact form posts a job-kit contact payload and shows success', async ({ page }) => {
  const bodies: unknown[] = [];
  await mockLeads(page, async (route) => {
    bodies.push(route.request().postDataJSON());
    await route.fulfill({
      status: 202,
      contentType: 'application/json',
      body: JSON.stringify({ id: '550e8400-e29b-41d4-a716-446655440000' }),
    });
  });

  await page.goto('/contact/');
  await expect(page.getByRole('button', { name: 'Send message' })).toBeEnabled();
  await fillContact(page);
  await page.getByRole('button', { name: 'Send message' }).click();

  await expect(
    page.getByText('Thanks — your message was sent. We typically respond within 24 hours.'),
  ).toBeVisible();
  expect(bodies).toHaveLength(1);
  const payload = bodies[0] as Record<string, unknown>;
  expect(payload.formType).toBe('contact');
  expect(payload.sourceSite).toBe('https://www.singletonsd.com');
  expect(payload.name).toBe('Ada Lovelace');
  expect(payload.email).toBe('ada@example.com');
  expect(payload.message).toBe('Hello,\nPlease contact me.');
  expect(payload.consent).toBe(true);
  expect(payload.consentTextVersion).toBe('ssd-privacy-v1');
  expect(payload.marketingOptIn).toBe(false);
  expect(payload.turnstileToken).toBe('test-turnstile-token');
  expect(payload.website).toBe('');
  expect(typeof payload.submissionId).toBe('string');
  expect(payload).not.toHaveProperty('subject');
});

test('contact form shows API field errors and a generic retry on 5xx', async ({ page }) => {
  let calls = 0;
  await mockLeads(page, async (route) => {
    calls += 1;
    if (calls === 1) {
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'payload_invalid', details: ['email'] }),
      });
      return;
    }
    await route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'upstream_failed' }),
    });
  });

  await page.goto('/contact/');
  await expect(page.getByRole('button', { name: 'Send message' })).toBeEnabled();
  await fillContact(page);
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('Please fix the highlighted fields and try again.')).toBeVisible();
  await expect(page.getByText('Enter a valid email address.')).toBeVisible();

  await page.getByLabel('Email').fill('ada@example.com');
  await expect(page.getByRole('button', { name: 'Send message' })).toBeEnabled();
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('We could not send your message. Please try again shortly.')).toBeVisible();
});

test('contact form stops a company name job-kit would reject', async ({ page }) => {
  let posts = 0;
  await mockLeads(page, async (route) => {
    posts += 1;
    await route.fulfill({ status: 202, contentType: 'application/json', body: '{}' });
  });

  await page.goto('/contact/');
  await expect(page.getByRole('button', { name: 'Send message' })).toBeEnabled();
  await fillContact(page);
  await page.getByLabel('Company').fill('Ada "Engines" Ltd');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByLabel('Company')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByText(/without double quotes/)).toBeVisible();
  expect(posts).toBe(0);
});

test('contact submit is disabled in the initial HTML without JavaScript', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  const response = await page.goto('/contact/');
  const raw = (await response?.text()) ?? '';
  expect(raw).toMatch(/method="post"/);
  expect(raw).toMatch(/action="#"/);
  expect(raw).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
  expect(raw).toContain('<noscript>');
  expect(raw).toContain('This form needs JavaScript');
  expect(raw).toContain('mailto:support@singletonsd.com');
  await expect(page.getByRole('button', { name: 'Send message' })).toBeDisabled();
  await context.close();
});

test('contact form maps turnstile_failed and Retry-After', async ({ page }) => {
  let calls = 0;
  await mockLeads(page, async (route) => {
    calls += 1;
    if (calls === 1) {
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'turnstile_failed' }),
      });
      return;
    }
    await route.fulfill({
      status: 429,
      headers: {
        'Content-Type': 'application/json',
        'Retry-After': '30',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Retry-After',
      },
      body: JSON.stringify({ error: 'rate_limited' }),
    });
  });

  await page.goto('/contact/');
  await expect(page.getByRole('button', { name: 'Send message' })).toBeEnabled();
  await fillContact(page);
  await page.evaluate(() => {
    window.__pwTurnstileError?.();
  });
  await expect(page.getByText('Bot check failed. Please try again.')).toBeVisible();
  await page.evaluate(() => {
    window.__pwTurnstileCb?.('test-turnstile-token');
  });
  await expect(page.getByRole('button', { name: 'Send message' })).toBeEnabled();
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('Verification failed. Please try again.')).toBeVisible();
  await expect(page.getByText('Bot check failed. Please try again.')).toHaveCount(0);
  await expect(page.getByText('Bot check expired. Please try again.')).toHaveCount(0);

  await expect(page.getByRole('button', { name: 'Send message' })).toBeEnabled();
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('Too many requests. Please try again in 30 seconds.')).toBeVisible();
});

test('waitlist form posts product payload and treats function_disabled as unavailable', async ({
  page,
}) => {
  const bodies: unknown[] = [];
  let calls = 0;
  await mockLeads(page, async (route) => {
    calls += 1;
    bodies.push(route.request().postDataJSON());
    if (calls === 1) {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'function_disabled' }),
      });
      return;
    }
    await route.fulfill({
      status: 202,
      contentType: 'application/json',
      body: JSON.stringify({ id: '550e8400-e29b-41d4-a716-446655440000' }),
    });
  });

  await page.goto('/waitlist/');
  await expect(page.getByRole('button', { name: 'Join waitlist' })).toBeEnabled();
  await fillWaitlist(page);
  await page.getByRole('button', { name: 'Join waitlist' }).click();
  await expect(
    page.getByText('This form is temporarily unavailable. Please try again later.'),
  ).toBeVisible();

  const first = bodies[0] as Record<string, unknown>;
  expect(first.formType).toBe('waitlist');
  expect(first.product).toBe('inkads');
  expect(first.feature).toBe('venues waitlist');
  expect(first.message).toBe('Hello,\nPlease contact me.');
  expect(first.sourceSite).toBe('https://www.singletonsd.com');
  expect(typeof first.submissionId).toBe('string');

  await expect(page.getByRole('button', { name: 'Join waitlist' })).toBeEnabled();
  await page.getByRole('button', { name: 'Join waitlist' }).click();
  await expect(page.getByText('You are on the list.')).toBeVisible();
  const second = bodies[1] as Record<string, unknown>;
  expect(second.submissionId).toBe(first.submissionId);
});

const FORM_SPECS = [
  {
    form: 'waitlist',
    path: '/waitlist/',
    button: 'Join waitlist',
    fill: fillWaitlist,
    event: 'waitlist_submit_failed',
    page: 'company-waitlist',
    otherEvent: 'contact_submit_failed',
  },
  {
    form: 'contact',
    path: '/contact/',
    button: 'Send message',
    fill: fillContact,
    event: 'contact_submit_failed',
    page: 'company-contact',
    otherEvent: 'waitlist_submit_failed',
  },
] as const;

function parseFailedEvent(raw: string): { name: string; attrs: Record<string, string> } {
  const sep = raw.indexOf(':');
  return {
    name: raw.slice(0, sep),
    attrs: JSON.parse(raw.slice(sep + 1)) as Record<string, string>,
  };
}

async function fulfillLeadStatus(
  page: Page,
  status: number,
  body: Record<string, unknown> = {},
) {
  await mockLeads(page, async (route) => {
    await route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });
}

async function expectOneSubmitFailed(
  faroEvents: string[],
  spec: (typeof FORM_SPECS)[number],
  kind: string,
  status: string,
) {
  await expect
    .poll(() => faroEvents.filter((event) => event.startsWith(spec.event)).length, {
      timeout: 5_000,
    })
    .toBe(1);
  const failed = faroEvents.filter((event) => event.startsWith(spec.event)).map(parseFailedEvent);
  expect(failed).toHaveLength(1);
  expect(Object.keys(failed[0].attrs).sort()).toEqual(['kind', 'page', 'status']);
  expect(failed[0].attrs).toEqual({ kind, page: spec.page, status });
  expect(typeof failed[0].attrs.status).toBe('string');
  expect(faroEvents.filter((event) => event.startsWith(spec.otherEvent))).toEqual([]);
}

for (const spec of FORM_SPECS) {
  test(`${spec.form} honeypot survives browser autofill and still catches bots`, async ({
    page,
  }) => {
    const websites: unknown[] = [];
    await mockLeads(page, async (route) => {
      websites.push((route.request().postDataJSON() as Record<string, unknown>).website);
      await route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
    });

    await page.goto(spec.path);
    const button = page.getByRole('button', { name: spec.button });
    await expect(button).toBeEnabled();
    await spec.fill(page);
    // Autofill matches on name, id, and label text, and ignores autocomplete="off".
    await page.evaluate(() => {
      for (const input of document.querySelectorAll<HTMLInputElement>('[data-lead-form] input')) {
        const label = input.labels?.[0]?.textContent ?? '';
        if (/website|url|homepage/i.test(`${input.name} ${input.id} ${label}`)) {
          input.value = 'https://ada.example.com';
        }
      }
    });
    await button.click();
    await expect.poll(() => websites).toEqual(['']);

    await page.locator('.lead-honeypot input').evaluate((input: HTMLInputElement) => {
      input.value = 'spam';
    });
    await expect(button).toBeEnabled();
    await button.click();
    await expect.poll(() => websites).toEqual(['', 'spam']);
  });

  test(`${spec.form} renews submissionId and token only after turnstile_failed or 409`, async ({
    page,
  }) => {
    const replies = [
      { status: 403, error: 'turnstile_failed', renews: true },
      { status: 409, error: 'idempotency_payload_conflict', renews: true },
      { status: 503, error: 'turnstile_unavailable', renews: false },
      { status: 500, error: 'upstream_failed', renews: false },
      { status: 0, error: '', renews: false },
    ];
    const attempts: string[][] = [];
    await mockLeads(page, async (route) => {
      const body = route.request().postDataJSON() as Record<string, string>;
      const reply = replies[attempts.length];
      attempts.push([body.submissionId, body.turnstileToken]);
      if (reply?.status === 0) {
        await route.abort('failed');
        return;
      }
      await route.fulfill({
        status: reply?.status ?? 202,
        contentType: 'application/json',
        body: JSON.stringify({ error: reply?.error }),
      });
    });

    await page.goto(spec.path);
    const button = page.getByRole('button', { name: spec.button });
    await expect(button).toBeEnabled();
    await spec.fill(page);
    for (let i = 0; i <= replies.length; i += 1) {
      await expect(button).toBeEnabled();
      await button.click();
      await expect.poll(() => attempts.length).toBe(i + 1);
    }
    await expect(page.locator('[data-lead-success]')).toBeVisible();

    replies.forEach((reply, i) => {
      const [id, token] = attempts[i];
      const [nextId, nextToken] = attempts[i + 1];
      expect(nextId !== id, `submissionId after ${reply.status}`).toBe(reply.renews);
      expect(nextToken !== token, `token after ${reply.status}`).toBe(reply.renews);
    });
  });

  test(`${spec.form} reports network Faro event when fetch is blocked`, async ({ page }) => {
    const { events: faroEvents, posts } = await stubFaroCollector(page);
    await mockLeads(page, async (route) => {
      await route.abort('failed');
    });

    await page.goto(spec.path);
    const button = page.getByRole('button', { name: spec.button });
    await expect(button).toBeEnabled();
    await spec.fill(page);
    await button.click();
    await expect(page.getByText('We could not send your message. Please try again shortly.')).toBeVisible();
    await expectOneSubmitFailed(faroEvents, spec, 'network', '0');
    expect(posts.join('\n')).not.toContain('Ada Lovelace');
    expect(posts.join('\n')).not.toContain('ada@example.com');
  });

  test(`${spec.form} reports network Faro event when the POST times out`, async ({ page }) => {
    test.setTimeout(45_000);
    const { events: faroEvents } = await stubFaroCollector(page);
    await mockLeads(page, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 16_000));
      try {
        await route.abort('timedout');
      } catch {
        // The page already aborted the request.
      }
    });

    await page.goto(spec.path);
    const button = page.getByRole('button', { name: spec.button });
    await expect(button).toBeEnabled();
    await spec.fill(page);
    await button.click();
    await expect(
      page.getByText('We could not send your message. Please try again shortly.'),
    ).toBeVisible({ timeout: 20_000 });
    await expectOneSubmitFailed(faroEvents, spec, 'network', '0');
  });

  test(`${spec.form} reports Faro events for HTTP failure kinds`, async ({ page }) => {
    const cases = [
      { name: '429', status: 429, body: { error: 'rate_limited' }, kind: 'rate_limit', attrStatus: '429' },
      { name: '400', status: 400, body: { error: 'payload_invalid' }, kind: 'validation', attrStatus: '400' },
      { name: '413', status: 413, body: { error: 'payload_too_large' }, kind: 'validation', attrStatus: '413' },
      {
        name: '403 turnstile_failed',
        status: 403,
        body: { error: 'turnstile_failed' },
        kind: 'turnstile',
        attrStatus: '403',
      },
      {
        name: '403 origin_not_allowed',
        status: 403,
        body: { error: 'origin_not_allowed' },
        kind: 'server',
        attrStatus: '403',
      },
      { name: '500', status: 500, body: { error: 'upstream_failed' }, kind: 'server', attrStatus: '500' },
    ] as const;

    for (const kindCase of cases) {
      const { events: faroEvents } = await stubFaroCollector(page);
      await fulfillLeadStatus(page, kindCase.status, kindCase.body);
      await page.goto(spec.path);
      const button = page.getByRole('button', { name: spec.button });
      await expect(button).toBeEnabled();
      await spec.fill(page);
      await button.click();
      await expect(page.getByRole('alert').or(page.locator('[data-lead-form-error]'))).toBeVisible();
      await expectOneSubmitFailed(faroEvents, spec, kindCase.kind, kindCase.attrStatus);
    }
  });

  test(`${spec.form} does not report Faro on HTTP 202`, async ({ page }) => {
    const { events: faroEvents } = await stubFaroCollector(page);
    await fulfillLeadStatus(page, 202, { id: '550e8400-e29b-41d4-a716-446655440000' });

    await page.goto(spec.path);
    const button = page.getByRole('button', { name: spec.button });
    await expect(button).toBeEnabled();
    await spec.fill(page);
    await button.click();
    if (spec.form === 'waitlist') {
      await expect(page.getByText('You are on the list.')).toBeVisible();
    } else {
      await expect(
        page.getByText('Thanks — your message was sent. We typically respond within 24 hours.'),
      ).toBeVisible();
    }
    await page.waitForTimeout(1500);
    expect(faroEvents.filter((event) => event.includes('_submit_failed'))).toEqual([]);
  });

  test(`${spec.form} does not report Faro for client-side validation`, async ({ page }) => {
    const { events: faroEvents } = await stubFaroCollector(page);
    let leadPosts = 0;
    await mockLeads(page, async (route) => {
      leadPosts += 1;
      await route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({ id: '550e8400-e29b-41d4-a716-446655440000' }),
      });
    });

    await page.goto(spec.path);
    const button = page.getByRole('button', { name: spec.button });
    await expect(button).toBeEnabled();
    await spec.fill(page);
    await page.getByLabel('Email').fill('not-an-email');
    await button.click();
    await expect(page.getByText('Please fix the highlighted fields and try again.')).toBeVisible();
    await page.waitForTimeout(1500);
    expect(leadPosts).toBe(0);
    expect(faroEvents.filter((event) => event.includes('_submit_failed'))).toEqual([]);
  });

  test(`${spec.form} reports three Faro events for three identical failed submits`, async ({
    page,
  }) => {
    const { events: faroEvents } = await stubFaroCollector(page);
    await fulfillLeadStatus(page, 500, { error: 'upstream_failed' });

    await page.goto(spec.path);
    const button = page.getByRole('button', { name: spec.button });
    await expect(button).toBeEnabled();
    await spec.fill(page);
    for (let i = 0; i < 3; i += 1) {
      await button.click();
      await expect(page.getByText('We could not send your message. Please try again shortly.')).toBeVisible();
      await expect(button).toBeEnabled();
    }
    await expect
      .poll(() => faroEvents.filter((event) => event.startsWith(spec.event)).length, {
        timeout: 5_000,
      })
      .toBe(3);
    expect(faroEvents.filter((event) => event.startsWith(spec.otherEvent))).toEqual([]);
    expect(faroEvents.some((event) => event.includes('api_call_failed'))).toBe(false);
  });

  test(`${spec.form} does not report Faro after a successful submit when Turnstile later expires`, async ({
    page,
  }) => {
    const { events: faroEvents } = await stubFaroCollector(page);
    await fulfillLeadStatus(page, 202, { id: '550e8400-e29b-41d4-a716-446655440000' });

    await page.goto(spec.path);
    const button = page.getByRole('button', { name: spec.button });
    await expect(button).toBeEnabled();
    await spec.fill(page);
    await button.click();
    if (spec.form === 'waitlist') {
      await expect(page.getByText('You are on the list.')).toBeVisible();
    } else {
      await expect(
        page.getByText('Thanks — your message was sent. We typically respond within 24 hours.'),
      ).toBeVisible();
    }

    await page.evaluate(() => {
      window.__pwTurnstileExpired?.();
      window.__pwTurnstileError?.();
    });
    await page.waitForTimeout(1500);
    expect(faroEvents.filter((event) => event.includes('_submit_failed'))).toEqual([]);
  });

  test(`${spec.form}: invalid-email submit then Turnstile expiry sends no Faro event`, async ({
    page,
  }) => {
    const { events: faroEvents } = await stubFaroCollector(page);
    let leadPosts = 0;
    await mockLeads(page, async (route) => {
      leadPosts += 1;
      await route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({ id: '550e8400-e29b-41d4-a716-446655440000' }),
      });
    });

    await page.goto(spec.path);
    const button = page.getByRole('button', { name: spec.button });
    await expect(button).toBeEnabled();
    await spec.fill(page);
    await page.getByLabel('Email').fill('not-an-email');
    await button.click();
    await expect(page.getByText('Please fix the highlighted fields and try again.')).toBeVisible();
    await expect(page.getByText('Enter a valid email address.')).toBeVisible();

    await page.evaluate(() => {
      window.__pwTurnstileExpired?.();
      window.__pwTurnstileError?.();
    });
    await page.waitForTimeout(1500);
    expect(leadPosts).toBe(0);
    expect(faroEvents.filter((event) => event.includes('_submit_failed'))).toEqual([]);
  });

  test(`${spec.form} Faro payload has no PII, query, or hash`, async ({ page }) => {
    const { events, posts } = await stubFaroCollector(page);
    await fulfillLeadStatus(page, 500, { error: 'upstream_failed' });

    await page.goto(`${spec.path}?email=x%40example.com#frag`);
    const button = page.getByRole('button', { name: spec.button });
    await expect(button).toBeEnabled();
    await spec.fill(page);
    await button.click();
    await expect(page.getByText('We could not send your message. Please try again shortly.')).toBeVisible();
    await expectOneSubmitFailed(events, spec, 'server', '500');

    expect(posts.length).toBeGreaterThan(0);
    const wire = posts.join('\n');
    expect(wire).not.toContain('Ada Lovelace');
    expect(wire).not.toContain('ada@example.com');
    expect(wire).not.toContain('Hello,');
    expect(wire).not.toContain('Please contact me.');
    expect(wire).not.toContain('?email=');
    expect(wire).not.toContain('#frag');
    expect(wire).not.toContain('x@example.com');
    expect(wire).not.toContain('x%40example.com');
    expect(wire).not.toContain('test-turnstile-token');
    expect(wire).not.toContain('550e8400-e29b-41d4-a716-446655440000');

    const pageUrls: string[] = [];
    for (const post of posts) {
      try {
        const body = JSON.parse(post) as { meta?: { page?: { url?: string } } };
        if (typeof body.meta?.page?.url === 'string') pageUrls.push(body.meta.page.url);
      } catch {
        // ignore non-JSON posts
      }
    }
    expect(pageUrls.length).toBeGreaterThan(0);
    for (const url of pageUrls) {
      expect(url).not.toContain('?');
      expect(url).not.toContain('#');
      expect(url.toLowerCase()).not.toContain('email');
      const parsed = new URL(url);
      expect(url).toBe(parsed.origin + parsed.pathname);
    }
  });
}

test('Turnstile script blocked on page load emits no Faro event', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  const { events: faroEvents } = await stubFaroCollector(page);
  await page.route(TURNSTILE_HOST, async (route) => {
    await route.abort('blockedbyclient');
  });
  await page.goto('/waitlist/');
  await expect(page.getByRole('button', { name: 'Join waitlist' })).toBeDisabled();
  await page.waitForTimeout(1500);
  expect(faroEvents.filter((event) => event.includes('_submit_failed'))).toEqual([]);
  await context.close();
});
