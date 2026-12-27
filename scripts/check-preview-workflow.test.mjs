import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

function workflow(name) {
  return readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '../.github/workflows', name),
    'utf8',
  );
}

const previewYml = workflow('preview.yml');

function jobBlock(name, yml = previewYml) {
  const match = yml.match(
    new RegExp(`(?:^|\\n)  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z][\\w-]*:|$)`),
  );
  assert.ok(match, `expected job ${name}`);
  return match[1];
}

test('hide-comment re-checks current PR state before hiding', () => {
  const hide = jobBlock('hide-comment');
  const stateIdx = hide.indexOf("data.state === 'closed'");
  const hideIdx = hide.indexOf('hide: true');
  assert.match(hide, /github\.rest\.pulls\.get/);
  assert.notEqual(stateIdx, -1);
  assert.notEqual(hideIdx, -1);
  assert.ok(stateIdx < hideIdx, 'live state check must run before hide');
  assert.match(hide, /if: steps\.pr_state\.outputs\.closed == 'true'/);
});

for (const file of ['preview.yml', 'pages.yml']) {
  test(`${file} build job runs changelog:test before it uploads the site`, () => {
    const build = jobBlock('build', workflow(file));
    const step = build.match(/\n      - name: [^\n]+\n        run: pnpm run changelog:test\n(?=\n)/);
    assert.ok(step, 'expected a step with only `run`, so a failure fails the job');
    assert.ok(step.index < build.indexOf('actions/upload-artifact@'));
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
