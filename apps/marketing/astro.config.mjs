import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';
import { prefixBasePlugin } from './src/lib/with-base.mjs';

const environment = /** @type {Record<string, string | undefined>} */ (
  Reflect.get(globalThis, 'process')?.env ?? {}
);

const previewBase = environment.PREVIEW_BASE_PATH;
const base = previewBase && previewBase !== '/' ? previewBase : '/';

// Astro static company marketing site (GitHub Pages).
export default defineConfig({
  site: 'https://www.singletonsd.com',
  base,
  output: 'static',
  // Match sitemap/canonical URLs (/about/) and GitHub Pages directory output.
  trailingSlash: 'always',
  // Keep the space between inline elements on separate lines. Astro's default
  // ('jsx') drops it, which joins words such as "Fixed" and "Stop" on /changelog/.
  compressHTML: true,
  // Two pages with one address fail the build; the default only warns.
  prerenderConflictBehavior: 'error',
  markdown: {
    processor: satteri({ hastPlugins: [prefixBasePlugin(base)] }),
  },
  vite: {
    build: {
      // CSS for the browsers the site already supported: the default writes media
      // queries that Safari before 16.4 ignores. Leave `target` alone: Astro sets
      // it for JavaScript, and a list here breaks the lead forms.
      cssTarget: ['edge88', 'firefox78', 'chrome87', 'safari14'],
    },
  },
  integrations: [
    sitemap({
      filter: (page) => !page.includes('/admin'),
    }),
  ],
});
