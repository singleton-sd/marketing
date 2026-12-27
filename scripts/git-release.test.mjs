import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  MARKETING_WATCH_PATHS,
  deriveIncrement,
  formatGitHubReleaseNotes,
  formatReleaseCommitMessage,
  isReleaseCommitMessage,
  parseReleaseTag,
  planRelease,
  pushCommitToMain,
  selectRetryTargets,
  shouldConfirmExistingPublication,
  shouldRetryPublication,
  tagNameFor,
  tagPushArgs,
  versionsFromTags,
} from './git-release.mjs';

const here = dirname(fileURLToPath(import.meta.url));

test('MARKETING_WATCH_PATHS excludes the migrated global Key Vault', () => {
  assert.ok(MARKETING_WATCH_PATHS.includes('apps/marketing'));
  assert.ok(MARKETING_WATCH_PATHS.includes('infra/marketing.bicep'));
  assert.ok(!MARKETING_WATCH_PATHS.includes('infra/global.bicep'));
});

test('parseReleaseTag accepts package tags only', () => {
  assert.deepEqual(parseReleaseTag('@singleton-sd/marketing@0.7.1'), {
    tag: '@singleton-sd/marketing@0.7.1',
    version: '0.7.1',
  });
  assert.equal(parseReleaseTag('v0.8.0'), null);
  assert.equal(parseReleaseTag('@singleton-sd/marketing-oauth@0.2.0'), null);
  assert.equal(parseReleaseTag('main'), null);
});

test('versionsFromTags selects and semantically orders tags for one product', () => {
  assert.deepEqual(
    versionsFromTags('@singleton-sd/marketing', [
      '@singleton-sd/marketing-oauth@9.0.0',
      '@singleton-sd/marketing@0.10.0',
      '@singleton-sd/marketing@0.2.0',
      'v0.8.0',
    ]),
    [
      { tag: '@singleton-sd/marketing@0.2.0', version: '0.2.0' },
      { tag: '@singleton-sd/marketing@0.10.0', version: '0.10.0' },
    ],
  );
});

test('isReleaseCommitMessage matches chore(release) and a [skip ci] subject trailer', () => {
  assert.equal(isReleaseCommitMessage('chore(release): v0.8.0 [skip ci]'), true);
  assert.equal(isReleaseCommitMessage('chore(release): package versions\n\n- @singleton-sd/marketing@0.8.0'), true);
  assert.equal(isReleaseCommitMessage('feat: MKT-12 Add something [skip ci]'), true);
  assert.equal(isReleaseCommitMessage('feat: Add something [skip ci] (#12)'), true);
  assert.equal(isReleaseCommitMessage('chore: Release package versions'), true);
  assert.equal(isReleaseCommitMessage('feat: MKT-12 Add intake'), false);
  assert.equal(isReleaseCommitMessage('feat: Explain [skip ci] in the docs'), false);
  assert.equal(isReleaseCommitMessage('feat: Add intake\n\nThe bot uses [skip ci].'), false);
});

test('formatReleaseCommitMessage uses chore(release) and [skip ci]', () => {
  assert.equal(
    formatReleaseCommitMessage([
      { name: '@singleton-sd/marketing', next: '0.8.0', tag: '@singleton-sd/marketing@0.8.0' },
    ]),
    'chore(release): v0.8.0 [skip ci]\n\n- @singleton-sd/marketing@0.8.0\n',
  );
  assert.equal(
    formatReleaseCommitMessage([
      { name: '@singleton-sd/marketing', next: '0.8.0', tag: '@singleton-sd/marketing@0.8.0' },
      { name: '@singleton-sd/other', next: '1.0.0', tag: '@singleton-sd/other@1.0.0' },
    ]),
    'chore(release): package versions [skip ci]\n\n- @singleton-sd/marketing@0.8.0\n- @singleton-sd/other@1.0.0\n',
  );
});

test('deriveIncrement skips release commits and ranks conventional types', () => {
  assert.equal(deriveIncrement(['chore: Release package versions', 'docs: Update README']), null);
  assert.equal(deriveIncrement(['chore(release): v0.8.0 [skip ci]', 'docs: Update README']), null);
  assert.equal(deriveIncrement(['fix: Patch form labels', 'feat: Add intake']), 'minor');
  assert.equal(deriveIncrement(['fix: Patch form labels']), 'patch');
  assert.equal(deriveIncrement(['feat!: Replace routing']), 'major');
});

test('deriveIncrement treats a breaking ! on any conventional type as major', () => {
  assert.equal(deriveIncrement(['chore!: Remove the old configuration']), 'major');
  assert.equal(deriveIncrement(['docs!: Rewrite auth']), 'major');
  assert.equal(deriveIncrement(['chore: tidy', 'feat: Add intake']), 'minor');
  assert.equal(
    deriveIncrement(['docs: Explain install\n\nBREAKING CHANGE: Clients must use /v2.']),
    'major',
  );
});

test('deriveIncrement classifies from the subject, not the body', () => {
  assert.equal(deriveIncrement(['fix: Correct help text\n\nfeat: Add intake']), 'patch');
  assert.equal(deriveIncrement(['docs: Explain install\n\nfeat: Add intake']), null);
});

test('deriveIncrement still counts a feat whose body mentions [skip ci]', () => {
  assert.equal(
    deriveIncrement(['fix: Patch labels', 'feat: Add intake\n\nRelease commits carry [skip ci].']),
    'minor',
  );
});

test('shouldConfirmExistingPublication is a retry when the latest tag is HEAD', () => {
  const last = { tag: '@singleton-sd/marketing@0.8.0', version: '0.8.0' };
  const sha = 'abc123';
  assert.equal(shouldConfirmExistingPublication(last, sha, sha), true);
  assert.equal(shouldConfirmExistingPublication(last, sha, 'def456'), false);
  assert.equal(shouldConfirmExistingPublication(null, sha, sha), false);
  assert.equal(shouldConfirmExistingPublication(last, sha, null), false);
});

test('shouldRetryPublication also retries a release commit without a GitHub Release', () => {
  const last = { tag: '@singleton-sd/marketing@0.8.0', version: '0.8.0' };
  assert.equal(
    shouldRetryPublication('chore(release): v0.8.0 [skip ci]', last, 'abc', 'def'),
    true,
  );
  assert.equal(shouldRetryPublication('feat: MKT-12 Add intake', last, 'abc', 'def'), false);
  assert.equal(shouldRetryPublication('feat: MKT-12 Add intake', last, 'abc', 'abc'), true);
});

test('selectRetryTargets recovers a tagged HEAD after GitHub Release creation fails', () => {
  const headSha = 'release-sha';
  const targets = selectRetryTargets({
    packages: [
      { name: '@singleton-sd/marketing', version: '0.8.0', path: 'apps/marketing' },
    ],
    lastFor: () => ({ tag: '@singleton-sd/marketing@0.8.0', version: '0.8.0' }),
    lastTagShaFor: () => headSha,
    headSha,
    headMessage: 'chore(release): v0.8.0 [skip ci]',
  });
  assert.deepEqual(targets, [
    {
      name: '@singleton-sd/marketing',
      version: '0.8.0',
      tag: '@singleton-sd/marketing@0.8.0',
      path: 'apps/marketing',
      sha: headSha,
    },
  ]);
});

test('selectRetryTargets skips independent packages that were not bumped', () => {
  /** @type {Record<string, { tag: string, version: string }>} */
  const last = {
    '@singleton-sd/marketing': { tag: '@singleton-sd/marketing@0.7.1', version: '0.7.1' },
    '@singleton-sd/other': { tag: '@singleton-sd/other@1.0.0', version: '1.0.0' },
  };
  /** @type {Record<string, string>} */
  const tagSha = {
    '@singleton-sd/marketing@0.7.1': 'previous-main',
    '@singleton-sd/other@1.0.0': 'previous-main',
  };
  const targets = selectRetryTargets({
    packages: [
      { name: '@singleton-sd/marketing', version: '0.8.0', path: 'apps/marketing' },
      { name: '@singleton-sd/other', version: '1.0.0', path: 'apps/other' },
    ],
    lastFor: (name) => last[name] ?? null,
    lastTagShaFor: (tag) => tagSha[tag] ?? null,
    headSha: 'release-sha',
    headMessage: 'chore(release): v0.8.0 [skip ci]',
  });
  assert.deepEqual(
    targets.map((target) => ({ tag: target.tag, sha: target.sha })),
    [{ tag: '@singleton-sd/marketing@0.8.0', sha: 'release-sha' }],
  );
});

test('selectRetryTargets skips a complete publication after HEAD moves', () => {
  const targets = selectRetryTargets({
    packages: [
      { name: '@singleton-sd/marketing', version: '0.8.0', path: 'apps/marketing' },
    ],
    lastFor: () => ({ tag: '@singleton-sd/marketing@0.8.0', version: '0.8.0' }),
    lastTagShaFor: () => 'release-sha',
    headSha: 'docs-sha',
    headMessage: 'docs: MKT-12 Update README',
    githubReleaseMissingFor: () => false,
  });
  assert.deepEqual(targets, []);
});

test('selectRetryTargets recovers a missing GitHub Release after HEAD moves', () => {
  const tagSha = 'release-sha';
  const docsHead = 'docs-sha';
  const targets = selectRetryTargets({
    packages: [
      { name: '@singleton-sd/marketing', version: '0.8.0', path: 'apps/marketing' },
    ],
    lastFor: () => ({ tag: '@singleton-sd/marketing@0.8.0', version: '0.8.0' }),
    lastTagShaFor: () => tagSha,
    headSha: docsHead,
    headMessage: 'docs: MKT-12 Update README',
    githubReleaseMissingFor: (tag) => tag === '@singleton-sd/marketing@0.8.0',
  });
  assert.deepEqual(targets, [
    {
      name: '@singleton-sd/marketing',
      version: '0.8.0',
      tag: '@singleton-sd/marketing@0.8.0',
      path: 'apps/marketing',
      sha: tagSha,
    },
  ]);
});

test('pushCommitToMain returns HEAD after a fast-forward push', () => {
  const git = (args) => {
    const key = args.join(' ');
    if (key === 'push origin HEAD:main') return '';
    if (key === 'rev-parse HEAD') return 'landed-sha';
    throw new Error(`unexpected git ${key}`);
  };
  assert.equal(pushCommitToMain(git), 'landed-sha');
});

test('pushCommitToMain fails closed when origin/main rejects the push', () => {
  /** @type {string[]} */
  const calls = [];
  const git = (args) => {
    const key = args.join(' ');
    calls.push(key);
    if (key === 'push origin HEAD:main') throw new Error('non-fast-forward');
    throw new Error(`unexpected git ${key}`);
  };

  assert.throws(() => pushCommitToMain(git), /not rebasing a planned bump/);
  assert.deepEqual(calls, ['push origin HEAD:main']);
});

test('planRelease is empty when commits are not releasable', () => {
  assert.equal(
    planRelease({
      lastVersion: '0.7.1',
      messages: ['docs: Update README', 'chore: tidy', 'test: Cover footer'],
      tags: ['@singleton-sd/marketing@0.7.1'],
    }).kind,
    'empty',
  );
});

test('planRelease bumps the package tag and never names a branch', () => {
  const planned = planRelease({
    lastVersion: '0.7.1',
    messages: ['feat: MKT-17 Add lead intake\n\nVisitors can request a callback.'],
    tags: ['@singleton-sd/marketing@0.7.1'],
  });
  assert.equal(planned.kind, 'release');
  if (planned.kind !== 'release') return;
  assert.equal(planned.tag, '@singleton-sd/marketing@0.8.0');
  assert.equal(planned.increment, 'minor');
  assert.equal(planned.version, '0.8.0');
  assert.match(planned.notes, /# v0\.8\.0/);
  assert.match(planned.notes, /Add lead intake/);
  assert.deepEqual(tagPushArgs(planned.tag), [
    'push',
    'origin',
    'refs/tags/@singleton-sd/marketing@0.8.0',
  ]);
});

test('planRelease skips already-tagged versions', () => {
  const planned = planRelease({
    lastVersion: '0.7.1',
    messages: ['feat: Add something'],
    tags: ['@singleton-sd/marketing@0.7.1', '@singleton-sd/marketing@0.8.0'],
  });
  assert.equal(planned.kind, 'release');
  if (planned.kind !== 'release') return;
  assert.equal(planned.tag, '@singleton-sd/marketing@0.9.0');
});

test('tagPushArgs refuses branches and non-package tags', () => {
  assert.throws(() => tagPushArgs('main'), /branch ref/);
  assert.throws(() => tagPushArgs('HEAD:main'), /branch ref/);
  assert.throws(() => tagPushArgs('refs/heads/main'), /branch ref/);
  assert.throws(() => tagPushArgs('v0.8.0'), /non package-version tag/);
  assert.throws(() => tagNameFor('0.0.0-development', '1.0.0'), /Unexpected package name/);
});

test('formatGitHubReleaseNotes groups client-facing changes', () => {
  const notes = formatGitHubReleaseNotes(
    '0.8.0',
    ['feat: MKT-17 Add lead intake\n\nVisitors can request a callback.', 'fix: Correct footer link'],
    'minor',
  );
  assert.match(notes, /Semantic bump: \*\*minor\*\*/);
  assert.match(notes, /## New/);
  assert.match(notes, /## Fixed/);
});

test('tag push helpers never push a branch', () => {
  const source = readFileSync(join(here, 'git-release.mjs'), 'utf8');
  const tagPushFn = source.slice(source.indexOf('export function tagPushArgs'));
  assert.doesNotMatch(tagPushFn, /HEAD:main/);
  assert.doesNotMatch(tagPushFn, /git push origin main/);
});

/**
 * A copy of the release scripts in a temporary repo with a bare origin. `gh` and
 * `pnpm` are stubs: `gh` stores each GitHub Release as a file of notes.
 * @param {import('node:test').TestContext} t
 */
function releaseRepo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'git-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const origin = join(dir, 'origin.git');
  const releases = join(dir, 'releases');
  const bin = join(dir, 'bin');
  for (const path of [releases, bin]) mkdirSync(path);
  const stubs = {
    pnpm: 'echo "[{\\"name\\":\\"@singleton-sd/marketing\\",\\"path\\":\\"$PWD/apps/marketing\\"}]"',
    gh: `f="${releases}/$(echo "$3" | tr / _)"
case "$2" in view) test -f "$f" ;; create) printf '%s\\n' "$7" > "$f" ;; esac`,
  };
  for (const [name, body] of Object.entries(stubs)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_AUTHOR_NAME: 'bot',
    GIT_AUTHOR_EMAIL: 'bot@example.com',
    GIT_COMMITTER_NAME: 'bot',
    GIT_COMMITTER_EMAIL: 'bot@example.com',
    GITHUB_OUTPUT: '',
  };
  const exec = (cwd, file, ...args) => spawnSync(file, args, { cwd, env, encoding: 'utf8' });
  const git = (cwd, ...args) => {
    const result = exec(cwd, 'git', ...args);
    assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  };
  let clones = 0;
  /** A fresh checkout, as every CI run gets. */
  const clone = () => {
    const path = join(dir, `run-${(clones += 1)}`);
    git(dir, 'clone', '-q', origin, path);
    symlinkSync(join(here, '../node_modules'), join(path, 'node_modules'));
    return path;
  };
  const commit = (cwd, message) => {
    writeFileSync(join(cwd, 'apps/marketing/page.txt'), message);
    git(cwd, 'add', 'apps');
    git(cwd, 'commit', '-q', '-m', message);
    git(cwd, 'push', '-q', 'origin', 'HEAD:main');
    return git(cwd, 'rev-parse', 'HEAD');
  };

  git(dir, 'init', '-q', '--bare', '-b', 'main', origin);
  const seed = join(dir, 'seed');
  mkdirSync(join(seed, 'apps/marketing'), { recursive: true });
  mkdirSync(join(seed, 'scripts'));
  for (const file of ['git-release.mjs', 'release-changed.mjs', 'client-changelog.mjs']) {
    cpSync(join(here, file), join(seed, 'scripts', file));
  }
  writeFileSync(join(seed, '.gitignore'), 'node_modules\n');
  writeFileSync(
    join(seed, 'apps/marketing/package.json'),
    '{\n  "name": "@singleton-sd/marketing",\n  "version": "0.9.0"\n}\n',
  );
  git(seed, 'init', '-q', '-b', 'main');
  git(seed, 'remote', 'add', 'origin', origin);
  git(seed, 'add', '.');
  const release = formatReleaseCommitMessage([
    { name: '@singleton-sd/marketing', next: '0.9.0', tag: '@singleton-sd/marketing@0.9.0' },
  ]);
  git(seed, 'commit', '-q', '-m', release);
  git(seed, 'tag', '-a', '@singleton-sd/marketing@0.9.0', '-m', 'v0.9.0');
  git(seed, 'push', '-q', '--tags', 'origin', 'main');
  writeFileSync(join(releases, '@singleton-sd_marketing@0.9.0'), '');

  return {
    dir,
    origin,
    git,
    clone,
    commit,
    run: (cwd, ...args) => exec(cwd, 'node', 'scripts/release-changed.mjs', ...args),
    tagSha: (version) =>
      exec(origin, 'git', 'rev-parse', '-q', '--verify', `@singleton-sd/marketing@${version}^{commit}`)
        .stdout.trim(),
    notes: (version) => {
      const file = join(releases, `@singleton-sd_marketing@${version}`);
      return existsSync(file) ? readFileSync(file, 'utf8') : null;
    },
  };
}

/** Release 0.10.0 with a rejected tag push, and return its commit on main. */
function failTagPush(repo) {
  repo.commit(repo.clone(), 'feat: Add search');
  const hook = join(repo.origin, 'hooks/update');
  mkdirSync(dirname(hook), { recursive: true });
  writeFileSync(hook, '#!/bin/sh\ncase "$1" in refs/tags/*) exit 1 ;; esac\n');
  chmodSync(hook, 0o755);
  assert.notEqual(repo.run(repo.clone(), '--ci').status, 0);
  rmSync(hook);
  const bump = repo.git(repo.origin, 'rev-parse', 'main');
  assert.match(repo.git(repo.origin, 'log', '-1', '--format=%s', bump), /^chore\(release\): v0\.10\.0/);
  assert.equal(repo.tagSha('0.10.0'), '');
  return bump;
}

test('a re-run tags the bump commit after the tag push failed and main moved on', (t) => {
  const repo = releaseRepo(t);
  const bump = failTagPush(repo);
  const head = repo.commit(repo.clone(), 'docs: Update README');

  const rerun = repo.run(repo.clone(), '--ci');
  assert.equal(rerun.status, 0, rerun.stderr);
  assert.equal(repo.tagSha('0.10.0'), bump);
  assert.match(repo.notes('0.10.0'), /Add search/);
  assert.equal(repo.git(repo.origin, 'rev-parse', 'main'), head, 'no second release commit');
});

test('a re-run releases later commits on top of the recovered version', (t) => {
  const repo = releaseRepo(t);
  const bump = failTagPush(repo);
  const head = repo.commit(repo.clone(), 'fix: Correct footer');

  const planned = repo.clone();
  const out = join(repo.dir, 'plan');
  const prepare = repo.run(planned, '--prepare', out);
  assert.equal(prepare.status, 0, prepare.stderr);
  const plan = JSON.parse(readFileSync(join(out, 'plan.json'), 'utf8'));
  assert.deepEqual(
    plan.targets.map(({ kind, tag, sha }) => [kind, tag, sha]),
    [
      ['confirm', '@singleton-sd/marketing@0.10.0', bump],
      ['release', '@singleton-sd/marketing@0.10.1', null],
    ],
  );
  assert.doesNotMatch(readFileSync(join(out, 'notes/0.md'), 'utf8'), /Correct footer/);

  const rerun = repo.run(repo.clone(), '--ci');
  assert.equal(rerun.status, 0, rerun.stderr);
  assert.equal(repo.tagSha('0.10.0'), bump);
  assert.equal(repo.git(repo.origin, 'rev-parse', '@singleton-sd/marketing@0.10.1~1'), head);
  assert.doesNotMatch(repo.notes('0.10.0'), /Correct footer/);
  assert.match(repo.notes('0.10.1'), /Correct footer/);
  assert.doesNotMatch(repo.notes('0.10.1'), /Add search/);
});

test('a version set outside a release commit is never tagged', (t) => {
  const repo = releaseRepo(t);
  const work = repo.clone();
  const file = join(work, 'apps/marketing/package.json');
  writeFileSync(file, readFileSync(file, 'utf8').replace('0.9.0', '0.12.0'));
  repo.commit(work, 'chore: Set the version by hand [skip ci]');
  repo.commit(work, 'docs: Tidy');

  const run = repo.run(repo.clone(), '--ci');
  assert.equal(run.status, 0, run.stderr);
  assert.equal(repo.tagSha('0.12.0'), '');
});

test('a version rolled back by hand does not block the next release', (t) => {
  const repo = releaseRepo(t);
  repo.commit(repo.clone(), 'feat: Add search');
  assert.equal(repo.run(repo.clone(), '--ci').status, 0);
  const released = repo.tagSha('0.9.0');

  const work = repo.clone();
  const file = join(work, 'apps/marketing/package.json');
  writeFileSync(file, readFileSync(file, 'utf8').replace('0.10.0', '0.9.0'));
  repo.commit(work, 'chore: Roll back version [skip ci]');
  repo.commit(work, 'fix: Correct footer');

  const out = join(repo.dir, 'plan');
  const prepare = repo.run(repo.clone(), '--prepare', out);
  assert.equal(prepare.status, 0, prepare.stderr);
  const plan = JSON.parse(readFileSync(join(out, 'plan.json'), 'utf8'));
  assert.deepEqual(plan.targets.map(({ kind, tag }) => [kind, tag]), [
    ['release', '@singleton-sd/marketing@0.10.1'],
  ]);
  assert.equal(repo.tagSha('0.9.0'), released);
});

test('a merge that restores an older version does not release it again', (t) => {
  const repo = releaseRepo(t);
  repo.commit(repo.clone(), 'feat: Add search');
  assert.equal(repo.run(repo.clone(), '--ci').status, 0);

  const work = repo.clone();
  const file = join(work, 'apps/marketing/package.json');
  repo.git(work, 'checkout', '-q', '-b', 'old', '@singleton-sd/marketing@0.9.0');
  repo.git(work, 'commit', '-q', '--allow-empty', '-m', 'docs: Old branch');
  repo.git(work, 'checkout', '-q', 'main');
  repo.git(work, 'merge', '-q', '--no-ff', '--no-commit', 'old');
  writeFileSync(file, readFileSync(file, 'utf8').replace('0.10.0', '0.9.0'));
  repo.commit(work, 'chore: Merge old');
  assert.equal(repo.git(work, 'rev-list', '--merges', '--count', 'HEAD'), '1');
  repo.commit(work, 'docs: Update README');

  const out = join(repo.dir, 'plan');
  const prepare = repo.run(repo.clone(), '--prepare', out);
  assert.equal(prepare.status, 0, prepare.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'plan.json'), 'utf8')).targets, []);
});

test('selectRetryTargets leaves a prerelease version alone', () => {
  assert.deepEqual(
    selectRetryTargets({
      packages: [{ name: '@singleton-sd/marketing', version: '1.0.0-beta.1', path: '/m' }],
      lastFor: () => null,
      lastTagShaFor: () => null,
      headSha: 'abc',
      headMessage: 'docs: x',
      releaseShaFor: () => 'def',
    }),
    [],
  );
});

test('a tag left behind by a rewritten main does not block later releases', (t) => {
  const repo = releaseRepo(t);
  repo.commit(repo.clone(), 'feat: Add search');
  assert.equal(repo.run(repo.clone(), '--ci').status, 0);
  const tagged = repo.tagSha('0.10.0');

  const work = repo.clone();
  repo.git(work, 'commit', '-q', '--amend', '--no-edit', '--date', '2020-01-01T00:00:00Z');
  assert.notEqual(repo.git(work, 'rev-parse', 'HEAD'), tagged);
  repo.git(work, 'push', '-q', '--force', 'origin', 'HEAD:main');
  repo.commit(work, 'fix: Correct footer');

  const rerun = repo.run(repo.clone(), '--ci');
  assert.equal(rerun.status, 0, rerun.stderr);
  assert.equal(repo.tagSha('0.10.0'), tagged);
  assert.notEqual(repo.tagSha('0.11.0'), '');
});
