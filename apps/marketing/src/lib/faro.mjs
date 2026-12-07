/**
 * Minimal Grafana Faro reporting for company waitlist and contact submit failures.
 * Collector URL identifies the Faro app and is public (CORS-restricted).
 * Auto-instrumentation stays off; only SessionInstrumentation is enabled.
 */

export const DEFAULT_FARO_COLLECTOR_URL =
  'https://faro-collector-prod-au-southeast-1.grafana.net/collect/13ce93700c0f307fc898502f318bb2d3';

export const DEFAULT_FARO_APP_NAME = 'singletonsd-marketing-waitlist';

export const WAITLIST_SUBMIT_FAILED_EVENT = 'waitlist_submit_failed';

export const WAITLIST_FARO_PAGE = 'company-waitlist';

export const CONTACT_SUBMIT_FAILED_EVENT = 'contact_submit_failed';

export const CONTACT_FARO_PAGE = 'company-contact';

/**
 * @returns {Record<string, unknown>}
 */
function readImportMetaEnv() {
  try {
    const env = import.meta.env;
    if (!env || typeof env !== 'object') return {};
    return {
      PUBLIC_FARO_COLLECTOR_URL: env.PUBLIC_FARO_COLLECTOR_URL,
      PUBLIC_FARO_APP_NAME: env.PUBLIC_FARO_APP_NAME,
      DEV: env.DEV,
      PROD: env.PROD,
      MODE: env.MODE,
      BASE_URL: env.BASE_URL,
      NODE_ENV: env.NODE_ENV,
    };
  } catch {
    return {};
  }
}

/**
 * @param {Record<string, unknown>} [env]
 * @returns {string}
 */
export function resolveFaroCollectorUrl(env = readImportMetaEnv()) {
  const fromEnv =
    typeof env.PUBLIC_FARO_COLLECTOR_URL === 'string' ? env.PUBLIC_FARO_COLLECTOR_URL.trim() : '';
  return fromEnv || DEFAULT_FARO_COLLECTOR_URL;
}

/**
 * @param {Record<string, unknown>} [env]
 * @returns {string}
 */
export function resolveFaroAppName(env = readImportMetaEnv()) {
  const fromEnv =
    typeof env.PUBLIC_FARO_APP_NAME === 'string' ? env.PUBLIC_FARO_APP_NAME.trim() : '';
  return fromEnv || DEFAULT_FARO_APP_NAME;
}

/**
 * @param {Record<string, unknown>} [env]
 * @returns {'production' | 'preview' | 'dev'}
 */
export function resolveFaroEnvironment(env = readImportMetaEnv()) {
  if (env.MODE === 'test' || env.NODE_ENV === 'test' || env.DEV === true) {
    return 'dev';
  }
  const base = env.BASE_URL ?? '/';
  if (String(base).includes('/pr-preview/')) {
    return 'preview';
  }
  if (env.PROD === true || env.MODE === 'production') {
    return 'production';
  }
  return 'dev';
}

/**
 * Faro's default page meta sends location.href (query + hash) with every item.
 * @param {{ meta?: { page?: { url?: string } } } | null} item
 */
export function faroBeforeSend(item) {
  const page = item?.meta?.page;
  if (page?.url) {
    try {
      const u = new URL(page.url);
      page.url = u.origin + u.pathname;
    } catch {
      page.url = '';
    }
  }
  return item;
}

/**
 * @param {{
 *   url: string;
 *   appName: string;
 *   environment: string;
 *   SessionInstrumentation: new () => unknown;
 * }} input
 */
export function buildFaroInitializeConfig({ url, appName, environment, SessionInstrumentation }) {
  return {
    url,
    app: {
      name: appName,
      environment,
    },
    instrumentations: [new SessionInstrumentation()],
    beforeSend: faroBeforeSend,
    sessionTracking: {
      enabled: true,
      persistent: false,
      samplingRate: 1,
    },
  };
}

/**
 * @typedef {'network' | 'rate_limit' | 'validation' | 'server' | 'turnstile'} WaitlistFaroKind
 *
 * @typedef {{
 *   formType?: string;
 *   clientValidationFailed?: boolean;
 *   widgetBlocked?: boolean;
 *   fetchFailed?: boolean;
 *   httpStatus?: number;
 *   errorCode?: string;
 * }} WaitlistSubmitOutcome
 *
 * @param {unknown} formType
 * @returns {{ name: string; page: string } | null}
 */
function faroTargetFromFormType(formType) {
  switch (formType) {
    case 'waitlist':
      return { name: WAITLIST_SUBMIT_FAILED_EVENT, page: WAITLIST_FARO_PAGE };
    case 'contact':
      return { name: CONTACT_SUBMIT_FAILED_EVENT, page: CONTACT_FARO_PAGE };
    default:
      return null;
  }
}

/**
 * @param {WaitlistSubmitOutcome} [input]
 * @returns {{ name: string; attributes: { kind: WaitlistFaroKind; page: string; status: string } } | null}
 */
export function waitlistFaroEventFromSubmit(input = {}) {
  const target = faroTargetFromFormType(input.formType);
  if (!target) {
    return null;
  }

  if (input.widgetBlocked) {
    return {
      name: target.name,
      attributes: {
        kind: 'turnstile',
        page: target.page,
        status: '0',
      },
    };
  }

  if (input.clientValidationFailed) {
    return null;
  }

  if (input.fetchFailed) {
    return {
      name: target.name,
      attributes: {
        kind: 'network',
        page: target.page,
        status: '0',
      },
    };
  }

  const httpStatus = input.httpStatus;
  if (httpStatus == null || httpStatus === 202) {
    return null;
  }

  const errorCode = typeof input.errorCode === 'string' ? input.errorCode : '';
  /** @type {WaitlistFaroKind} */
  let kind = 'server';
  if (httpStatus === 429) {
    kind = 'rate_limit';
  } else if (httpStatus === 400 || httpStatus === 413) {
    kind = 'validation';
  } else if (httpStatus === 403 && errorCode === 'turnstile_failed') {
    kind = 'turnstile';
  }

  return {
    name: target.name,
    attributes: {
      kind,
      page: target.page,
      status: String(httpStatus),
    },
  };
}

/** @type {unknown} */
let faroInstance = null;
/** @type {Promise<unknown> | null} */
let faroInitPromise = null;

export function resetFaroForTests() {
  faroInstance = null;
  faroInitPromise = null;
}

/**
 * @param {Record<string, unknown>} [deps]
 * @returns {Promise<unknown>}
 */
async function getFaro(deps = {}) {
  if (faroInstance) return faroInstance;
  if (faroInitPromise) return faroInitPromise;

  faroInitPromise = (async () => {
    const url = Object.hasOwn(deps, 'collectorUrl')
      ? String(deps.collectorUrl ?? '').trim()
      : resolveFaroCollectorUrl(
          /** @type {Record<string, unknown> | undefined} */ (deps.env),
        );
    if (!url) return null;

    const environment =
      typeof deps.environment === 'string'
        ? deps.environment
        : resolveFaroEnvironment(
            /** @type {Record<string, unknown> | undefined} */ (deps.env),
          );
    const appName =
      typeof deps.appName === 'string'
        ? deps.appName
        : resolveFaroAppName(/** @type {Record<string, unknown> | undefined} */ (deps.env));

    if (typeof deps.initializeFaro === 'function' && typeof deps.SessionInstrumentation === 'function') {
      const config = buildFaroInitializeConfig({
        url,
        appName,
        environment,
        SessionInstrumentation: /** @type {new () => unknown} */ (deps.SessionInstrumentation),
      });
      faroInstance = /** @type {(config: unknown) => unknown} */ (deps.initializeFaro)(config);
      return faroInstance;
    }

    if (typeof window === 'undefined') return null;

    // Import SessionInstrumentation + FetchTransport only. The web-sdk
    // browser initialize helper always pulls default web instrumentations
    // (tracing, vitals, console, replay) into the waitlist chunk.
    const [{ initializeFaro }, { SessionInstrumentation }, { FetchTransport }, { createPageMeta }] =
      await Promise.all([
        import('@grafana/faro-core'),
        import('@grafana/faro-web-sdk/dist/esm/instrumentations/session/instrumentation.js'),
        import('@grafana/faro-web-sdk/dist/esm/transports/fetch/transport.js'),
        import('@grafana/faro-web-sdk/dist/esm/metas/page/meta.js'),
      ]);
    const config = buildFaroInitializeConfig({
      url,
      appName,
      environment,
      SessionInstrumentation,
    });
    faroInstance = initializeFaro({
      app: config.app,
      beforeSend: config.beforeSend,
      dedupe: false,
      globalObjectKey: 'faro',
      instrumentations: config.instrumentations,
      internalLoggerLevel: 1,
      isolate: true,
      metas: [createPageMeta()],
      parseStacktrace: () => ({ frames: [] }),
      paused: false,
      preventGlobalExposure: true,
      transports: [new FetchTransport({ url: config.url })],
      unpatchedConsole: console,
      sessionTracking: config.sessionTracking,
    });
    return faroInstance;
  })().catch(() => null);

  return faroInitPromise;
}

/**
 * @param {Record<string, unknown>} attributes
 * @param {Record<string, unknown> & { eventName?: string }} [deps]
 */
export async function reportWaitlistSubmitFailed(attributes, deps = {}) {
  try {
    const faro = await getFaro(deps);
    const api = faro && typeof faro === 'object' ? /** @type {{ api?: { pushEvent?: Function } }} */ (faro).api : null;
    if (typeof api?.pushEvent !== 'function') return;
    const name =
      typeof deps.eventName === 'string' && deps.eventName
        ? deps.eventName
        : attributes.page === CONTACT_FARO_PAGE
          ? CONTACT_SUBMIT_FAILED_EVENT
          : WAITLIST_SUBMIT_FAILED_EVENT;
    api.pushEvent(name, {
      kind: attributes.kind,
      page: attributes.page,
      status: String(attributes.status),
    });
  } catch {
    // Faro must never break form submit.
  }
}

/**
 * @param {Record<string, unknown>} [deps]
 * @returns {{ report: (input?: WaitlistSubmitOutcome) => Promise<void> }}
 */
export function createWaitlistFaroAttempt(deps = {}) {
  let reported = false;
  return {
    async report(input = {}) {
      if (reported) return;
      const event = waitlistFaroEventFromSubmit(input);
      if (!event) return;
      reported = true;
      await reportWaitlistSubmitFailed(event.attributes, {
        ...deps,
        eventName: event.name,
      });
    },
  };
}
