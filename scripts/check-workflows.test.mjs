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

const withoutComments = (yml) =>
  yml.replace(/^[ \t]*#.*\n/gm, '').replace(/[ \t]+#.*$/gm, '');

const workflows = readdirSync(workflowsDir)
  .filter((file) => /\.ya?ml$/.test(file))
  .map((file) => [file, withoutComments(workflow(file))]);
const filesMatching = (pattern) =>
  workflows.filter(([, yml]) => pattern.test(yml)).map(([file]) => file);

// A deployed pull request would share its origin with /admin (marketing#44).
test('pull requests run only ci.yml, read-only and without secrets', () => {
  assert.deepEqual(filesMatching(/\bpull_request|\bworkflow_run\b/), ['ci.yml']);
  const ci = withoutComments(workflow('ci.yml'));
  assert.doesNotMatch(ci, /pull_request_target|workflow_run/);
  // Without this block the token gets the repository default, which can write.
  assert.match(ci, /\npermissions:\n  contents: read\n\n/);
  assert.equal(ci.match(/\bpermissions:/g).length, 1);
  assert.doesNotMatch(ci, /(?<![\w-])(?:secrets|vars)\b/);
});

test('only pages.yml publishes the site, and only from main', () => {
  assert.deepEqual(filesMatching(/gh-pages|pages-deploy|deploy-pages/), ['pages.yml']);
  const pages = withoutComments(workflow('pages.yml'));
  assert.match(pages, /\non:\n  push:\n    branches: \[main\]\n  workflow_dispatch:\n\n/);
  assert.match(jobBlock('deploy', pages), /\n    if: github\.ref == 'refs\/heads\/main'\n/);
});

test('production deploy removes everything that is not in the build', () => {
  const deploy = jobBlock('deploy', withoutComments(workflow('pages.yml')));
  assert.match(deploy, /\n          clean: true(?:\n|$)/);
  // A target folder would limit the cleanup to that folder.
  assert.doesNotMatch(deploy, /clean-exclude|target-folder/);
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
