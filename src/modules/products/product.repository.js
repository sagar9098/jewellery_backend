import { Product } from './product.model.js';
export const list = (query, sort, page, limit) => sort.discountPercent || sort.price ? Product.aggregate([{ $match: query }, { $addFields: { effectivePrice: { $min: { $map: { input: '$variants', as: 'variant', in: { $ifNull: ['$$variant.price', '$price'] } } } }, discountPercent: { $cond: [{ $gt: ['$compareAt', 0] }, { $divide: [{ $subtract: ['$compareAt', '$price'] }, '$compareAt'] }, 0] } } }, { $sort: sort.price ? { effectivePrice: sort.price, _id: 1 } : sort }, { $skip: (page - 1) * limit }, { $limit: limit }]) : Product.find(query).sort(sort).skip((page - 1) * limit).limit(limit);
export const count = query => Product.countDocuments(query);
export const bySlug = slug => Product.findOne({
  slug,
  active: true
});
