# PR pipelines — marketing

| Workflow | Trigger | Purpose |
| --- | --- | --- |
| `pages.yml` | push `main` | Production GitHub Pages publish (`gh-pages` root, keep `pr-preview/`) |
| `preview.yml` | pull_request | Read-only build with `PREVIEW_BASE_PATH=/pr-preview/pr-<n>/`, then publish to `gh-pages` + sticky comment |
| `release.yml` | push `main` | Path-aware package bump: `prepare` (no credentials) commits and tags locally, `push` (no repo code) verifies and pushes as the singleton-release GitHub App, `dispatch` starts `pages.yml` |

Decap GitHub OAuth is served by the API gateway
(`https://api.singletonsd.com/v1/cms-auth`), not this repository.

Production `gh-pages` pushes mint the singleton-release GitHub App token
(`vars.RELEASE_APP_ID` + `secrets.RELEASE_APP_PRIVATE_KEY`) in a deploy job
that does not run install/build, with no `GITHUB_TOKEN` fallback. PR preview
publish/cleanup jobs push with a job-scoped `GITHUB_TOKEN` (`contents: write`
on those jobs only; a pull_request run cannot use the main-only release
credential, singleton-sd/.github#110). Sticky PR comments use `GITHUB_TOKEN`.

Releases use the same App to push version bumps and tags, minted with
`singleton-sd/.github/actions/release-app-token@v1` (Key Vault over main-only
OIDC) in a `push` job that runs no repo code; the bump commit and tag are made
by a read-only `prepare` job and checked before the token is minted (see the
README's Releases section). There is no `GITHUB_TOKEN` or PAT fallback for
that push. The `dispatch` job's own `GITHUB_TOKEN` (`actions: write`) starts
`pages.yml`.

See [`deployment.md`](./deployment.md) for repo settings, DNS, and cutover order.
