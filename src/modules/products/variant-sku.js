import crypto from 'node:crypto';
export function variantSku(product, variant, index = 0) {
  const prefix = String(product.slug || 'product').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 45);
  const size = String(variant.size || 'size').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 15);
  const suffix = crypto.createHash('sha256').update([product._id, variant._id || index, variant.size, variant.color || product.color || ''].join(':')).digest('hex').slice(0, 16);
  return prefix + '-' + size + '-' + suffix;
}
