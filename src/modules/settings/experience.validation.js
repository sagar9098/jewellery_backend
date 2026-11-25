import { z } from 'zod';
import { image } from '../../shared/utils/validation.js';
const text = z.string().max(300),
  copy = z.string().max(3000),
  link = z.string().regex(/^\/(?!\/)/).max(300);
const links = z.array(z.object({
  label: text,
  to: link
})).max(20);
export const experienceInput = z.object({
  home: z.object({
    bestsellersTitle: text,
    bestsellersSubtitle: text,
    rental: z.object({
      enabled: z.boolean(),
      eyebrow: text,
      title: text,
      subtitle: copy,
      cta: text,
      link,
      image
    }),
    audiences: links,
    sections: z.array(z.object({
      title: text,
      subtitle: text,
      source: z.enum(['newest', 'trending', 'featured']),
      limit: z.number().int().min(1).max(12),
      enabled: z.boolean()
    })).max(10)
  }),
  newsletter: z.object({
    enabled: z.boolean(),
    title: text,
    subtitle: text,
    button: text
  }),
  benefits: z.array(z.object({
    icon: z.enum(['truck', 'shield', 'returns', 'support']),
    title: text,
    subtitle: text
  })).max(8),
  footer: z.object({
    signature: text,
    groups: z.array(z.object({
      title: text,
      links
    })).max(6)
  }),
  collection: z.object({
    title: text,
    subtitle: text,
    rentalTitle: text,
    rentalSubtitle: text,
    image
  }),
  campaign: z.object({
    enabled: z.boolean(),
    title: text,
    image,
    cta: text,
    link
  }),
  faq: z.array(z.object({
    question: text,
    answer: copy
  })).max(50),
  sizeChart: z.object({
    title: text,
    subtitle: text,
    rows: z.array(z.object({
      size: text,
      bust: text,
      waist: text,
      hip: text
    })).max(50),
    note: copy
  }),
  cartOffer: z.object({
    enabled: z.boolean(),
    title: text,
    subtitle: text,
    code: z.string().max(30)
  })
});
