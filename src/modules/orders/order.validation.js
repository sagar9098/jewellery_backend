import { z } from 'zod';
import { id, image, transform } from '../../shared/utils/validation.js';
export const cartInput = z.object({
  items: z.array(z.object({
    product: id,
    variantSku: z.string().max(100).optional(),
    size: z.string().min(1).max(30),
    quantity: z.number().int().min(1).max(10),
    mode: z.enum(['sale', 'rent']).default('sale'),
    startDate: z.string().optional(),
    endDate: z.string().optional()
  })).min(1).max(30),
  coupon: z.string().max(30).optional().default(''),
  carrierId: id.optional(),
  pincode: z.string().max(6).optional()
});
