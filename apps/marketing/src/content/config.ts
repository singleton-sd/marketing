import { defineCollection, z } from 'astro:content';
import { CTA_URL_MESSAGE, isCtaUrl } from '../lib/cms-pages.mjs';

const pages = defineCollection({
  type: 'content',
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
