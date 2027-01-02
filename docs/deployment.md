# GitHub Pages deployment

The production site is built from `main` by `.github/workflows/pages.yml` and
published from the root of the `gh-pages` branch to
[https://www.singletonsd.com](https://www.singletonsd.com).

Pull requests are built and tested by `.github/workflows/ci.yml` and are never
deployed. A preview on `www.singletonsd.com` would share its origin with
production `/admin`, so its scripts could read a signed-in editor's GitHub login
(marketing#44). To look at a pull request, run it locally (see
[Local checks](#local-checks)).

The CI build uses a Turnstile test key and a leads URL that does not exist, so
its forms can't create a real lead. It has no secrets and no write access.

`pages.yml` deploys only from `refs/heads/main` (`workflow_dispatch` from
another ref is ignored), one run at a time. Each deploy removes everything on
`gh-pages` that is not in the build.

This follows the house pattern in
[`poc-inkads-marketing`](https://github.com/singleton-sd/poc-inkads-marketing)
(`pages.yml`, custom-domain `CNAME`), without its pull request previews.
Visual-review / PostKit OIDC jobs from that repo are not copied here: this site
has no visual-comparison suite. Contact and waitlist forms POST from the browser
to `https://api.singletonsd.com/v1/leads`.

## One-time GitHub Pages configuration

Do this in the GitHub UI. **Do not change repo settings from an agent.**

1. **Settings → Actions → General → Workflow permissions**: select **Read and
   write permissions** (and allow GitHub Actions to create/approve pull
   requests if that toggle is shown). The workflows also declare their
   narrower `permissions:` blocks.
2. **Settings → Pages**:
   - Source: **Deploy from a branch**
   - Branch: `gh-pages` / `/ (root)`
   - Custom domain: `www.singletonsd.com`
3. After the first successful `pages.yml` run, confirm a `CNAME` file at the
   root of `gh-pages` containing `www.singletonsd.com`. Production builds copy
   `apps/marketing/public/CNAME` into `dist`.
4. GitHub provisions the TLS certificate after DNS resolves (step below).
   Enable **Enforce HTTPS** only after the certificate is available.

Production `base` is `/` (not `/marketing/`) — do not treat this as a
project-pages site at `singleton-sd.github.io/marketing/`.

## AWS Route 53 records

DNS stays in the public `singletonsd.com` hosted zone (Route 53). **Do not
change DNS from an agent.** The infrastructure owner applies:

| Name | Type | Value | TTL |
| --- | --- | --- | --- |
| `www.singletonsd.com` | `CNAME` | `singleton-sd.github.io` | `300` |
| `singletonsd.com` (apex) | `A` | `185.199.108.153` | `300` |
| `singletonsd.com` (apex) | `A` | `185.199.109.153` | `300` |
| `singletonsd.com` (apex) | `A` | `185.199.110.153` | `300` |
| `singletonsd.com` (apex) | `A` | `185.199.111.153` | `300` |
| `singletonsd.com` (apex) | `AAAA` | `2606:50c0:8000::153` | `300` |
| `singletonsd.com` (apex) | `AAAA` | `2606:50c0:8001::153` | `300` |
| `singletonsd.com` (apex) | `AAAA` | `2606:50c0:8002::153` | `300` |
| `singletonsd.com` (apex) | `AAAA` | `2606:50c0:8003::153` | `300` |

GitHub Pages IPs are documented at
[Managing a custom domain for your GitHub Pages site](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site#configuring-an-apex-domain).
Re-check that page if GitHub publishes new addresses.

Replace the current `www` target (Azure SWA / leftover CloudFront) and any
apex CloudFront / ALIAS records as part of this cutover. Do not point `www`
at the apex name.

With `CNAME` `www.singletonsd.com`, GitHub serves the site at **www** and
redirects the apex to www once both record sets exist.

## Cutover order

1. Merge this change to `main` so `pages.yml` exists. Azure SWA
   workflows are removed here; the last SWA upload keeps serving until DNS
   moves.
2. Set the GitHub Pages repo options above (branch `gh-pages`, custom domain
   `www.singletonsd.com`, Actions read/write).
3. Confirm a green **Deploy production GitHub Pages** run on `main`.
4. Apply the Route 53 records (infrastructure owner).
5. Wait for GitHub’s custom-domain TLS certificate, then enable **Enforce
   HTTPS**.
6. Verify:

   ```sh
   dig +short www.singletonsd.com CNAME
   dig +short singletonsd.com A
   curl --fail --head https://www.singletonsd.com/
   curl --fail --head https://singletonsd.com/
   ```

   Expected: `www` CNAME is `singleton-sd.github.io.`; apex A/AAAA match the
   GitHub Pages IPs; HTTPS 200 on www; apex redirects to www.
7. **Last:** delete Azure SWA `ssd-mkt-prod-ae` in `rg-ssd-marketing` (and the
   Key Vault secret `swa-marketing-deployment-token` if unused). Do **not**
   delete `rg-ssd-global` / `ssd-global-kv-prod-ae` (managed in
   [singleton-sd/infra](https://github.com/singleton-sd/infra) at
   `azure/global-kv/global.bicep`), or the CMS auth gateway at
   `api.singletonsd.com`. **Do not delete Azure resources from an agent.**

## SWA behaviours vs GitHub Pages

| SWA (`staticwebapp.config.json`) | Pages equivalent |
| --- | --- |
| `/admin` → `/admin/` 301 | Directory index plus a trailing-slash bounce in `admin/index.html` |
| `404` rewrite → `/404.html` | Astro `src/pages/404.astro` → `404.html` at the site root (GitHub Pages default) |
| `trailingSlash: always` | Unchanged; GitHub Pages serves `about/index.html` at `/about/` |
| Custom response headers | **Not available.** GitHub Pages cannot set CSP/HSTS via a repo config file. The previous SWA config did not set any. |
| Unique SWA preview hostnames | **Not replicated.** Pull requests are not deployed. |

`apps/marketing/public/.nojekyll` is required so GitHub’s Jekyll step does not
ignore Astro’s `_astro/` asset folder.

## Contact and waitlist forms

The static site POSTs JSON from the browser to
`https://api.singletonsd.com/v1/leads` (ADR-001). There is no server in this
repo and no PostKit / CRM call on the form path.

GitHub Pages is the host:

- Custom domain / CNAME: `www.singletonsd.com` (`apps/marketing/public/CNAME`)
- Pages source: `gh-pages` `/`
- HTTPS enforced; certificate names `www.singletonsd.com` and `singletonsd.com`
- Astro `site`: `https://www.singletonsd.com`

The gateway allowlist for this site is `https://www.singletonsd.com` and
`https://singletonsd.com`. `sourceSite` is set from `location.origin` so it
matches Origin.

Bake the public Turnstile site key at build time with
`PUBLIC_TURNSTILE_SITE_KEY` (GitHub Actions variable, not a secret). Optional
`PUBLIC_LEADS_API_URL` overrides the default gateway URL. Never put the
Turnstile secret in this repo.

Visit counts go to Umami (`analytics.singletonsd.com`) through
`@singleton-sd/analytics-kit`. The public website ID is
`DEFAULT_UMAMI_WEBSITE_ID` in `apps/marketing/src/lib/analytics.mjs`.
`PUBLIC_UMAMI_WEBSITE_ID` overrides it for a build, and `off` turns the counts
off. Umami counts only on `www.singletonsd.com` and `singletonsd.com`. Events:

| Event | When |
| --- | --- |
| `discovery_call_clicked` | a link to the booking calendar is opened |
| `contact_submitted` | a contact message was sent |
| `waitlist_signup` | a waitlist sign-up was sent; `product` says for what |

The first touch (UTM fields, first page, referrer) stays in the browser for 90
days and goes with each form to `/v1/leads`. Umami doesn't get it. Update the
privacy page before you add an event or a field. A bot that fills the hidden field
doesn't count.

## Local checks

```sh
pnpm install
pnpm --filter @singleton-sd/marketing run test
pnpm --filter @singleton-sd/marketing run build
node scripts/check-pages-asset-paths.mjs apps/marketing/dist /
pnpm --filter @singleton-sd/marketing run preview # http://localhost:4321
```
