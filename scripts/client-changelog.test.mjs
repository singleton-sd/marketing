import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  clientFacingChanges,
  formatProductChangelog,
  parseProductChangelog,
  stripTicketPrefixes,
  updateClientChangelogs,
} from './client-changelog.mjs';

test('turns releasable conventional commits into public changes', () => {
  assert.deepEqual(
    clientFacingChanges([
      'feat: MKT-12 Add audit history (#42)\n\nSo administrators can explain account changes.',
      'fix(api): 86d3zfgek Preserve filters',
      'chore: Update tooling',
    ]),
    [
      {
        type: 'New',
        summary: 'Add audit history',
        reason: 'So administrators can explain account changes.',
      },
      { type: 'Fixed', summary: 'Preserve filters' },
    ],
  );
});

test('strips ticket IDs in either order from public summaries', () => {
  assert.equal(stripTicketPrefixes('MKT-13 86d3zmvye Port changelog'), 'Port changelog');
  assert.equal(stripTicketPrefixes('86d3zmvye MKT-13 Port changelog'), 'Port changelog');
  assert.equal(stripTicketPrefixes('86d3zmvye Port changelog (#9)'), 'Port changelog');
  assert.deepEqual(
    clientFacingChanges(['feat: 86d3zmvye MKT-13 Let visitors browse Whats new']),
    [{ type: 'New', summary: 'Let visitors browse Whats new' }],
  );
});

test('keeps breaking changes regardless of conventional commit type', () => {
  assert.deepEqual(
    clientFacingChanges([
      'refactor(api)!: Replace legacy identifiers\n\nUse stable tenant IDs instead.',
      'chore: Remove deprecated endpoint\n\nBREAKING CHANGE: Clients must use /v2/items.',
    ]),
    [
      {
        type: 'Breaking',
        summary: 'Replace legacy identifiers',
        reason: 'Use stable tenant IDs instead.',
      },
      {
        type: 'Breaking',
        summary: 'Remove deprecated endpoint',
        reason: 'Clients must use /v2/items.',
      },
    ],
  );
});

test('ignores Markdown structure when selecting explanatory prose', () => {
  assert.deepEqual(
    clientFacingChanges([
      'feat: Add tenant search\n\n* feat: Add search input\n# Notes\nFind tenants faster.',
    ]),
    [{ type: 'New', summary: 'Add tenant search', reason: 'Find tenants faster.' }],
  );
});

test('keeps every line of a wrapped reason or BREAKING CHANGE footer', () => {
  const messages = [
    'feat: Add tenant search\n\nFind tenants by name,\nregion, or owner.\n\nA second paragraph is left out.',
    'fix: Keep filters\n\nFilters now survive a\nreload.\nCloses #12\nCo-Authored-By: Ada <ada@example.com>',
    'chore: Drop v1\n\nInternal note.\n\nBREAKING CHANGE: Clients must use\n  /v2/items.\nRefs: #9',
  ];
  const changes = clientFacingChanges(messages);
  assert.deepEqual(
    changes.map((change) => change.reason),
    [
      'Find tenants by name, region, or owner.',
      'Filters now survive a reload.',
      'Clients must use /v2/items.',
    ],
  );
  const releases = [{ version: '1.0.0', date: '2026-12-27', changes }];
  const byType = (list) => Object.groupBy(list, (change) => change.type);
  const [parsed] = parseProductChangelog(formatProductChangelog('p', releases));
  assert.deepEqual(byType(parsed.changes), byType(changes));
});

test('a BREAKING CHANGE footer that is a list says what broke', () => {
  for (const [footer, reason] of [
    ['- removes /v1', 'removes /v1'],
    ['\n- removes /v1\n- removes /v2\n  and /v3\nCo-Authored-By: A <a@example.com>', 'removes /v1; removes /v2 and /v3'],
    ['\n- removes /v1 and\n/v2\n\nSee the guide for details.', 'removes /v1 and /v2'],
  ]) {
    const [change] = clientFacingChanges([`chore: Drop v1\n\nIntro line.\n\nBREAKING CHANGE: ${footer}`]);
    assert.deepEqual(change, { type: 'Breaking', summary: 'Drop v1', reason });
  }
});

test('does not publish wrapped bullets, issue references, or trailers as a reason', () => {
  for (const body of [
    '- a bullet that\n  wraps',
    'Closes #12',
    'Refs singleton-sd/.github#110',
    'Claude-Session: https://claude.ai/code/session_1\nCo-Authored-By: A <a@example.com>',
  ]) {
    assert.deepEqual(clientFacingChanges([`feat: Add search\n\n${body}`]), [
      { type: 'New', summary: 'Add search' },
    ]);
  }
});

test('a reference line right after the prose is not part of the reason', () => {
  for (const line of [
    'Closes MKT-12',
    'Closes #12, #13 and MKT-14.',
    'Closes https://github.com/singleton-sd/marketing/issues/37',
    'https://app.example.com/t/86abc1234',
    'Link: https://example.com',
    'Fixes: MKT-12',
    'Agent: bc-1',
    'See #12',
    'Relates to #12',
    'Closes #12 (MKT-3)',
    'Refs: SEC-14',
    'Refs CU-86abc1234',
    'Fixes: abc1234',
  ]) {
    const [change] = clientFacingChanges([`fix: Keep filters\n\nFilters survive\na reload.\n${line}`]);
    assert.equal(change.reason, 'Filters survive a reload.', line);
  }
});

test('prose that looks like a reference or trailer is kept', () => {
  for (const prose of [
    'The reader now\nfixes UTF-8 names in uploads.',
    'Uploaded names are now read as\nUTF-8.',
    'Fix: the form works.',
    'Uploads accept more\nformats: PNG and WebP.',
    'See #12 for the list of formats.',
  ]) {
    const [change] = clientFacingChanges([`fix: Read files\n\n${prose}`]);
    assert.equal(change.reason, prose.replace('\n', ' '));
  }
});

test('a long reference list followed by prose is read quickly', () => {
  const refs = Array.from({ length: 40 }, (_, i) => `#${i}`).join(',');
  const started = performance.now();
  clientFacingChanges([`fix: Search\n\nCloses ${refs} in search`]);
  assert.ok(performance.now() - started < 1000);
});

test('prepends releases without dropping historical versions', () => {
  const root = mkdtempSync(join(tmpdir(), 'client-changelog-'));
  const releases = Array.from({ length: 21 }, (_, index) => ({
    name: '@singleton-sd/marketing',
    next: `1.0.${index}`,
    messages: [`fix: Fix item ${index}`],
  }));

  for (const release of releases) {
    updateClientChangelogs(root, [release], '2026-08-08');
  }

  const output = JSON.parse(
    readFileSync(join(root, 'apps/marketing/src/data/changelog.json'), 'utf8'),
  );
  assert.equal(output.releases.length, 21);
  assert.equal(output.releases[0].version, '1.0.20');
  assert.equal(output.releases.at(-1).version, '1.0.0');
  const markdown = readFileSync(join(root, 'apps/marketing/CHANGELOG.md'), 'utf8');
  assert.match(markdown, /^# Changelog/);
  assert.deepEqual(parseProductChangelog(markdown), output.releases);
});

test('round-trips summaries and reasons through the canonical Markdown', () => {
  const releases = [
    {
      version: '2.0.0',
      date: '2026-08-09',
      changes: [
        { type: 'Breaking', summary: 'Replace identifiers', reason: 'Use stable IDs.' },
        { type: 'Fixed', summary: 'Preserve filters' },
      ],
    },
  ];
  const markdown = formatProductChangelog('@singleton-sd/marketing', releases);
  assert.match(markdown, /generated from conventional commits by the release workflow/);
  assert.deepEqual(parseProductChangelog(markdown), releases);
});
