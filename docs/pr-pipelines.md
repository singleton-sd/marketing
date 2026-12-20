# PR pipelines — marketing

| Workflow | Trigger | Purpose |
| --- | --- | --- |
| `pages.yml` | push `main` | Production GitHub Pages publish (`gh-pages` root, keep `pr-preview/`) |
| `preview.yml` | pull_request | Read-only build with `PREVIEW_BASE_PATH=/pr-preview/pr-<n>/`, then publish to `gh-pages` + sticky comment |
| `release.yml` | push `main` | Path-aware package bump via singleton-release GitHub App; dispatches `pages.yml` after the release commit |

Decap GitHub OAuth is served by the API gateway
(`https://api.singletonsd.com/v1/cms-auth`), not this repository.

Production `gh-pages` pushes mint the singleton-release GitHub App token
(`vars.RELEASE_APP_ID` + `secrets.RELEASE_APP_PRIVATE_KEY`) in a deploy job
that does not run install/build, with no `GITHUB_TOKEN` fallback. PR preview
publish/cleanup jobs push with a job-scoped `GITHUB_TOKEN` (`contents: write`
on those jobs only; a pull_request run cannot use the main-only release
credential, singleton-sd/.github#110). Sticky PR comments use `GITHUB_TOKEN`.

Releases use the same App (`vars.RELEASE_APP_ID` +
`secrets.RELEASE_APP_PRIVATE_KEY`) to commit version bumps and tags. The
workflow fails closed if either is missing and never falls back to
`GITHUB_TOKEN` or a PAT.

See [`deployment.md`](./deployment.md) for repo settings, DNS, and cutover order.
