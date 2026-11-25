import { z } from 'zod';
import { address, id } from '../../shared/utils/validation.js';
export const profileSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().max(15),
  addresses: z.array(address).max(10)
});
export const passwordSchema = z.object({
  currentPassword: z.string().max(128),
  password: z.string().min(8).max(128)
});
export const bagSchema = z.object({
  cart: z.array(z.object({
    product: id,
    variantSku: z.string().max(100).optional(),
    size: z.string().min(1).max(30),
    quantity: z.number().int().min(1).max(10),
    mode: z.enum(['sale', 'rent']).default('sale'),
    startDate: z.string().optional(),
    endDate: z.string().optional()
  })).max(30),
  wishlist: z.array(id).max(100)
});
