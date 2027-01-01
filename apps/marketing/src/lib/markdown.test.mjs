import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { markdownProcessor } from './markdown.mjs';

/** Render Markdown with the processor that astro.config.mjs uses. */
async function render(markdown, base = '/') {
  const renderer = await markdownProcessor(base).createRenderer({ syntaxHighlight: false });
  return (await renderer.render(markdown)).code;
}

test('Markdown links and images get the preview base', async () => {
  const html = await render(
    '[Privacy](/privacy/) ![Hero](/uploads/hero.png) [Terms][t]\n\n[t]: /terms/',
    '/pr-preview/pr-4/',
  );
  assert.match(html, /href="\/pr-preview\/pr-4\/privacy\/"/);
  assert.match(html, /src="\/pr-preview\/pr-4\/uploads\/hero\.png"/);
  assert.match(html, /href="\/pr-preview\/pr-4\/terms\/"/);
});

test('other Markdown addresses stay as they are', async () => {
  for (const base of ['/', '/pr-preview/pr-4/']) {
    for (const url of ['https://singletonsd.com', '//cdn.example.com/a', 'sms:+61', '?a=1', '#main']) {
      assert.ok((await render(`[x](${url})`, base)).includes(`href="${url}"`), `${base} ${url}`);
    }
  }
});

test('a link to a page works with and without its first slash', async () => {
  for (const url of ['/services/', 'services/']) {
    assert.match(await render(`[x](${url})`), /href="\/services\/"/, url);
    assert.match(
      await render(`[x](${url})`, '/pr-preview/pr-4/'),
      /href="\/pr-preview\/pr-4\/services\/"/,
      url,
    );
  }
});

test('raw HTML addresses stay as they are', async () => {
  for (const url of [' https://example.com', '', './', '../services/', '/terms/', ' /a.png']) {
    for (const html of [`<a href="${url}">x</a>`, `<img alt="x" src="${url}">`]) {
      assert.ok((await render(html, '/pr-preview/pr-4/')).includes(`="${url}"`), html);
    }
  }
});

test('an image address that cannot be decoded does not fail the build', async () => {
  for (const [url, expected] of [
    ['/uploads/100%.png', '/uploads/100%25.png'],
    ['/uploads/a%20b.png', '/uploads/a%20b.png'],
    ['/uploads/50%off%20now.png', '/uploads/50%25off%20now.png'],
    ['/uploads/%FF.png', '/uploads/%25FF.png'],
  ]) {
    for (const markdown of [`![x](${url})`, `<img src="${url}" alt="x">`]) {
      assert.ok((await render(markdown)).includes(`src="${expected}"`), markdown);
    }
  }
});

test('raw HTML that an editor left open is closed', async () => {
  const html = await render('a <a href="/p/">x\n\nnext\n\n<div>open');
  assert.equal(html.match(/<a /g).length, html.match(/<\/a>/g).length);
  assert.equal(html.match(/<div>/g).length, html.match(/<\/div>/g).length);
});

test('the Astro config keeps the settings that protect published pages', () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const config = read('astro.config.mjs');
  assert.match(config, /processor: markdownProcessor\(base\)/);
  assert.match(config, /prerenderConflictBehavior: 'error'/);
  assert.match(config, /cssTarget: \[.*'safari14'.*\]/);
  assert.match(read('src/content.config.ts'), /pattern: \['\*\*\/\*\.md', '!\*\*\/_\*', '!\*\*\/_\*\/\*\*'\]/);
});
