import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_UMAMI_WEBSITE_ID,
  UMAMI_DOMAINS,
  isBookingLink,
  resolveUmamiWebsiteId,
  startAnalytics,
  trackDiscoveryCall,
  trackLeadSent,
} from './analytics.mjs';

const ID = '11111111-2222-4333-8444-555555555555';

function withWindow(umami, run) {
  const before = globalThis.window;
  globalThis.window = { umami };
  try {
    run();
  } finally {
    if (before === undefined) delete globalThis.window;
    else globalThis.window = before;
  }
}

function recordedEvents(run) {
  const events = [];
  withWindow({ track: (...args) => events.push(args) }, run);
  return events;
}

test('the website ID comes from the build, then from the code', () => {
  assert.equal(resolveUmamiWebsiteId({ PUBLIC_UMAMI_WEBSITE_ID: ` ${ID} ` }), ID);
  assert.equal(resolveUmamiWebsiteId({}), DEFAULT_UMAMI_WEBSITE_ID);
  assert.equal(resolveUmamiWebsiteId({ PUBLIC_UMAMI_WEBSITE_ID: '' }), DEFAULT_UMAMI_WEBSITE_ID);
});

test('visit counts can be turned off, and are off under another base path', () => {
  assert.equal(resolveUmamiWebsiteId({ PUBLIC_UMAMI_WEBSITE_ID: 'off' }), '');
  assert.equal(
    resolveUmamiWebsiteId({ PUBLIC_UMAMI_WEBSITE_ID: ID, BASE_URL: '/pr-preview/pr-1/' }),
    '',
  );
});

test('only the two hostnames of the site are counted', () => {
  assert.deepEqual(UMAMI_DOMAINS.split(','), ['www.singletonsd.com', 'singletonsd.com']);
});

test('conversion events hold the form and the product, nothing else', () => {
  assert.deepEqual(
    recordedEvents(() => {
      trackLeadSent('contact', 'inkads');
      trackLeadSent('waitlist', 'inkads');
      trackDiscoveryCall();
    }),
    [['contact_submitted'], ['waitlist_signup', { product: 'inkads' }], ['discovery_call_clicked']],
  );
});

test('nothing throws without a tracker, with a broken one, or without a browser', () => {
  const everything = () => {
    startAnalytics({ PUBLIC_UMAMI_WEBSITE_ID: ID });
    trackLeadSent('contact', undefined);
    trackDiscoveryCall();
  };
  assert.doesNotThrow(everything);
  assert.doesNotThrow(() => withWindow(undefined, everything));
  assert.doesNotThrow(() =>
    withWindow(
      {
        track() {
          throw new Error('blocked');
        },
      },
      everything,
    ),
  );
});

test('a click outside an element is not a booking click', () => {
  assert.equal(isBookingLink(null), false);
  assert.equal(isBookingLink({}), false);
});
