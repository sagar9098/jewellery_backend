import mongoose from 'mongoose';
import * as repository from './product.repository.js';
import { fail } from '../../middlewares/auth.middleware.js';
export async function listProducts(input) {
  const query = {
      active: true
    },
    priceKey = input.mode === 'rent' ? 'rental.price' : 'price',
    q = String(input.q || '').trim().slice(0, 80);
  if (input.ids) {
    const ids = String(input.ids).split(',').slice(0, 50);
    if (!ids.every(mongoose.isValidObjectId)) fail(400, 'Invalid product IDs.');
    query._id = {
      $in: ids
    };
  }
  if (q) query.name = {
    $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    $options: 'i'
  };
  for (const field of ['category', 'color', 'fabric']) if (input[field]) query[field] = {
    $in: String(input[field]).split(',').slice(0, 10)
  };
  if (['sale', 'rent'].includes(input.mode)) query.offerType = {
    $in: [input.mode, 'both']
  };
  if (input.featured === 'true') query.featured = true;
  if (input.min !== undefined) {
    const min = Number(input.min);
    if (!Number.isFinite(min) || min < 0) fail(400, 'Invalid minimum price.');
    query[priceKey] = {
      $gte: min
    };
  }
  if (input.max !== undefined) {
    const max = Number(input.max);
    if (!Number.isFinite(max) || max < 0) fail(400, 'Invalid maximum price.');
    query[priceKey] = {
      ...query[priceKey],
      $lte: max
    };
  }
  const sort = {
    popular: {
      featured: -1,
      reviewCount: -1
    },
    'price-asc': {
      [priceKey]: 1
    },
    'price-desc': {
      [priceKey]: -1
    },
    newest: {
      createdAt: -1
    }
  }[input.sort] || {
    featured: -1,
    createdAt: 1
  };
  const page = Math.max(1, Number(input.page) || 1),
    limit = Math.min(50, Math.max(1, Number(input.limit) || 24));
  if (!Number.isSafeInteger(page) || !Number.isSafeInteger(limit)) fail(400, 'Invalid pagination.');
  const [products, total] = await Promise.all([repository.list(query, sort, page, limit), repository.count(query)]);
  return {
    products,
    total,
    page,
    pages: Math.ceil(total / limit)
  };
}
export async function getProduct(slug) {
  const p = await repository.bySlug(slug);
  if (!p) fail(404, 'This lehenga could not be found.');
  return p;
}
