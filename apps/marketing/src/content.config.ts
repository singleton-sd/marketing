import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { CTA_URL_MESSAGE, isCtaUrl, onePagePerAddress } from './lib/cms-pages.mjs';

const pages = defineCollection({
  // Files and folders that start with `_` are drafts: never publish them.
  loader: onePagePerAddress(
    glob({
      pattern: ['**/*.md', '!**/_*', '!**/_*/**'],
      base: './src/content/pages',
    }),
  ),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    /** Absolute CDN URL (e.g. assets.singletonsd.com) or site-relative path. */
    ogImage: z.string().optional(),
    brand: z.string().optional(),
    headline: z.string().optional(),
    ctaLabel: z.string().optional(),
    ctaUrl: z.string().trim().refine(isCtaUrl, CTA_URL_MESSAGE).optional(),
    updated: z.string().optional(),
  }),
});

export const collections = { pages };
