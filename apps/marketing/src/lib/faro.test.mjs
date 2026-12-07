import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CONTACT_FARO_PAGE,
  CONTACT_SUBMIT_FAILED_EVENT,
  DEFAULT_FARO_APP_NAME,
  DEFAULT_FARO_COLLECTOR_URL,
  WAITLIST_FARO_PAGE,
  WAITLIST_SUBMIT_FAILED_EVENT,
  buildFaroInitializeConfig,
  createWaitlistFaroAttempt,
  faroBeforeSend,
  reportWaitlistSubmitFailed,
  resetFaroForTests,
  resolveFaroAppName,
  resolveFaroCollectorUrl,
  resolveFaroEnvironment,
  waitlistFaroEventFromSubmit,
} from './faro.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const FAKE_COLLECTOR_URL = 'https://faro.example.test/collect/fake';
const PII_KEYS = ['email', 'name', 'company', 'phone', 'message', 'website', 'turnstileToken', 'submissionId'];

function readSrc(relativePath) {
  return readFileSync(join(root, relativePath), 'utf8');
}

function fakeSessionInstrumentation() {
  return class SessionInstrumentation {};
}

function createMockFaro() {
  const events = [];
  /** @type {object[]} */
  const configs = [];
  const SessionInstrumentation = fakeSessionInstrumentation();
  const initializeFaro = (config) => {
    configs.push(config);
    return {
      api: {
        /**
         * @param {string} name
         * @param {Record<string, string>} attrs
         */
        pushEvent(name, attrs) {
          events.push({ name, attrs });
        },
      },
    };
  };
  return { events, configs, SessionInstrumentation, initializeFaro };
}

/**
 * @param {object} [overrides]
 */
function faroDeps(overrides = {}) {
  const mock = createMockFaro();
  return {
    mock,
    deps: {
      initializeFaro: mock.initializeFaro,
      SessionInstrumentation: mock.SessionInstrumentation,
      collectorUrl: FAKE_COLLECTOR_URL,
      environment: 'dev',
      appName: DEFAULT_FARO_APP_NAME,
      ...overrides,
    },
  };
}

test('waitlist event name is waitlist_submit_failed and page is company-waitlist', () => {
  assert.equal(WAITLIST_SUBMIT_FAILED_EVENT, 'waitlist_submit_failed');
  assert.equal(WAITLIST_FARO_PAGE, 'company-waitlist');
  assert.notEqual(WAITLIST_FARO_PAGE, 'test');
});

test('contact event name is contact_submit_failed and page is company-contact', () => {
  assert.equal(CONTACT_SUBMIT_FAILED_EVENT, 'contact_submit_failed');
  assert.equal(CONTACT_FARO_PAGE, 'company-contact');
  assert.notEqual(CONTACT_FARO_PAGE, WAITLIST_FARO_PAGE);
  assert.notEqual(CONTACT_SUBMIT_FAILED_EVENT, WAITLIST_SUBMIT_FAILED_EVENT);
  assert.notEqual(CONTACT_FARO_PAGE, 'test');
});

test('resolveFaroCollectorUrl prefers a non-empty public env override', () => {
  assert.equal(resolveFaroCollectorUrl({ PUBLIC_FARO_COLLECTOR_URL: FAKE_COLLECTOR_URL }), FAKE_COLLECTOR_URL);
  assert.equal(resolveFaroCollectorUrl({ PUBLIC_FARO_COLLECTOR_URL: `  ${FAKE_COLLECTOR_URL}  ` }), FAKE_COLLECTOR_URL);
  assert.equal(resolveFaroCollectorUrl({ PUBLIC_FARO_COLLECTOR_URL: '' }), DEFAULT_FARO_COLLECTOR_URL);
  assert.equal(resolveFaroCollectorUrl({}), DEFAULT_FARO_COLLECTOR_URL);
  assert.match(DEFAULT_FARO_COLLECTOR_URL, /^https:\/\/faro-collector-prod-au-southeast-1\.grafana\.net\/collect\//);
});

test('resolveFaroAppName falls back to singletonsd-marketing-waitlist', () => {
  assert.equal(resolveFaroAppName({}), DEFAULT_FARO_APP_NAME);
  assert.equal(resolveFaroAppName({ PUBLIC_FARO_APP_NAME: '' }), DEFAULT_FARO_APP_NAME);
  assert.equal(resolveFaroAppName({ PUBLIC_FARO_APP_NAME: 'custom-app' }), 'custom-app');
  assert.equal(DEFAULT_FARO_APP_NAME, 'singletonsd-marketing-waitlist');
});

test('resolveFaroEnvironment is production only on production builds', () => {
  assert.equal(
    resolveFaroEnvironment({ DEV: false, PROD: true, MODE: 'production', BASE_URL: '/' }),
    'production',
  );
  assert.equal(
    resolveFaroEnvironment({
      DEV: false,
      PROD: true,
      MODE: 'production',
      BASE_URL: '/pr-preview/pr-12/',
    }),
    'preview',
  );
  assert.equal(resolveFaroEnvironment({ DEV: true, PROD: false, MODE: 'development', BASE_URL: '/' }), 'dev');
  assert.equal(resolveFaroEnvironment({ MODE: 'test', PROD: true, BASE_URL: '/' }), 'dev');
  assert.equal(resolveFaroEnvironment({ NODE_ENV: 'test', PROD: true, BASE_URL: '/' }), 'dev');
});

const FORM_TARGETS = [
  {
    formType: 'waitlist',
    eventName: WAITLIST_SUBMIT_FAILED_EVENT,
    page: WAITLIST_FARO_PAGE,
  },
  {
    formType: 'contact',
    eventName: CONTACT_SUBMIT_FAILED_EVENT,
    page: CONTACT_FARO_PAGE,
  },
];

const KIND_CASES = [
  {
    name: 'network',
    input: { fetchFailed: true },
    kind: 'network',
    status: '0',
  },
  {
    name: 'rate_limit',
    input: { httpStatus: 429 },
    kind: 'rate_limit',
    status: '429',
  },
  {
    name: 'validation 400',
    input: { httpStatus: 400, errorCode: 'payload_invalid' },
    kind: 'validation',
    status: '400',
  },
  {
    name: 'validation 413',
    input: { httpStatus: 413 },
    kind: 'validation',
    status: '413',
  },
  {
    name: 'server 403 origin_not_allowed',
    input: { httpStatus: 403, errorCode: 'origin_not_allowed' },
    kind: 'server',
    status: '403',
  },
  {
    name: 'server 404',
    input: { httpStatus: 404, errorCode: 'function_disabled' },
    kind: 'server',
    status: '404',
  },
  {
    name: 'server 415',
    input: { httpStatus: 415 },
    kind: 'server',
    status: '415',
  },
  {
    name: 'server 500',
    input: { httpStatus: 500 },
    kind: 'server',
    status: '500',
  },
  {
    name: 'turnstile 403',
    input: { httpStatus: 403, errorCode: 'turnstile_failed' },
    kind: 'turnstile',
    status: '403',
  },
  {
    name: 'turnstile widget',
    input: { widgetBlocked: true, clientValidationFailed: true },
    kind: 'turnstile',
    status: '0',
  },
];

for (const target of FORM_TARGETS) {
  for (const kindCase of KIND_CASES) {
    test(`waitlistFaroEventFromSubmit maps ${target.formType} ${kindCase.name}`, () => {
      const event = waitlistFaroEventFromSubmit({
        ...kindCase.input,
        formType: target.formType,
      });
      assert.ok(event);
      assert.equal(event.name, target.eventName);
      assert.deepEqual(Object.keys(event.attributes).sort(), ['kind', 'page', 'status']);
      assert.equal(event.attributes.kind, kindCase.kind);
      assert.equal(event.attributes.page, target.page);
      assert.equal(event.attributes.status, kindCase.status);
      assert.equal(typeof event.attributes.status, 'string');
      for (const key of PII_KEYS) {
        assert.equal(Object.hasOwn(event.attributes, key), false);
      }
    });
  }
}

test('CORS / fetch reject / timeout uses kind network and string status 0', () => {
  const cors = waitlistFaroEventFromSubmit({ formType: 'waitlist', fetchFailed: true });
  assert.equal(cors?.attributes.kind, 'network');
  assert.equal(cors?.attributes.status, '0');
  assert.notEqual(cors?.attributes.status, 0);
});

test('successful submit (HTTP 202) emits no event', () => {
  assert.equal(waitlistFaroEventFromSubmit({ formType: 'waitlist', httpStatus: 202 }), null);
  assert.equal(waitlistFaroEventFromSubmit({ formType: 'waitlist', httpStatus: 202, errorCode: 'ok' }), null);
});

test('client-side field validation that never sent a request emits no event', () => {
  assert.equal(
    waitlistFaroEventFromSubmit({
      formType: 'waitlist',
      clientValidationFailed: true,
      email: 'not-an-email',
      name: 'Ada Lovelace',
    }),
    null,
  );
  assert.equal(
    waitlistFaroEventFromSubmit({
      formType: 'contact',
      clientValidationFailed: true,
      email: 'not-an-email',
      name: 'Ada Lovelace',
      message: 'Hello,\nPlease contact me.',
    }),
    null,
  );
});

test('contact form uses contact_submit_failed and company-contact, not waitlist labels', () => {
  const event = waitlistFaroEventFromSubmit({ formType: 'contact', fetchFailed: true });
  assert.equal(event?.name, CONTACT_SUBMIT_FAILED_EVENT);
  assert.equal(event?.attributes.page, CONTACT_FARO_PAGE);
  assert.notEqual(event?.name, WAITLIST_SUBMIT_FAILED_EVENT);
  assert.notEqual(event?.attributes.page, WAITLIST_FARO_PAGE);
  assert.equal(
    waitlistFaroEventFromSubmit({ formType: 'contact', httpStatus: 500 })?.name,
    CONTACT_SUBMIT_FAILED_EVENT,
  );
  assert.equal(
    waitlistFaroEventFromSubmit({ formType: 'contact', widgetBlocked: true })?.attributes.page,
    CONTACT_FARO_PAGE,
  );
});

test('unknown formType emits no event', () => {
  assert.equal(waitlistFaroEventFromSubmit({ formType: 'other', fetchFailed: true }), null);
  assert.equal(waitlistFaroEventFromSubmit({ fetchFailed: true }), null);
});

test('exactly one submit-failed event per failed attempt for each kind and form', async () => {
  const kinds = [
    { fetchFailed: true },
    { httpStatus: 429 },
    { httpStatus: 400 },
    { httpStatus: 500 },
    { widgetBlocked: true },
  ];

  for (const target of FORM_TARGETS) {
    for (const kind of kinds) {
      const input = { ...kind, formType: target.formType };
      resetFaroForTests();
      const { mock, deps } = faroDeps();
      const attempt = createWaitlistFaroAttempt(deps);
      await attempt.report(input);
      await attempt.report(input);
      assert.equal(mock.events.length, 1, `expected one event for ${JSON.stringify(input)}`);
      assert.equal(mock.events[0].name, target.eventName);
      assert.equal(mock.events[0].attrs.page, target.page);
      assert.deepEqual(Object.keys(mock.events[0].attrs).sort(), ['kind', 'page', 'status']);
      for (const key of PII_KEYS) {
        assert.equal(Object.hasOwn(mock.events[0].attrs, key), false);
      }
    }
  }
});

test('successful contact submit path does not call pushEvent', async () => {
  resetFaroForTests();
  const { mock, deps } = faroDeps();
  const attempt = createWaitlistFaroAttempt(deps);
  await attempt.report({ formType: 'contact', httpStatus: 202 });
  assert.equal(mock.events.length, 0);
  assert.equal(mock.configs.length, 0);
});

test('successful submit path does not call pushEvent', async () => {
  resetFaroForTests();
  const { mock, deps } = faroDeps();
  const attempt = createWaitlistFaroAttempt(deps);
  await attempt.report({ formType: 'waitlist', httpStatus: 202 });
  assert.equal(mock.events.length, 0);
  assert.equal(mock.configs.length, 0);
});

test('payload strips PII, tokens, and submission ids', async () => {
  resetFaroForTests();
  const { mock, deps } = faroDeps();
  await reportWaitlistSubmitFailed(
    {
      kind: 'server',
      page: WAITLIST_FARO_PAGE,
      status: 500,
      email: 'ada@example.com',
      name: 'Ada Lovelace',
      company: 'Analytical Engines',
      phone: '+61 400 000 000',
      message: 'secret message',
      website: 'https://spam.example',
      turnstileToken: 'fake-turnstile-token',
      submissionId: '550e8400-e29b-41d4-a716-446655440000',
    },
    deps,
  );
  assert.equal(mock.events.length, 1);
  assert.deepEqual(mock.events[0].attrs, {
    kind: 'server',
    page: 'company-waitlist',
    status: '500',
  });
});

test('does not double-count a widget block and a later 403 turnstile_failed', async () => {
  resetFaroForTests();
  const { mock, deps } = faroDeps();
  const attempt = createWaitlistFaroAttempt(deps);
  await attempt.report({ formType: 'waitlist', widgetBlocked: true, clientValidationFailed: true });
  await attempt.report({ formType: 'waitlist', httpStatus: 403, errorCode: 'turnstile_failed' });
  assert.equal(mock.events.length, 1);
  assert.equal(mock.events[0].attrs.kind, 'turnstile');
  assert.equal(mock.events[0].attrs.status, '0');
});

test('initializeFaro config keeps only non-persistent SessionInstrumentation', () => {
  const SessionInstrumentation = fakeSessionInstrumentation();
  const config = buildFaroInitializeConfig({
    url: FAKE_COLLECTOR_URL,
    appName: DEFAULT_FARO_APP_NAME,
    environment: 'dev',
    SessionInstrumentation,
  });
  assert.equal(config.url, FAKE_COLLECTOR_URL);
  assert.deepEqual(config.app, {
    name: 'singletonsd-marketing-waitlist',
    environment: 'dev',
  });
  assert.notEqual(config.app.environment, 'production');
  assert.equal(config.instrumentations.length, 1);
  assert.equal(config.instrumentations[0] instanceof SessionInstrumentation, true);
  assert.deepEqual(config.sessionTracking, {
    enabled: true,
    persistent: false,
    samplingRate: 1,
  });
  assert.equal(typeof config.beforeSend, 'function');
  assert.equal(config.beforeSend, faroBeforeSend);
  const serialized = JSON.stringify(config);
  assert.equal(serialized.includes('getWebInstrumentations'), false);
  assert.equal('tracesUrl' in config, false);
  assert.equal('traceInstrumentation' in config, false);
});

test('faro module source does not enable auto-instrumentation', () => {
  const source = readSrc('src/lib/faro.mjs');
  assert.doesNotMatch(source, /getWebInstrumentations\(/);
  assert.doesNotMatch(source, /ErrorsInstrumentation/);
  assert.doesNotMatch(source, /WebVitalsInstrumentation/);
  assert.doesNotMatch(source, /ConsoleInstrumentation/);
  assert.doesNotMatch(source, /TracingInstrumentation/);
  assert.doesNotMatch(source, /ReplayInstrumentation|SessionReplay/);
  assert.match(source, /SessionInstrumentation/);
  assert.match(source, /FetchTransport/);
  assert.match(source, /waitlist_submit_failed/);
  assert.match(source, /contact_submit_failed/);
  assert.match(source, /company-contact/);
  assert.match(source, /dedupe:\s*false/);
  assert.doesNotMatch(source, /dedupe:\s*true/);
  assert.match(source, /beforeSend/);
  assert.match(source, /u\.origin \+ u\.pathname/);
  assert.doesNotMatch(source, /['"]waitlist_failed['"]/);
  assert.doesNotMatch(source, /page:\s*['"]test['"]/);
});

test('faroBeforeSend reduces page URL to origin + pathname', () => {
  const dirty =
    'https://www.singletonsd.com/waitlist/?email=x%40example.com#frag';
  const item = {
    meta: {
      page: { url: dirty },
    },
  };
  const result = faroBeforeSend(item);
  assert.equal(result, item);
  assert.equal(item.meta.page.url, 'https://www.singletonsd.com/waitlist/');
  assert.equal(item.meta.page.url.includes('?'), false);
  assert.equal(item.meta.page.url.includes('#'), false);
  assert.equal(item.meta.page.url.includes('email'), false);
  assert.equal(item.meta.page.url.includes('x@example.com'), false);
  assert.equal(item.meta.page.url.includes('x%40example.com'), false);
});

test('faroBeforeSend clears an unparseable page URL', () => {
  const item = { meta: { page: { url: 'not a url' } } };
  faroBeforeSend(item);
  assert.equal(item.meta.page.url, '');
});

test('faroBeforeSend leaves items without a page URL unchanged', () => {
  const item = { meta: { app: { name: 'x' } } };
  assert.equal(faroBeforeSend(item), item);
  assert.deepEqual(item.meta, { app: { name: 'x' } });
  assert.equal(faroBeforeSend(null), null);
});

test('initializeFaro throw does not break the report path', async () => {
  resetFaroForTests();
  const initializeFaro = () => {
    throw new Error('collector down');
  };
  await assert.doesNotReject(() =>
    reportWaitlistSubmitFailed(
      { kind: 'network', page: WAITLIST_FARO_PAGE, status: '0' },
      {
        initializeFaro,
        SessionInstrumentation: fakeSessionInstrumentation(),
        collectorUrl: FAKE_COLLECTOR_URL,
        environment: 'dev',
      },
    ),
  );
});

test('missing collector URL skips init and does not throw', async () => {
  resetFaroForTests();
  let called = false;
  await assert.doesNotReject(() =>
    reportWaitlistSubmitFailed(
      { kind: 'network', page: WAITLIST_FARO_PAGE, status: '0' },
      {
        initializeFaro: () => {
          called = true;
          throw new Error('should not init');
        },
        SessionInstrumentation: fakeSessionInstrumentation(),
        collectorUrl: '',
        environment: 'dev',
      },
    ),
  );
  assert.equal(called, false);
});

test('pushEvent throw does not reject reportWaitlistSubmitFailed', async () => {
  resetFaroForTests();
  await assert.doesNotReject(() =>
    reportWaitlistSubmitFailed(
      { kind: 'server', page: WAITLIST_FARO_PAGE, status: '500' },
      {
        initializeFaro: () => ({
          api: {
            pushEvent() {
              throw new Error('transport failed');
            },
          },
        }),
        SessionInstrumentation: fakeSessionInstrumentation(),
        collectorUrl: FAKE_COLLECTOR_URL,
        environment: 'dev',
      },
    ),
  );
});

test('reportWaitlistSubmitFailed never initialises with production in tests', async () => {
  resetFaroForTests();
  const { mock, deps } = faroDeps({ environment: 'dev' });
  await reportWaitlistSubmitFailed(
    { kind: 'network', page: WAITLIST_FARO_PAGE, status: '0' },
    deps,
  );
  assert.equal(mock.configs[0].app.environment, 'dev');
  assert.notEqual(mock.configs[0].app.environment, 'production');
  assert.equal(mock.configs[0].url, FAKE_COLLECTOR_URL);
  assert.notEqual(mock.configs[0].url, DEFAULT_FARO_COLLECTOR_URL);
  assert.equal(typeof mock.configs[0].beforeSend, 'function');
});

test('LeadForm reports Faro failures for waitlist and contact', () => {
  const form = readSrc('src/components/marketing/LeadForm.astro');
  assert.match(form, /formType === ['"]waitlist['"] \? ['"]waitlist['"] : ['"]contact['"]/);
  assert.match(form, /faro\.mjs/);
  assert.match(form, /createWaitlistFaroAttempt|reportWaitlistSubmitFailed|waitlistFaroEventFromSubmit/);
  assert.doesNotMatch(form, /formType !== ['"]waitlist['"]/);
  assert.doesNotMatch(form, /['"]waitlist_failed['"]/);
  assert.doesNotMatch(form, /getWebInstrumentations/);
  assert.doesNotMatch(form, /ErrorsInstrumentation/);
  assert.match(form, /fetchFailed/);
  assert.match(form, /widgetBlocked/);
  assert.match(form, /attemptedSubmit/);
  assert.match(form, /widgetReportEligible/);
  assert.match(form, /if \(widgetReportEligible && submitButton/);
  assert.doesNotMatch(form, /turnstileWidgetIssue/);
  assert.doesNotMatch(
    form,
    /if \(turnstileWidgetIssue\) \{\s*reportWaitlistFaro/,
  );
  assert.match(
    form,
    /if \(result\.kind === ['"]success['"]\) \{(?:\s*\/\/[^\n]*)?\s*attemptedSubmit = false/,
  );
});

test('env examples document public Faro collector config, not secrets', () => {
  const appEnv = readFileSync(join(root, '.env.example'), 'utf8');
  const rootEnv = readFileSync(join(root, '../../.env.example'), 'utf8');
  for (const text of [appEnv, rootEnv]) {
    assert.match(text, /PUBLIC_FARO_COLLECTOR_URL/);
    assert.match(text, /PUBLIC_FARO_APP_NAME/);
    const faroBlock = text
      .split('\n')
      .filter((line) => /faro/i.test(line))
      .join('\n');
    assert.match(faroBlock, /public config/i);
    assert.doesNotMatch(faroBlock, /private key|api key/i);
  }
});
