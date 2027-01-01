/**
 * Rules for CMS page entries (`src/content/pages`), kept free of `astro:content`
 * so `node --test` can run them.
 */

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
