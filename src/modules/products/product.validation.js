import { z } from 'zod';
import { seoInput } from '../../shared/utils/seo.validation.js';
import { id, image, transform } from '../../shared/utils/validation.js';
export const productInput = z.object({
  brand: z.string().max(100).optional(), audience: z.string().max(50).optional(), subcategory: z.string().max(100).optional(), trending: z.boolean().optional(), returnEligible: z.boolean().optional(),
  seo: seoInput.optional(),
  name: z.string().trim().min(3).max(150),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(150),
  price: z.number().int().positive(),
  offerType: z.enum(['sale', 'rent', 'both']).default('sale'),
  rental: z.object({
    price: z.number().int().positive(),
    deposit: z.number().int().min(0),
    minDays: z.number().int().min(1),
    maxDays: z.number().int().min(1).max(60)
  }).optional(),
  compareAt: z.number().int().nonnegative(),
  category: z.string().min(2).max(60),
  color: z.string().max(30),
  colorHex: z.string().regex(/^#[a-f\d]{6}$/i),
  fabric: z.string().max(60),
  description: z.string().max(5000),
  details: z.array(z.string().max(300)).max(20),
  care: z.string().max(1000),
  images: z.array(image).min(1).max(10),
  badge: z.string().max(30),
  featured: z.boolean(),
  active: z.boolean(),
  variants: z.array(z.object({
    sku: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/).optional(),
    color: z.string().max(30).optional(),
    price: z.number().int().positive().optional(),
    images: z.array(image).max(10).optional(),
    size: z.string().trim().min(1).max(30),
    stock: z.number().int().min(0).max(100000)
  })).min(1).max(100),
  studio: z.object({
    background: image.or(z.literal('')),
    model: image.or(z.literal('')),
    garment: image.or(z.literal('')),
    pose: z.string().max(60),
    layers: z.array(z.object({
      name: z.string().max(100),
      kind: z.enum(['background', 'model', 'garment', 'overlay']),
      src: image,
      transform
    })).max(10)
  }).optional()
}).refine(v => new Set(v.variants.map(x => x.size + ':' + (x.color || v.color))).size === v.variants.length, 'Size and color combinations must be unique.').refine(v => new Set(v.variants.filter(x => x.sku).map(x => x.sku)).size === v.variants.filter(x => x.sku).length, 'SKUs must be unique.');
