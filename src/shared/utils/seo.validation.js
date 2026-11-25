import { z } from 'zod';
export const seoInput = z.object({
  title: z.string().trim().max(150).default(''),
  description: z.string().trim().max(500).default(''),
  image: z.string().max(600).refine(v => !v || /^(https:\/\/|\/assets\/|\/uploads\/)/.test(v), 'Use an HTTPS image or asset path.').default(''),
  noIndex: z.boolean().default(false)
});
export const socialProofInput = z.object({
  enabled: z.boolean(),
  heading: z.string().trim().min(1).max(150),
  audienceCount: z.number().int().min(0).max(1000000000),
  audienceLabel: z.string().trim().min(1).max(100),
  subtitle: z.string().max(300),
  testimonials: z.array(z.object({
    name: z.string().trim().min(1).max(100),
    location: z.string().max(100),
    quote: z.string().trim().min(1).max(1500),
    rating: z.number().int().min(1).max(5),
    image: z.string().max(600).refine(v => !v || /^(https:\/\/|\/assets\/|\/uploads\/)/.test(v)),
    published: z.boolean()
  })).max(30)
});
