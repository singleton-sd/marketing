# Singleton SD — Company Marketing

Public landing site for **Singleton Software Development** at [singletonsd.com](https://singletonsd.com).

## Stack

- Astro SSG + Tailwind + `@singleton-sd/tokens` (GitLab npm, `--ssd-*`)
- Sveltia CMS at `/admin` (GitHub backend)
- GitHub Pages at `www.singletonsd.com` (PR previews at `/pr-preview/pr-<n>/`)
- CMS GitHub OAuth via API gateway `https://api.singletonsd.com` (`v1/cms-auth`)

## Quick start

```sh
pnpm install
pnpm dev
```

See [SETUP.md](SETUP.md), [docs/deployment.md](docs/deployment.md), and [AGENTS.md](AGENTS.md).

## Releases

Releases are committed to `main` by the **singleton-release** GitHub App, which
Pato adds to the main branch ruleset bypass list. The workflow never uses a
PAT and never falls back to `GITHUB_TOKEN` for the push.

On each merge to `main` (unless the head commit is itself a release —
`chore(release)` or `[skip ci]`), `.github/workflows/release.yml` runs three
jobs, so the App key never shares a job with repo or dependency code
(singleton-sd/.github#110, #118):

1. `prepare` (read-only, no secrets, no `id-token`): `pnpm install`, then
   `node scripts/release-changed.mjs --prepare`. That bumps `@singleton-sd/*`
   `package.json` versions from conventional commits, updates `CHANGELOG.md`,
   `apps/marketing/CHANGELOG.md` and `apps/marketing/src/data/changelog.json`,
   commits `chore(release): vX.Y.Z [skip ci]` and tags `@scope/name@version`
   locally, and uploads them as a git bundle with the GitHub Release notes.
2. `push` (runs no repo code): checks the bundle with bash, git and jq (one
   bot commit on this run's `main` commit, the exact message, an annotated bot
   tag, only the version and changelog files changed, changelogs only gaining
   entries). It then mints the App token with
   `singleton-sd/.github/actions/release-app-token@v1` (key from Azure Key
   Vault over main-only OIDC; `secrets.RELEASE_APP_PRIVATE_KEY` only while all
   four Azure variables are empty), pushes main and the tags in one atomic
   push and creates the GitHub Release.
3. `dispatch` (runs no repo code): the job `GITHUB_TOKEN` (`actions: write`)
   dispatches `pages.yml` so production rebuilds from the committed version
   and changelog (`[skip ci]` skips the push-triggered Pages run).

If `main` moves during a run the atomic push is rejected and the queued run
releases the newer commit.
If `push` fails after the push landed (for example while creating a GitHub
Release), use "Re-run failed jobs": `push` sees the planned tags already on
the release commit on `main` and only creates the missing GitHub Releases.

```sh
pnpm release          # dry-run the next bump and notes
pnpm release:ci       # manual only — bump, commit, tag, push, GitHub Release
pnpm release:test     # release script and release.yml push-check tests
```
