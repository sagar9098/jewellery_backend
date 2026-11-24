import { z } from 'zod';
import mongoose from 'mongoose';
export const id = z.string().refine(mongoose.isValidObjectId, 'Invalid ID');
export const email = z.email().max(254).transform(s => s.toLowerCase().trim());
export const address = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number.'),
  line1: z.string().trim().min(5).max(200),
  line2: z.string().max(200).optional().default(''),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  pincode: z.string().regex(/^[1-9]\d{5}$/, 'Enter a valid 6-digit PIN code.')
});
export const image = z.string().max(600).regex(/^(\/assets\/|\/uploads\/|https:\/\/)/, 'Use an asset path or https image URL.');
export const transform = z.object({
  x: z.number().min(-200).max(200),
  y: z.number().min(-200).max(200),
  scale: z.number().min(.1).max(4),
  rotation: z.number().min(-180).max(180),
  visible: z.boolean()
});
