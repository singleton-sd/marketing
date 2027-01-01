import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { mapStatusToKind, resolveFaroEnvironment } from '@singleton-sd/analytics-kit';
import {
  CONTACT_FARO_PAGE,
  DEFAULT_FARO_APP_NAME,
  DEFAULT_FARO_COLLECTOR_URL,
  FARO_PRODUCTION_HOSTNAMES,
  WAITLIST_FARO_PAGE,
  faroPageForFormType,
  isFaroProductionBuild,
  resolveFaroAppName,
  resolveFaroCollectorUrl,
} from './faro-config.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const FAKE_COLLECTOR_URL = 'https://faro.example.test/collect/fake';
const PII_KEYS = [
  'email',
  'name',
  'company',
  'phone',
  'message',
  'website',
  'turnstileToken',
  'submissionId',
];

function readSrc(relativePath) {
  return readFileSync(join(root, relativePath), 'utf8');
}

test('waitlist event page is company-waitlist and never test', () => {
  assert.equal(WAITLIST_FARO_PAGE, 'company-waitlist');
  assert.equal(faroPageForFormType('waitlist'), WAITLIST_FARO_PAGE);
  assert.notEqual(WAITLIST_FARO_PAGE, 'test');
});

test('contact event page is company-contact and never a waitlist label', () => {
  assert.equal(CONTACT_FARO_PAGE, 'company-contact');
  assert.equal(faroPageForFormType('contact'), CONTACT_FARO_PAGE);
  assert.notEqual(CONTACT_FARO_PAGE, WAITLIST_FARO_PAGE);
  assert.notEqual(CONTACT_FARO_PAGE, 'test');
});

test('resolveFaroCollectorUrl prefers a non-empty public env override', () => {
  assert.equal(resolveFaroCollectorUrl({ PUBLIC_FARO_COLLECTOR_URL: FAKE_COLLECTOR_URL }), FAKE_COLLECTOR_URL);
  assert.equal(
    resolveFaroCollectorUrl({ PUBLIC_FARO_COLLECTOR_URL: `  ${FAKE_COLLECTOR_URL}  ` }),
    FAKE_COLLECTOR_URL,
  );
  assert.equal(resolveFaroCollectorUrl({ PUBLIC_FARO_COLLECTOR_URL: '' }), DEFAULT_FARO_COLLECTOR_URL);
  assert.equal(resolveFaroCollectorUrl({}), DEFAULT_FARO_COLLECTOR_URL);
  assert.match(
    DEFAULT_FARO_COLLECTOR_URL,
    /^https:\/\/faro-collector-prod-au-southeast-1\.grafana\.net\/collect\//,
  );
});

test('resolveFaroAppName falls back to singletonsd-marketing-waitlist', () => {
  assert.equal(resolveFaroAppName({}), DEFAULT_FARO_APP_NAME);
  assert.equal(resolveFaroAppName({ PUBLIC_FARO_APP_NAME: '' }), DEFAULT_FARO_APP_NAME);
  assert.equal(resolveFaroAppName({ PUBLIC_FARO_APP_NAME: 'custom-app' }), 'custom-app');
  assert.equal(DEFAULT_FARO_APP_NAME, 'singletonsd-marketing-waitlist');
});

test('production hostnames are exactly www and apex singletonsd.com', () => {
  assert.deepEqual(FARO_PRODUCTION_HOSTNAMES, ['www.singletonsd.com', 'singletonsd.com']);
  assert.equal(FARO_PRODUCTION_HOSTNAMES.length, 2);
});

test('isFaroProductionBuild is false in test or non-production builds', () => {
  assert.equal(isFaroProductionBuild({ PROD: true, MODE: 'production' }), true);
  assert.equal(isFaroProductionBuild({ PROD: true, MODE: 'test' }), false);
  assert.equal(isFaroProductionBuild({ PROD: true, NODE_ENV: 'test' }), false);
  assert.equal(isFaroProductionBuild({ PROD: true, DEV: true, MODE: 'production' }), false);
  assert.equal(isFaroProductionBuild({ PROD: false, MODE: 'development' }), false);
  assert.equal(isFaroProductionBuild({}), false);
});

test('resolveFaroEnvironment is production only on company hostnames', () => {
  const hosts = FARO_PRODUCTION_HOSTNAMES;
  assert.equal(
    resolveFaroEnvironment({
      hostname: 'www.singletonsd.com',
      pathname: '/',
      productionHostnames: hosts,
      isProductionBuild: true,
    }),
    'production',
  );
  assert.equal(
    resolveFaroEnvironment({
      hostname: 'singletonsd.com',
      pathname: '/',
      productionHostnames: hosts,
      isProductionBuild: true,
    }),
    'production',
  );
  assert.equal(
    resolveFaroEnvironment({
      hostname: 'www.singletonsd.com',
      pathname: '/pr-preview/pr-21/',
      productionHostnames: hosts,
      isProductionBuild: true,
    }),
    'preview',
  );
  assert.equal(
    resolveFaroEnvironment({
      hostname: '127.0.0.1',
      pathname: '/',
      productionHostnames: hosts,
      isProductionBuild: true,
    }),
    'dev',
  );
  assert.equal(
    resolveFaroEnvironment({
      hostname: 'localhost',
      pathname: '/waitlist/',
      productionHostnames: hosts,
      isProductionBuild: true,
    }),
    'dev',
  );
  assert.equal(
    resolveFaroEnvironment({
      hostname: 'www.singletonsd.com',
      pathname: '/',
      productionHostnames: hosts,
      isProductionBuild: false,
    }),
    'dev',
  );
});

const KIND_CASES = [
  { name: 'network 0', status: 0, kind: 'network' },
  { name: 'rate_limit 429', status: 429, kind: 'rate_limit' },
  { name: 'validation 400', status: 400, code: 'payload_invalid', kind: 'validation' },
  { name: 'validation 413', status: 413, kind: 'validation' },
  { name: 'validation 422', status: 422, kind: 'validation' },
  { name: 'server 403 origin_not_allowed', status: 403, code: 'origin_not_allowed', kind: 'server' },
  { name: 'server 404', status: 404, code: 'function_disabled', kind: 'server' },
  { name: 'server 415', status: 415, kind: 'server' },
  { name: 'server 500', status: 500, kind: 'server' },
  { name: 'turnstile 403', status: 403, code: 'turnstile_failed', kind: 'turnstile' },
];

for (const kindCase of KIND_CASES) {
  test(`mapStatusToKind maps ${kindCase.name}`, () => {
    assert.equal(mapStatusToKind(kindCase.status, kindCase.code), kindCase.kind);
  });
}

test('adapter and LeadForm do not embed the Faro SDK', () => {
  const adapter = readSrc('src/lib/faro-config.mjs');
  const form = readSrc('src/components/marketing/LeadForm.astro');
  for (const source of [adapter, form]) {
    assert.doesNotMatch(source, /initializeFaro/);
    assert.doesNotMatch(source, /@grafana\/faro/);
    assert.doesNotMatch(source, /fetchWithFailureReporting/);
    assert.doesNotMatch(source, /reportApiCallFailed/);
    assert.doesNotMatch(source, /page:\s*['"]test['"]/);
  }
  assert.match(adapter, /configureFaroReporting/);
  assert.match(adapter, /productionHostnames/);
  assert.match(form, /faro-config\.mjs/);
  assert.match(form, /reportFormSubmitFailed/);
  assert.match(form, /createTurnstileFailureGate/);
  assert.match(form, /mapStatusToKind/);
  assert.match(form, /beginAttempt/);
  assert.match(form, /watchScript/);
  assert.match(form, /leadTimeoutSignal/);
  assert.match(form, /Sending…/);
  for (const key of PII_KEYS) {
    assert.doesNotMatch(form, new RegExp(`reportFormSubmitFailed\\([^)]*${key}`));
  }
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

test('the privacy policy says that error reports go to Grafana with a session number per tab', () => {
  const policy = readFileSync(join(root, 'src/content/pages/privacy.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(policy, /\*\*Error reports\.\*\* If a form or its bot check fails, we send a report to Grafana Cloud/);
  assert.match(policy, /with a random session number\. It does not include what you typed\./);
  assert.match(policy, /keeps the session number in its session storage for that tab/);
  assert.match(policy, /Grafana Cloud's server sees both when it receives the report/);
  assert.match(policy, /providers \([^)]*Grafana Cloud for error reports\)/);
});
