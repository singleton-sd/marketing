---
title: Privacy Policy
description: Privacy Policy for singletonsd.com and the Singleton Social Publisher app
updated: '6 December 2026'
---

<p class="callout">
This policy covers the Singleton SD website and the Singleton Social Publisher
app described below. It is written in plain language and may be replaced with
counsel-approved terms later.
</p>

## Who we are

Singleton Software Development ("Singleton SD", "we", "our", or "us") is operated
by Singleton Software Pty Ltd as trustee for the Singleton Trust
(ABN 80 117 420 830), Melbourne, Victoria, Australia.

This policy explains what information we may collect and how we handle it when
you:

- visit the public website at [singletonsd.com](https://singletonsd.com)
  (the "Site"), send a contact or waitlist form, or book a discovery call; or
- connect a social media account to, or have content published through, the
  **Singleton Social Publisher** app (the "App").

## The Singleton Social Publisher app

The App is an internal publishing tool we use with our self-hosted Postiz
instance at `admin.content.singletonsd.com` to schedule and publish content to
social media accounts that Singleton SD owns or manages, for Singleton SD
products. It is not a consumer service and is only used by authorised
operators for accounts we own or manage.

### Information the App processes

- **Connected account identifiers**: the social media account IDs, Page IDs,
  usernames, and profile details of the accounts connected for publishing.
- **OAuth access tokens**: tokens issued by each platform when an account is
  connected. Tokens are stored in Azure Key Vault or our Bitwarden vault and
  are used only to publish and manage content on the connected accounts.
- **Content queued for publishing**: text, images, video, captions, scheduled
  times, and destination accounts for posts prepared for Singleton SD
  products.
- **Publish logs**: records of what was published, to which account, at what
  time, and the platform post IDs returned.
- **Platform analytics**: basic performance information the platforms return
  about published content (for example views and interactions).

### How we use App information

- Publish and schedule content to the connected accounts
- Verify that content published correctly and keep an audit log
- Measure how published content performs
- Keep the App secure and comply with platform terms and legal obligations

### Sharing

We disclose information to the social platforms (Meta/Facebook/Instagram,
Google/YouTube, LinkedIn, TikTok, and X) only as needed to connect accounts
and publish content through their official APIs. We do not sell personal
information, and we do not use App information for advertising profiles.

### Retention

OAuth tokens are kept only while an account stays connected; they are revoked
or deleted when the account is disconnected or on request. Queued content and
publish logs are kept only as long as needed to operate the App and evidence
what was published, then deleted or anonymised.

### Security

Tokens and app secrets are stored in Azure Key Vault or our Bitwarden vault,
never in source code or chat. Access is limited to authorised operators and
agents acting for Singleton SD.

### Data deletion

To request deletion of App data, or to disconnect an account:

- email [agent@singletonsd.com](mailto:agent@singletonsd.com) identifying the
  account; or
- disconnect the account in Postiz, and remove the App in the platform's own
  settings (for example Meta's Apps and Websites settings).

On request we revoke the account's tokens and delete its queued content and
identifiers from the App, subject to any records we must keep by law.

## Information we collect on the Site

- **Contact and waitlist details** you submit on the Site: name, email,
  optional company, phone, message, product or feature for waitlists, and
  whether you opt in to product updates. We also store that you consented to
  this notice (version `ssd-privacy-v1`).
- **Contact details** you share when you email us or book a calendar
  appointment (for example name, email, and meeting notes).
- **Technical data** such as IP address, browser type, and basic request logs
  from hosting providers (GitHub Pages and related infrastructure), and
  privacy-focused website analytics (Umami) that we use to understand Site
  traffic in aggregate.
- **CMS editor accounts** for authorised editors who sign in with GitHub to
  update Site content via Decap CMS.

We do not sell personal information. A hidden honeypot field on the forms is
used only to drop automated spam; please leave it blank.

## How we use Site information

- Respond to enquiries, waitlist sign-ups, and schedule discovery calls
- Operate, secure, and improve the Site
- Send product updates only if you opt in
- Comply with legal obligations

Contact and waitlist forms POST JSON from your browser to
`https://api.singletonsd.com/v1/leads`. Cloudflare Turnstile helps us reject
bots.

## Sharing Site information

We may share information with infrastructure providers (for example GitHub,
our API gateway, and the CRM we use to follow up) solely to operate the Site
and handle enquiries. We require processors to protect data appropriately.

## Retention of Site information

We keep enquiry and operational logs only as long as needed for the purposes
above, then delete or anonymise them.

## Your rights

Under the Australian Privacy Act 1988 (Cth) you may request access to, or
correction of, personal information we hold about you, and you may complain
about how we handle it. Contact us first and we will respond within a
reasonable time. If you are not satisfied with our response, you may complain
to the Office of the Australian Information Commissioner (OAIC).

You can also decline marketing updates; the marketing checkbox is off by
default.

## Changes

We may update this policy from time to time. The current version is the one
published on this page, with its effective date shown above.

## Contact

Privacy questions and data requests:
[agent@singletonsd.com](mailto:agent@singletonsd.com) for the App, or
[support@singletonsd.com](mailto:support@singletonsd.com) for the Site.

Singleton Software Pty Ltd as trustee for the Singleton Trust
(ABN 80 117 420 830) · Melbourne, Victoria, Australia ·
[singletonsd.com](https://singletonsd.com)
