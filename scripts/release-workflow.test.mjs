import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { CLIENT_CHANGELOG_TARGETS } from "./client-changelog.mjs";

const workflowUrl = new URL(
  "../.github/workflows/release.yml",
  import.meta.url,
);

/** Split `release.yml` into its top-level job blocks (`  <id>:` under `jobs:`). */
function jobBlocks(workflow) {
  const jobs = workflow.slice(workflow.indexOf("\njobs:\n"));
  const blocks = {};
  let current = null;
  for (const line of jobs.split("\n")) {
    const header = line.match(/^ {2}([A-Za-z0-9_-]+):$/);
    if (header) {
      current = header[1];
      blocks[current] = "";
      continue;
    }
    if (current) blocks[current] += `${line}\n`;
  }
  return blocks;
}

/** The `run: |` script of the step named `name`, de-indented. */
function stepScript(workflow, name) {
  const lines = workflow.split("\n");
  const start = lines.findIndex((line) => line.trim() === `- name: ${name}`);
  assert.notEqual(start, -1, `step ${name} not found`);
  const runAt = lines.findIndex(
    (line, i) => i > start && /^\s+run: \|$/.test(line),
  );
  const indent = lines[runAt].match(/^\s+/)[0].length + 2;
  const body = [];
  for (const line of lines.slice(runAt + 1)) {
    if (line !== "" && line.match(/^\s*/)[0].length < indent) break;
    body.push(line.slice(indent));
  }
  return body.join("\n");
}

test("release.yml splits prepare (repo code) from push (App token, no repo code)", async () => {
  const workflow = await readFile(workflowUrl, "utf8");
  const jobs = jobBlocks(workflow);
  assert.deepEqual(Object.keys(jobs), ["prepare", "push", "dispatch"]);

  assert.match(jobs.prepare, /permissions:\n\s+contents: read\n/);
  assert.doesNotMatch(
    jobs.prepare,
    /id-token|secrets\.|app-token|actions: write/,
  );
  assert.match(jobs.prepare, /pnpm install --frozen-lockfile/);
  assert.match(
    jobs.prepare,
    /node scripts\/release-changed\.mjs --prepare "\$\{RUNNER_TEMP\}\/release-plan"/,
  );

  assert.match(jobs.push, /id-token: write/);
  assert.doesNotMatch(jobs.dispatch, /id-token/);
  for (const job of [jobs.push, jobs.dispatch]) {
    const code = job.replace(/^\s*#.*$/gm, "");
    for (const forbidden of [
      /\bpnpm\b/,
      /\bnode\b/,
      /\bnpx\b/,
      /\bnpm\b/,
      /scripts\//,
      /- uses: \.\//,
    ]) {
      assert.doesNotMatch(code, forbidden);
    }
  }
  assert.match(
    jobs.push,
    /uses: singleton-sd\/\.github\/actions\/release-app-token@v1/,
  );
  assert.match(
    jobs.push,
    /repositories: \$\{\{ github\.event\.repository\.name \}\}/,
  );
  assert.match(jobs.push, /ref: \$\{\{ github\.sha \}\}/);
  assert.match(jobs.push, /SOURCE_SHA: \$\{\{ github\.sha \}\}/);
  assert.doesNotMatch(workflow, /actions\/create-github-app-token/);
  assert.ok(
    jobs.push.indexOf("Verify the release bundle") <
      jobs.push.indexOf("release-app-token@v1"),
    "the App token is minted only after the bundle is verified",
  );
  assert.match(jobs.push, /push --atomic --no-verify origin "\$\{refs\[@\]\}"/);
  assert.match(jobs.push, /::add-mask::/);
  assert.doesNotMatch(workflow, /https:\/\/x-access-token:/);
  assert.doesNotMatch(workflow, /persist-credentials: true/);

  assert.match(jobs.dispatch, /actions: write/);
  assert.match(jobs.dispatch, /gh workflow run pages\.yml --ref main/);
  assert.doesNotMatch(jobs.dispatch, /actions\/checkout/);
});

test("release.yml push job allows the client changelog paths release-changed writes", async () => {
  const verify = stepScript(
    await readFile(workflowUrl, "utf8"),
    "Verify the release bundle",
  );
  for (const [name, target] of Object.entries(CLIENT_CHANGELOG_TARGETS)) {
    assert.ok(
      verify.includes(`${name}) md=${target.markdown} data=${target.data}`),
      `verify step allows ${name} changelog files`,
    );
  }
});

/**
 * Builds a repo like this one, writes `--prepare`-style output (plan.json,
 * release.bundle, notes) with one mutation, then runs release.yml's verify
 * step against it. Returns the exit status, stderr and GITHUB_OUTPUT.
 */
function runVerify(verify, mutation) {
  const dir = mkdtempSync(join(tmpdir(), "release-verify-"));
  writeFileSync(join(dir, "verify.sh"), verify);
  const fixture = String.raw`
set -euo pipefail
cd "$DIR"
git init -q -b main repo && cd repo
git config user.name test && git config user.email test@example.com
mkdir -p apps/marketing/src/data
printf '{\n  "name": "@singleton-sd/marketing",\n  "version": "0.9.0",\n  "private": true\n}\n' > apps/marketing/package.json
printf '# Changelog\n\n## 2026-12-15\n\n- old\n' > CHANGELOG.md
printf '# marketing\n\n## 0.9.0\n' > apps/marketing/CHANGELOG.md
echo '{"product":"@singleton-sd/marketing","releases":[{"version":"0.9.0","changes":[]}]}' > apps/marketing/src/data/changelog.json
echo other > README.md
git add -A && git commit -q -m "chore(release): v0.9.0 [skip ci]"
old_release=$(git rev-parse HEAD)
git tag -a '@singleton-sd/marketing@0.9.0' -m '@singleton-sd/marketing@0.9.0'
echo feature > feature.txt && git add -A && git commit -q -m "feat: thing"
git init -q --bare ../origin.git && git remote add origin ../origin.git && git push -q origin main
if [ "$MUTATION" = not-on-main ]; then echo unreviewed > README.md && git commit -qam "feat: unreviewed"; fi
source=$(git rev-parse HEAD)
git clone -q . ../plan && cd ../plan
git config user.name 'singleton-release[bot]'
git config user.email 'singleton-release[bot]@users.noreply.github.com'
tag='@singleton-sd/marketing@0.10.0'
version=0.10.0
[ "$MUTATION" = version-down ] && { tag='@singleton-sd/marketing@0.8.0'; version=0.8.0; }
sed -i "s/\"version\": \"0.9.0\"/\"version\": \"$version\"/" apps/marketing/package.json
printf '# Changelog\n\n## 2026-12-20\n\n- marketing\n\n## 2026-12-15\n\n- old\n' > CHANGELOG.md
printf '# marketing\n\n## %s\n\n## 0.9.0\n' "$version" > apps/marketing/CHANGELOG.md
old_entry='{"version":"0.9.0","changes":[]}'
[ "$MUTATION" = json-rewrite ] && old_entry='{"version":"0.9.0","changes":["edited"]}'
echo "{\"product\":\"@singleton-sd/marketing\",\"releases\":[{\"version\":\"$version\",\"changes\":[]},$old_entry]}" > apps/marketing/src/data/changelog.json
msg="chore(release): v$version [skip ci]

- $tag
"
case "$MUTATION" in
  extra-file) echo changed > README.md ;;
  pkg-field) sed -i 's/"private": true/"private": false/' apps/marketing/package.json ;;
  changelog-delete) printf '# Changelog\n\n## 2026-12-20\n\n- marketing\n' > CHANGELOG.md ;;
  message) msg="chore(release): package versions [skip ci]" ;;
esac
git add -A
if [ "$MUTATION" = author ]; then
  git -c user.name=someone -c user.email=someone@example.com commit -q -m "$msg"
else
  git commit -q -m "$msg"
fi
if [ "$MUTATION" = lightweight ]; then git tag "$tag"
elif [ "$MUTATION" = tagger ]; then git -c user.name=someone -c user.email=someone@example.com tag -a "$tag" -m "$tag"
else git tag -a "$tag" -m "$tag"; fi
release=$(git rev-parse HEAD)
mkdir -p "$DIR/out/notes"
refs="refs/tags/$tag"
if [ "$MUTATION" = extra-ref ]; then git branch -q extra; refs="$refs refs/heads/extra"; fi
git bundle create -q "$DIR/out/release.bundle" $refs "^$source"
echo '# notes' > "$DIR/out/notes/0.md"
echo '# notes' > "$DIR/out/notes/1.md"
[ "$MUTATION" = extra-artifact ] && echo x > "$DIR/out/extra.sh"
confirm_tag='@singleton-sd/marketing@0.9.0'
confirm_sha=$old_release
[ "$MUTATION" = confirm-moved ] && confirm_sha=$source
[ "$MUTATION" = confirm-new-tag ] && { git -C ../repo tag -d "$confirm_tag" >/dev/null; }
plan_release=$release
[ "$MUTATION" = wrong-release ] && plan_release=$source
plan_source=$source
[ "$MUTATION" = wrong-source ] && plan_source=$old_release
jq -n --arg s "$plan_source" --arg r "$plan_release" --arg t "$tag" --arg ct "$confirm_tag" --arg cs "$confirm_sha" \
  '{source: $s, release: $r, targets: [
     {kind: "confirm", tag: $ct, sha: $cs, notes: "notes/0.md"},
     {kind: "release", tag: $t, sha: null, notes: "notes/1.md"}]}' > "$DIR/out/plan.json"
if [ "$MUTATION" = already-pushed ]; then
  git push -q ../origin.git "$release:refs/heads/main"
  git -C ../repo fetch -q ../plan "refs/tags/$tag:refs/tags/$tag"
fi
cd ../repo
git checkout -q "$source"
GITHUB_OUTPUT="$DIR/github-output" PLAN_DIR="$DIR/out" SOURCE_SHA="$source" bash "$DIR/verify.sh"
`;
  const result = spawnSync("bash", ["-c", fixture], {
    encoding: "utf8",
    env: { ...process.env, DIR: dir, MUTATION: mutation },
  });
  const output = existsSync(join(dir, "github-output"))
    ? readFileSync(join(dir, "github-output"), "utf8")
    : "";
  rmSync(dir, { recursive: true, force: true });
  return { status: result.status, stderr: result.stderr, output };
}

test("release.yml push job verifies the prepared release bundle", async () => {
  const verify = stepScript(
    await readFile(workflowUrl, "utf8"),
    "Verify the release bundle",
  );

  const good = runVerify(verify, "none");
  assert.equal(good.status, 0, good.stderr);
  assert.match(good.output, /^released=true$/m);
  assert.match(good.output, /^main=[0-9a-f]{40}$/m);
  assert.match(good.output, /^tags=@singleton-sd\/marketing@0\.10\.0$/m);

  // A confirm target whose tag is missing gets a new bot tag on its commit.
  const confirm = runVerify(verify, "confirm-new-tag");
  assert.equal(confirm.status, 0, confirm.stderr);
  assert.match(
    confirm.output,
    /^tags=@singleton-sd\/marketing@0\.9\.0,@singleton-sd\/marketing@0\.10\.0$/m,
  );

  // A re-run after the push landed and a later step failed: nothing to push.
  const rerun = runVerify(verify, "already-pushed");
  assert.equal(rerun.status, 0, rerun.stderr);
  assert.match(rerun.output, /^main=$/m);
  assert.match(rerun.output, /^tags=$/m);

  const refusals = {
    "extra-file": "must not change README.md",
    "pkg-field": "changes more than its version",
    "changelog-delete": "CHANGELOG.md must only gain lines",
    "json-rewrite": "changes earlier releases",
    message: "Unexpected release commit message",
    author: "not by singleton-release[bot]",
    tagger: "must be tagged by singleton-release[bot]",
    lightweight: "is not an annotated tag",
    "extra-ref": "exactly the planned tags",
    "version-down": "is not above 0.9.0",
    "wrong-release": "is not on the planned release commit",
    "wrong-source": "is not this run's commit",
    "not-on-main": "is not on main",
    "confirm-moved": "already points at",
    "extra-artifact": "Unexpected artifact contents",
  };
  for (const [mutation, message] of Object.entries(refusals)) {
    const result = runVerify(verify, mutation);
    assert.notEqual(result.status, 0, `${mutation} must be refused`);
    assert.ok(
      result.stderr.includes(message),
      `${mutation}: expected "${message}" in:\n${result.stderr}`,
    );
    assert.doesNotMatch(
      result.output,
      /released=true/,
      `${mutation} must not report a release`,
    );
  }
});
