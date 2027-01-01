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
  markdown: {
    processor: satteri({ hastPlugins: [prefixBasePlugin(base)] }),
  },
  integrations: [
    sitemap({
      filter: (page) => !page.includes('/admin'),
    }),
  ],
});
