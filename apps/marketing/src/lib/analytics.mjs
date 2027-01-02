/**
 * Visit counts (Umami) and conversion events through analytics-kit.
 * No Umami or other provider call belongs in a page or component.
 */

import { capture, initAnalytics, trackEvent } from '@singleton-sd/analytics-kit';

/**
 * Website ID of "Singleton SD marketing" in Umami. Public, not a secret.
 * Empty means that no visits are counted.
 */
export const DEFAULT_UMAMI_WEBSITE_ID = '0008d6fd-0a1d-4d25-aafc-91a1928b130f';

/** Umami counts only on these hostnames, so a local build stays quiet. */
export const UMAMI_DOMAINS = 'www.singletonsd.com,singletonsd.com';

/** Links that start with this open the booking calendar. */
export const BOOKING_URL_PREFIX = 'https://calendar.app.google/';

export const DISCOVERY_CALL_EVENT = 'discovery_call_clicked';
export const CONTACT_EVENT = 'contact_submitted';
/** Same name as on leasemate.singletonsd.com, so the sites can be compared. */
export const WAITLIST_EVENT = 'waitlist_signup';

/**
 * `PUBLIC_UMAMI_WEBSITE_ID=off` turns visit counts off for a build.
 *
 * @param {{ PUBLIC_UMAMI_WEBSITE_ID?: string; BASE_URL?: string }} env
 * @returns {string}
 */
export function resolveUmamiWebsiteId(env) {
  if ((env.BASE_URL || '/') !== '/') return '';
  const fromEnv = (env.PUBLIC_UMAMI_WEBSITE_ID ?? '').trim();
  if (fromEnv === 'off') return '';
  return fromEnv || DEFAULT_UMAMI_WEBSITE_ID;
}

/**
 * Starts the visit counts and stores the first touch of this browser.
 *
 * @param {{ PUBLIC_UMAMI_WEBSITE_ID?: string; BASE_URL?: string }} env
 */
export function startAnalytics(env) {
  initAnalytics({ websiteId: resolveUmamiWebsiteId(env), domains: UMAMI_DOMAINS });
  capture();
}

/**
 * @param {unknown} target
 * @returns {boolean}
 */
export function isBookingLink(target) {
  const link = /** @type {{ closest?: (selector: string) => unknown } | null} */ (target);
  return Boolean(link?.closest?.(`a[href^="${BOOKING_URL_PREFIX}"]`));
}

export function trackDiscoveryCall() {
  trackEvent(DISCOVERY_CALL_EVENT);
}

/**
 * Only the form and, for a waitlist, the product. Never what somebody typed.
 *
 * @param {'contact' | 'waitlist'} formType
 * @param {unknown} product
 */
export function trackLeadSent(formType, product) {
  if (formType === 'contact') {
    trackEvent(CONTACT_EVENT);
    return;
  }
  trackEvent(WAITLIST_EVENT, { product: String(product) });
}
