import { unified } from '@astrojs/markdown-remark';
import { rehypePrefixBase } from './with-base.mjs';

/**
 * Remark plugin: encode a `%` that starts no escape, as in `/uploads/100%.png`.
 * Astro decodes every image address and would stop the build on it.
 */
function encodePercent() {
  /** @param {{ type: string, url?: string, children?: any[] }} node */
  return function visit(node) {
    if ((node.type === 'image' || node.type === 'definition') && node.url) {
      node.url = node.url.replace(/%(?![0-9a-f]{2})/gi, '%25');
    }
    for (const child of node.children ?? []) visit(child);
  };
}

/**
 * Markdown processor of the site (`markdown.processor` in astro.config.mjs).
 * It is the one from before Astro 7. The default of Astro 7 reads raw HTML and
 * links differently, which breaks some of what an editor can type today.
 *
 * @param {string} base
 */
export function markdownProcessor(base) {
  return unified({
    remarkPlugins: [encodePercent],
    rehypePlugins: [rehypePrefixBase(base)],
  });
}
