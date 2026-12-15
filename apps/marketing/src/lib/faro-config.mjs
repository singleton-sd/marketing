/**
 * Site adapter for Grafana Faro failure reporting via analytics-kit.
 * Collector URL identifies the public Faro app and is not a secret.
 * This module contains no Faro SDK code.
 */

import { configureFaroReporting } from '@singleton-sd/analytics-kit';

export const DEFAULT_FARO_COLLECTOR_URL =
  'https://faro-collector-prod-au-southeast-1.grafana.net/collect/13ce93700c0f307fc898502f318bb2d3';

export const DEFAULT_FARO_APP_NAME = 'singletonsd-marketing-waitlist';

export const WAITLIST_FARO_PAGE = 'company-waitlist';

export const CONTACT_FARO_PAGE = 'company-contact';

export const FARO_PRODUCTION_HOSTNAMES = Object.freeze([
  'www.singletonsd.com',
  'singletonsd.com',
]);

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
 * @returns {boolean}
 */
export function isFaroProductionBuild(env = readImportMetaEnv()) {
  if (env.MODE === 'test' || env.NODE_ENV === 'test' || env.DEV === true) {
    return false;
  }
  return env.PROD === true;
}

/**
 * @param {'contact' | 'waitlist'} formType
 * @returns {typeof WAITLIST_FARO_PAGE | typeof CONTACT_FARO_PAGE}
 */
export function faroPageForFormType(formType) {
  switch (formType) {
    case 'waitlist':
      return WAITLIST_FARO_PAGE;
    case 'contact':
      return CONTACT_FARO_PAGE;
    default: {
      const exhaustive = /** @type {never} */ (formType);
      throw new Error(`unhandled form type: ${exhaustive}`);
    }
  }
}

/**
 * @param {Record<string, unknown>} [env]
 */
export function configureCompanyFaroReporting(env = readImportMetaEnv()) {
  configureFaroReporting({
    collectorUrl: resolveFaroCollectorUrl(env),
    appName: resolveFaroAppName(env),
    productionHostnames: FARO_PRODUCTION_HOSTNAMES,
    isProductionBuild: isFaroProductionBuild(env),
  });
}

configureCompanyFaroReporting();
