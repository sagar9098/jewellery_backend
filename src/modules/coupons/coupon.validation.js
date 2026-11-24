import { z } from 'zod';
import { id, image, transform } from '../../shared/utils/validation.js';
export const couponInput = z.object({
  code: z.string().regex(/^[A-Z0-9]{3,25}$/),
  percent: z.number().int().min(1).max(100),
  minimum: z.number().int().min(0),
  maxDiscount: z.number().int().positive(),
  active: z.boolean(),
  expiresAt: z.string().optional().transform(s => s ? new Date(s) : undefined)
});
