import { satteri } from '@astrojs/markdown-satteri';
import { withBase } from './with-base.mjs';

/**
 * Astro decodes every image address and fails the build on one it can't decode,
 * such as `/uploads/100%.png`. Encode the `%` that causes it.
 *
 * @param {string} url
 */
function decodableUrl(url) {
  for (const candidate of [url, url.replace(/%(?![0-9a-f]{2})/gi, '%25')]) {
    try {
      decodeURI(candidate);
      return candidate;
    } catch {
      // Try the next one.
    }
  }
  return url.replaceAll('%', '%25');
}

/**
 * Start the address of a Markdown link or image on this site with the Astro base.
 * A link typed without its first `/` (`services/`) gets one. Addresses with a
 * scheme (`sms:`) or only a query (`?a=1`) stay as they are, and so does raw HTML.
 *
 * @param {string} base
 * @returns {import('@astrojs/markdown-satteri').SatteriResolvedOptions['mdastPlugins'][number]}
 */
function prefixBasePlugin(base) {
  /** @type {(node: any, ctx: any) => void} */
  const prefix = (node, ctx) => {
    if (!/^\s*([a-z][a-z0-9+.-]*:|\?)/i.test(node.url)) {
      ctx.setField(node, 'url', withBase(node.url, base));
    }
  };
  return {
    name: 'prefix-base',
    link: prefix,
    definition: prefix,
    image(node, ctx) {
      // Astro stops the build on `hero.png`: it has to be `/uploads/hero.png`.
      if (node.url.startsWith('/')) prefix(node, ctx);
    },
  };
}

/** @type {import('@astrojs/markdown-satteri').SatteriResolvedOptions['mdastPlugins'][number]} */
const encodeMarkdownImage = {
  name: 'encode-markdown-image',
  image(node, ctx) {
    ctx.setField(node, 'url', decodableUrl(node.url));
  },
};

/**
 * The same for a raw `<img>`, which only exists once the HTML is parsed.
 *
 * @type {import('@astrojs/markdown-satteri').SatteriResolvedOptions['hastPlugins'][number]}
 */
const encodeHtmlImage = {
  name: 'encode-html-image',
  element: {
    filter: ['img'],
    visit(node, ctx) {
      if (typeof node.properties.src === 'string') {
        ctx.setProperty(node, 'src', decodableUrl(node.properties.src));
      }
    },
  },
};

/**
 * Markdown processor of the site (`markdown.processor` in astro.config.mjs).
 *
 * @param {string} base
 */
export function markdownProcessor(base) {
  return satteri({
    // Parse raw HTML, so that a tag an editor forgot to close ends with its block.
    features: { rawHtml: true },
    mdastPlugins: [encodeMarkdownImage, prefixBasePlugin(base)],
    hastPlugins: [encodeHtmlImage],
  });
}
