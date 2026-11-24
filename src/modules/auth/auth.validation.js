import { z } from 'zod';
import { email } from '../../shared/utils/validation.js';
export const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email,
  password: z.string().min(8).max(128)
});
export const loginSchema = z.object({
  email,
  password: z.string().max(128)
});
