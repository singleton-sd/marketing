/**
 * Rules for CMS page entries (`src/content/pages`), kept free of `astro:content`
 * so `node --test` can run them.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Entries rendered by their own `src/pages/*.astro` file. */
export const DEDICATED_SLUGS = ['home', 'about', 'services', 'contact', 'waitlist'];

/**
 * Paths the site already uses. A CMS page here would replace the file (the CMS
 * at `/admin/`), mix with other files, or never be shown. The title `pattern` in
 * `public/admin/config.yml` warns editors about the same names.
 */
export const RESERVED_SLUGS = [
  '404',
  '_astro',
  'admin',
  'changelog',
  'index',
  'pr-preview',
  'uploads',
];

/**
 * CMS pages that `[slug].astro` renders. An entry's `id` is its file name, or
 * its `slug:` line when it has one. Throws, and so fails the build, when a
 * page uses a reserved path.
 *
 * @template {{ id: string }} T
 * @param {T[]} entries
 * @returns {T[]}
 */
export function routablePages(entries) {
  for (const { id: slug } of entries) {
    const [first] = slug.toLowerCase().split('/').filter(Boolean);
    if (!first || RESERVED_SLUGS.includes(first)) {
      throw new Error(
        `CMS page slug "${slug}" is reserved. Rename the file (or change its slug: line) in src/content/pages (reserved: ${RESERVED_SLUGS.join(', ')}).`,
      );
    }
  }
  return entries.filter((entry) => !DEDICATED_SLUGS.includes(entry.id));
}

/**
 * Wraps a content loader so that two files with one address fail the build.
 * Astro's own check misses them in a clean build: it loads the files in
 * parallel and looks for the other page before either one is stored. Pages of an
 * earlier build are forgotten first, so that an address can move to another file.
 *
 * @param {import('astro/loaders').Loader} loader
 * @returns {import('astro/loaders').Loader}
 */
export function onePagePerAddress(loader) {
  return {
    ...loader,
    load(context) {
      const { store, config } = context;
      store.clear();
      /** @type {typeof store.set} */
      const set = (entry) => {
        const other = store.get(entry.id)?.filePath;
        // A file that is gone was renamed: the new one may take its address.
        if (other && other !== entry.filePath && existsSync(join(fileURLToPath(config.root), other))) {
          throw new Error(
            `${other} and ${entry.filePath} have the same address, "${entry.id}". Rename one of them (or change its slug: line).`,
          );
        }
        return store.set(entry);
      };
      return loader.load({ ...context, store: { ...store, set } });
    },
  };
}

export const CTA_URL_MESSAGE =
  'Use a full https:// (or http://) address, or a path on this site that starts with one "/", such as /services/.';

/**
 * True for an http(s) URL or a site-relative path. Spaces and backslashes are
 * refused because browsers read `/\host` and `/<tab>/host` as another site.
 *
 * @param {string} value
 * @returns {boolean}
 */
export function isCtaUrl(value) {
  if (/[\s\\]/.test(value)) return false;
  if (/^https?:\/\//.test(value)) return URL.canParse(value);
  return /^\/(?!\/)/.test(value);
}
