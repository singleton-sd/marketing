import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const workflowsDir = join(dirname(fileURLToPath(import.meta.url)), '../.github/workflows');

function workflow(name) {
  return readFileSync(join(workflowsDir, name), 'utf8');
}

function jobBlock(name, yml) {
  const match = yml.match(
    new RegExp(`(?:^|\\n)  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z][\\w-]*:|$)`),
  );
  assert.ok(match, `expected job ${name}`);
  return match[1];
}

// A deployed pull request would share its origin with /admin (marketing#44).
test('workflows that run for pull requests can not deploy or read secrets', () => {
  const files = readdirSync(workflowsDir).filter((file) => /\.ya?ml$/.test(file));
  const forPullRequests = files.filter((file) => /\bpull_request/.test(workflow(file)));
  assert.deepEqual(forPullRequests, ['ci.yml']);
  const ci = workflow('ci.yml');
  assert.doesNotMatch(ci, /pull_request_target/);
  assert.doesNotMatch(ci, /: write\b|write-all/);
  assert.doesNotMatch(ci, /\b(?:secrets|vars)\b[.[]/);
  assert.doesNotMatch(ci, /gh-pages|pages-deploy|pr-preview/);
});

test('production deploy removes everything that is not in the build', () => {
  const deploy = jobBlock('deploy', workflow('pages.yml'));
  assert.match(deploy, /\n          clean: true\n?/);
  assert.doesNotMatch(deploy, /clean-exclude/);
});

for (const file of ['ci.yml', 'pages.yml']) {
  test(`${file} build job runs changelog:test before it builds the site`, () => {
    const build = jobBlock('build', workflow(file));
    const step = build.match(/\n      - name: [^\n]+\n        run: pnpm run changelog:test\n(?=\n)/);
    assert.ok(step, 'expected a step with only `run`, so a failure fails the job');
    assert.ok(step.index < build.indexOf('run build'));
  });

  test(`${file} pins every third-party action to a commit`, () => {
    const uses = [...workflow(file).matchAll(/uses: (\S+)(.*)/g)].filter(
      ([, action]) => !action.startsWith('singleton-sd/'),
    );
    assert.ok(uses.some(([, action]) => action.startsWith('actions/setup-node@')));
    for (const [line, action, comment] of uses) {
      assert.match(action, /@[0-9a-f]{40}$/, line);
      assert.match(comment, /^ # v\d+/, line);
    }
  });
}
