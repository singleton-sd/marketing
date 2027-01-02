import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { glob } from 'astro/loaders';
import {
  DEDICATED_SLUGS,
  RESERVED_SLUGS,
  isCtaUrl,
  onePagePerAddress,
  routablePages,
} from './cms-pages.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

/** The CMS `pattern` after `start`, read as Sveltia does: `/source/flags` or a bare source. */
function cmsPattern(start) {
  const yaml = readFileSync(join(root, 'public/admin/config.yml'), 'utf8');
  const [, block] = yaml.split(`${start}\n`);
  const raw = block.split('- label:')[0].match(/pattern:\n\s+- '(.+)'/)[1];
  const [, source, flags] = raw.match(/^\/(.+)\/(\w*)$/) ?? [null, raw, ''];
  return new RegExp(source, flags);
}

test('a CMS page cannot take the /admin path or another reserved one', () => {
  for (const slug of [...RESERVED_SLUGS, 'Admin', '/admin/', 'admin/index', '']) {
    assert.throws(() => routablePages([{ id: 'privacy' }, { id: slug }]), /is reserved/, slug);
  }
  assert.throws(() => routablePages([{ id: 'admin' }]), /"admin" is reserved\. Rename the file/);
});

test('the CMS refuses a typed slug on a reserved path', () => {
  const pattern = cmsPattern("slug:\n      template: '{{slug}}'");
  for (const slug of [...RESERVED_SLUGS, 'Admin']) assert.equal(pattern.test(slug), false, slug);
  for (const slug of ['home', 'privacy', 'admin-help']) assert.equal(pattern.test(slug), true, slug);
});

test('the CMS refuses a title that would become a reserved path', () => {
  const pattern = cmsPattern('name: title');
  for (const title of [...RESERVED_SLUGS, 'Changelog', 'PR preview', 'Admin!']) {
    assert.equal(pattern.test(title), false, title);
  }
  for (const title of ['Privacy policy', 'Administration', 'Changelog policy', 'About']) {
    assert.equal(pattern.test(title), true, title);
  }
});

test('routablePages keeps ordinary pages and leaves out dedicated ones', () => {
  const pages = ['home', 'about', 'privacy', 'administration'].map((id) => ({ id }));
  assert.deepEqual(routablePages(pages), [{ id: 'privacy' }, { id: 'administration' }]);
});

test('every static route and public folder is reserved or dedicated', () => {
  const routes = readdirSync(join(root, 'src/pages'))
    .filter((name) => !name.startsWith('['))
    .map((name) => name.replace(/\.\w+$/, ''));
  const folders = readdirSync(join(root, 'public'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const known = [...RESERVED_SLUGS, ...DEDICATED_SLUGS];
  assert.ok(routes.includes('changelog') && folders.includes('admin'));
  assert.deepEqual([...routes, ...folders].filter((name) => !known.includes(name)), []);
});

test('two files with one address fail the build, and an address can move', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pages-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const entries = new Map();
  // Astro's own loader, with a store that starts empty as in CI.
  const load = () =>
    onePagePerAddress(glob({ pattern: '*.md', base: './' })).load({
      collection: 'pages',
      config: { root: pathToFileURL(`${dir}/`), srcDir: pathToFileURL(`${dir}/src/`) },
      logger: { warn() {}, error() {}, info() {} },
      generateDigest: (contents) => contents,
      parseData: async ({ data }) => data,
      entryTypes: new Map([
        ['.md', { getEntryInfo: async ({ contents }) => ({ body: '', data: JSON.parse(contents) }) }],
      ]),
      store: {
        get: (id) => entries.get(id),
        set: (entry) => entries.set(entry.id, entry),
        delete: (id) => entries.delete(id),
        keys: () => [...entries.keys()],
        clear: () => entries.clear(),
      },
    });
  const write = (name, data) => writeFileSync(join(dir, name), JSON.stringify(data));
  const files = () => [...entries].map(([id, { filePath }]) => `${id}: ${filePath}`).sort();

  write('privacy.md', {});
  write('offer.md', { slug: 'privacy' });
  await assert.rejects(load(), /offer\.md.* have the same address, "privacy"/);

  renameSync(join(dir, 'offer.md'), join(dir, 'offer #1?.md'));
  await assert.rejects(load(), /offer #1\?\.md.* have the same address, "privacy"/);
  renameSync(join(dir, 'offer #1?.md'), join(dir, 'offer.md'));

  write('offer.md', { slug: 'deal' });
  await load();
  write('privacy.md', { title: 'Changed' });
  await load();
  assert.deepEqual(files(), ['deal: offer.md', 'privacy: privacy.md']);

  renameSync(join(dir, 'offer.md'), join(dir, 'offer-2.md'));
  write('offer-2.md', { slug: 'deal', title: 'Renamed' });
  await load();
  assert.deepEqual(files(), ['deal: offer-2.md', 'privacy: privacy.md']);

  write('offer-2.md', { slug: 'privacy' });
  write('privacy.md', { slug: 'policy' });
  await load();
  assert.deepEqual(files(), ['policy: privacy.md', 'privacy: offer-2.md']);
});

const ctaPattern = cmsPattern('name: ctaUrl');

test('ctaUrl accepts http(s) URLs and site-relative paths', () => {
  for (const value of [
    'https://calendar.app.google/MP4w31TVxQ2G18T58',
    'http://example.com/a?b=c#d',
    '/',
    '/pricing',
    '/contact/?topic=discovery#form',
  ]) {
    assert.equal(isCtaUrl(value), true, value);
    assert.equal(ctaPattern.test(value), true, `CMS: ${value}`);
  }
});

test('ctaUrl rejects other schemes and paths that leave the site', () => {
  for (const value of [
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    ' javascript:alert(1)',
    'data:text/html,hi',
    'mailto:support@singletonsd.com',
    'ftp://example.com',
    '//evil.example',
    '/\\evil.example',
    '/\t/evil.example',
    'https://',
    'pricing',
    '',
  ]) {
    assert.equal(isCtaUrl(value), false, JSON.stringify(value));
    assert.equal(ctaPattern.test(value), false, `CMS: ${JSON.stringify(value)}`);
  }
});

test('the collection schema and [slug] route use these rules', () => {
  const config = readFileSync(join(root, 'src/content.config.ts'), 'utf8');
  const route = readFileSync(join(root, 'src/pages/[slug].astro'), 'utf8');
  assert.match(config, /loader: onePagePerAddress\(\s*glob\(/);
  assert.match(config, /ctaUrl: z\.string\(\)\.trim\(\)\.refine\(isCtaUrl,/);
  assert.match(route, /routablePages\(await getCollection\('pages'\)\)/);
});
