import { Product } from './product.model.js';
export const list = (query, sort, page, limit) => Product.find(query).sort(sort).skip((page - 1) * limit).limit(limit);
export const count = query => Product.countDocuments(query);
export const bySlug = slug => Product.findOne({
  slug,
  active: true
});
