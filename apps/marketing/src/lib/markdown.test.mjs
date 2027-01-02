import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { markdownProcessor } from './markdown.mjs';

/** Render Markdown with the processor that astro.config.mjs uses. */
async function render(markdown, base = '/') {
  const renderer = await markdownProcessor(base).createRenderer({ syntaxHighlight: false });
  // With a file, as in a build: only then does Astro decode the image addresses.
  const fileURL = new URL('file:///page.md');
  return (await renderer.render(markdown, { fileURL })).code;
}

test('Markdown links and images get the preview base, with or without a first slash', async () => {
  const html = await render(
    '[Privacy](/privacy/) [Services](services/) ![Hero](/uploads/hero.png) [Terms][t]\n\n[t]: /terms/',
    '/pr-preview/pr-4/',
  );
  for (const path of ['privacy/', 'services/', 'uploads/hero.png', 'terms/']) {
    assert.ok(html.includes(`="/pr-preview/pr-4/${path}"`), path);
  }
  assert.match(await render('[Services](services/)'), /href="\/services\/"/);
});

test('raw HTML stays as the editor typed it', async () => {
  for (const url of [' https://example.com', '', './', '../services/', '/terms/', '/100%.png']) {
    for (const html of [`<a href="${url}">x</a>`, `<img alt="x" src="${url}">`]) {
      assert.ok((await render(html, '/pr-preview/pr-4/')).includes(`="${url}"`), html);
    }
  }
  assert.match(await render('a <a href=/terms/>x</a> b'), /a <a href="\/terms\/">x<\/a> b/);
});

test('raw HTML that an editor left open is closed', async () => {
  const html = await render('a <a href="/p/">x\n\nnext\n\n<div>open');
  assert.equal(html.match(/<a /g).length, html.match(/<\/a>/g).length);
  assert.equal(html.match(/<div>/g).length, html.match(/<\/div>/g).length);
});

test('an image address with a bare % does not fail the build', async () => {
  for (const [url, expected] of [
    ['/uploads/100%.png', '/uploads/100%25.png'],
    ['/uploads/a%20b.png', '/uploads/a%20b.png'],
    ['/uploads/50%off%20now.png', '/uploads/50%25off%20now.png'],
  ]) {
    for (const markdown of [`![x](${url})`, `![x][i]\n\n[i]: ${url}`]) {
      assert.ok((await render(markdown)).includes(`src="${expected}"`), markdown);
    }
  }
});

test('the Astro config keeps the settings that protect published pages', () => {
  const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const config = read('astro.config.mjs');
  assert.match(config, /processor: markdownProcessor\(base\)/);
  assert.match(config, /prerenderConflictBehavior: 'error'/);
  assert.match(config, /cssTarget: \[.*'safari14'.*\]/);
  assert.match(read('src/content.config.ts'), /pattern: \['\*\*\/\*\.md', '!\*\*\/_\*', '!\*\*\/_\*\/\*\*'\]/);
});
