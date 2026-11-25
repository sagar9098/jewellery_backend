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
  for (const field of ['category', 'fabric', 'brand', 'audience', 'subcategory']) if (input[field]) query[field] = {
    $in: String(input[field]).split(',').slice(0, 10)
  };
  if (['sale', 'rent'].includes(input.mode)) query.offerType = {
    $in: [input.mode, 'both']
  };
  if (input.featured === 'true') query.featured = true;
  if (input.trending === 'true') query.trending = true;
  if (input.size || input.inStock === 'true') query.variants = { $elemMatch: { ...(input.size ? { size: { $in: String(input.size).split(',').slice(0, 20) } } : {}), ...(input.inStock === 'true' ? { stock: { $gt: 0 } } : {}) } };
  if (input.rating) { const rating = Number(input.rating); if (!Number.isFinite(rating) || rating < 0 || rating > 5) fail(400, 'Invalid rating.'); query.rating = { $gte: rating }; }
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
  const colors=input.color?String(input.color).split(',').slice(0,20):[],sizes=input.size?String(input.size).split(',').slice(0,20):[];
  if(colors.length||priceKey==='price'&&query.price){
    const bounds=priceKey==='price'?query.price||{}:{};
    if(priceKey==='price')delete query.price;
    const effectiveColor={$cond:[{$in:[{$ifNull:['$$variant.color','']},['']]},'$color','$$variant.color']};
    query.$expr={$anyElementTrue:[{$map:{input:'$variants',as:'variant',in:{$and:[
      ...(colors.length?[{$in:[effectiveColor,colors]}]:[]),
      ...(sizes.length?[{$in:['$$variant.size',sizes]}]:[]),
      ...(input.inStock==='true'?[{$gt:['$$variant.stock',0]}]:[]),
      ...(bounds.$gte!==undefined?[{$gte:[{$ifNull:['$$variant.price','$price']},bounds.$gte]}]:[]),
      ...(bounds.$lte!==undefined?[{$lte:[{$ifNull:['$$variant.price','$price']},bounds.$lte]}]:[])
    ]}}}]};
  }  const sort = {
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
    },
    rating: { rating: -1, reviewCount: -1 },
    discount: { discountPercent: -1 }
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
