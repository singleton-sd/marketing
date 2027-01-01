import assert from 'node:assert/strict';
import test from 'node:test';
import { satteri } from '@astrojs/markdown-satteri';
import { isActivePath, prefixBasePlugin, withBase } from './with-base.mjs';

test('withBase is a no-op at the site root', () => {
  assert.equal(withBase('/', '/'), '/');
  assert.equal(withBase('/services', '/'), '/services');
  assert.equal(withBase('/services/', '/'), '/services/');
});

test('withBase prefixes GitHub Pages preview subpaths', () => {
  const base = '/pr-preview/pr-12/';
  assert.equal(withBase('/', base), '/pr-preview/pr-12/');
  assert.equal(withBase('/services', base), '/pr-preview/pr-12/services');
  assert.equal(withBase('/changelog/', base), '/pr-preview/pr-12/changelog/');
});

test('withBase leaves external and special-scheme hrefs unchanged', () => {
  const base = '/pr-preview/pr-12/';
  assert.equal(withBase('https://calendar.app.google/x', base), 'https://calendar.app.google/x');
  assert.equal(withBase('http://example.com', base), 'http://example.com');
  assert.equal(withBase('//cdn.example.com/logo.png', base), '//cdn.example.com/logo.png');
  assert.equal(withBase('mailto:support@singletonsd.com', base), 'mailto:support@singletonsd.com');
  assert.equal(withBase('tel:+61000000000', base), 'tel:+61000000000');
  assert.equal(withBase('#main', base), '#main');
});

test('isActivePath matches home only on the base root', () => {
  assert.equal(isActivePath('/', '/', '/'), true);
  assert.equal(isActivePath('/services/', '/', '/'), false);
  assert.equal(isActivePath('/pr-preview/pr-12/', '/', '/pr-preview/pr-12/'), true);
  assert.equal(
    isActivePath('/pr-preview/pr-12/services/', '/', '/pr-preview/pr-12/'),
    false,
  );
});

test('isActivePath matches section links under the preview base', () => {
  assert.equal(isActivePath('/services/', '/services', '/'), true);
  assert.equal(isActivePath('/about/', '/services', '/'), false);
  assert.equal(
    isActivePath('/pr-preview/pr-12/services/', '/services', '/pr-preview/pr-12/'),
    true,
  );
  assert.equal(
    isActivePath('/pr-preview/pr-12/', '/services', '/pr-preview/pr-12/'),
    false,
  );
});

test('isActivePath matches when the runtime pathname omits the preview prefix', () => {
  const base = '/pr-preview/pr-12/';
  assert.equal(isActivePath('/services/', '/services', base), true);
  assert.equal(isActivePath('/', '/', base), true);
  assert.equal(isActivePath('/about/', '/services', base), false);
});

/** Render Markdown with the processor that astro.config.mjs uses. */
async function renderMarkdown(markdown, base) {
  const renderer = await satteri({ hastPlugins: [prefixBasePlugin(base)] }).createRenderer({
    syntaxHighlight: false,
  });
  return (await renderer.render(markdown)).code;
}

const MARKDOWN =
  '[Privacy](/privacy/) ![Hero](/uploads/hero.png) [Site](https://singletonsd.com)';

test('prefixBasePlugin prefixes Markdown href and src under a preview base', async () => {
  const html = await renderMarkdown(MARKDOWN, '/pr-preview/pr-4/');
  assert.match(html, /href="\/pr-preview\/pr-4\/privacy\/"/);
  assert.match(html, /src="\/pr-preview\/pr-4\/uploads\/hero\.png"/);
  assert.match(html, /href="https:\/\/singletonsd\.com"/);
});

test('prefixBasePlugin leaves Markdown links alone at the site root', async () => {
  const html = await renderMarkdown(MARKDOWN, '/');
  assert.match(html, /href="\/privacy\/"/);
  assert.match(html, /src="\/uploads\/hero\.png"/);
});
