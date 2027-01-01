# Changelog

Release history for **@singleton-sd/marketing**, generated from conventional commits by the release workflow.

## 0.10.3 — 2027-01-01

### Fixed

- link each session to the one before

  The test now checks three words only, so an edit in the CMS is less likely to stop the deploy.

## 0.10.2 — 2026-12-27

### Fixed

- Stop losing real form submissions

  Real contact and waitlist messages no longer get dropped or stuck.

## 0.10.1 — 2026-12-27

### Fixed

- Check typed CMS slugs too

  The CMS lets editors type a page address, which skipped the title rule.

- Guard CMS page paths and button links

  Page buttons can link to other pages on this site.

## 0.10.0 — 2026-12-27

### New

- Replace Decap CMS with Sveltia CMS

  Claude-Session: https://claude.ai/code/session_018uywd1nYjkN3CYGCERDYnr

### Fixed

- Check the files the CMS loads later

  Claude-Session: https://claude.ai/code/session_018uywd1nYjkN3CYGCERDYnr

- Tell editors which line breaks show

  Claude-Session: https://claude.ai/code/session_018uywd1nYjkN3CYGCERDYnr

- Say what a blank CMS field does

  Claude-Session: https://claude.ai/code/session_018uywd1nYjkN3CYGCERDYnr

## 0.9.0 — 2026-12-15

### New

- company form Faro via analytics-kit

  Report waitlist and contact submit failures through

## 0.8.0 — 2026-12-13

### New

- adopt tokens 1.8.0 and webfonts

  Pin @singleton-sd/tokens to 1.8.0 after confirming it in the

- default marketing to dark

  Server-render data-theme="dark" so first paint is dark.

- wire forms to /v1/leads

  ClickUp AI-106. Browser POST JSON to api.singletonsd.com/v1/leads

### Fixed

- Address CodeRabbit review nits

  Pin first-party Pages actions, re-check PR state before

- AA footer inverse hover

  hover:text-link-hover on bg-inverse fails AA (1.29:1 dark,

- emit control-border utility

  Move the control colour onto theme.extend.borderColor so

- tighten dark-theme smoke check

  Inspect data-theme on the document <html> tag so comments and

- restore App-pushed release bumps

  Releases commit version and CHANGELOG to main as the

- confirm GitHub Release on tag retry

  If the tag is already on HEAD, complete or confirm the GitHub

- tag-only releases without pushing main

  The CodeRabbit ruleset rejects direct pushes to main (GH013).

- use 503-specific retry copy

  Keep "Too many requests" for 429. 503 with Retry-After now

- polish Turnstile and Retry-After

  Clear failed/expired bot-check wording after a 403

- gate submit and allow newlines

  Disable submit until Turnstile succeeds so a no-JS GET cannot

## 0.7.1 — 2026-11-11

### Fixed

- align CMS auth docs and backend test

  Point pipeline docs at the API gateway. Assert

- point Decap CMS auth at API gateway

  Point Decap GitHub backend at api.singletonsd.com

## 0.7.0 — 2026-11-10

### New

- Host marketing site on GitHub Pages

  Replace Azure Static Web Apps deploy with GitHub Pages

### Fixed

- Harden Pages preview and base paths

  Split preview into read-only build vs write publish.

## 0.6.0 — 2026-08-22

### New

- point Decap at cms-oauth-kit

  Point Decap /admin at shared cms-oauth-kit

## 0.5.0 — 2026-08-19

### New

- Add marketing token build smoke

  Fail CI when Astro dist still uses --fg-* vars

### Fixed

- Tighten cssHasLegacyFgVars regex and surface listFiles errors

## 0.4.1 — 2026-08-14

### Fixed

- consume tokens from npm

  The CDN --fg/--colors contract broke. Point Tailwind at

## 0.4.0 — 2026-08-10

### New

- Add company logo to site and Decap admin

  Replace text brand marks with CDN circle logos on the

## 0.3.0 — 2026-08-10

### New

- MKT-14/15 SEO baseline and CMS marketing pages

  Wire www canonical host, CDN favicons/OG, sitemap, and

## 0.2.0 — 2026-08-10

### New

- MKT-12/13 Path-aware release, admin UI, Whats new

  Match poc-plattform-kit: path-aware package bumps, date CHANGELOG,

- add company marketing landing site

  Astro + Decap extract from poc, Singleton SD content,
