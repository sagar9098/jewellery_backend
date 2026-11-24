import { z } from 'zod';
import { id, image, transform } from '../../shared/utils/validation.js';
export const carrierInput = z.object({
  name: z.string().trim().min(2).max(80),
  enabled: z.boolean(),
  fee: z.number().int().min(0),
  freeAbove: z.number().int().min(0),
  minDays: z.number().int().min(1).max(60),
  maxDays: z.number().int().min(1).max(90),
  cod: z.boolean(),
  pincodePrefixes: z.array(z.string().regex(/^\d{1,6}$/)).max(100),
  trackingUrl: z.string().max(500).refine(v => !v || v.startsWith('https://'), 'Use an https tracking URL.')
}).refine(v => v.maxDays >= v.minDays, 'Maximum delivery days must be at least the minimum.');
