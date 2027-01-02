/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly PUBLIC_LEADS_API_URL?: string;
  readonly PUBLIC_TURNSTILE_SITE_KEY?: string;
  /** Public Umami website ID. `off` turns visit counts off for a build. */
  readonly PUBLIC_UMAMI_WEBSITE_ID?: string;
  /** Public Faro collector URL (identifies the app; not a secret). */
  readonly PUBLIC_FARO_COLLECTOR_URL?: string;
  /** Public Faro app name override (not a secret). */
  readonly PUBLIC_FARO_APP_NAME?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
