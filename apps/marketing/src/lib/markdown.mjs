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
 * Start every `href`/`src` on this site with the Astro base, also one typed
 * without its first `/` (`services/`). Addresses with a scheme (`sms:`) or only
 * a query (`?a=1`) stay as they are.
 *
 * @param {string} base
 * @returns {import('@astrojs/markdown-satteri').SatteriResolvedOptions['hastPlugins'][number]}
 */
function prefixBasePlugin(base) {
  return {
    name: 'prefix-base',
    element: {
      filter: ['a', 'img'],
      visit(node, ctx) {
        for (const key of ['href', 'src']) {
          const value = node.properties[key];
          if (typeof value === 'string' && !/^([a-z][a-z0-9+.-]*:|\?)/i.test(value)) {
            ctx.setProperty(node, key, withBase(value, base));
          }
        }
      },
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
    mdastPlugins: [encodeMarkdownImage],
    hastPlugins: [encodeHtmlImage, prefixBasePlugin(base)],
  });
}
