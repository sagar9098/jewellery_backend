import crypto from 'node:crypto';
export const own = (value, key) => Object.prototype.hasOwnProperty.call(value || {}, key);
export const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
export const digest = value => crypto.createHash('sha256').update(String(value)).digest('hex');
export function problem(message, details = []) {
  const error = new Error(message);
  error.details = details;
  return error;
}
export function missingPaths(current, defaults, prefix = '') {
  const result = [];
  for (const [key, value] of Object.entries(defaults)) {
    const name = prefix ? prefix + '.' + key : key;
    if (!own(current, key)) result.push([name, value]);else if (plain(value) && plain(current[key])) result.push(...missingPaths(current[key], value, name));
  }
  return result;
}
export async function fillMissing(ctx, collection, document, defaults, prefix = '') {
  let changed = 0;
  for (const [field, value] of missingPaths(document, defaults, prefix)) {
    const result = await ctx.update(collection, {
      _id: document._id,
      [field]: {
        $exists: false
      }
    }, {
      $set: {
        [field]: value
      }
    });
    changed += result.modifiedCount;
  }
  return changed;
}
export async function listIndexes(db, collection) {
  try {
    return await db.collection(collection).listIndexes().toArray();
  } catch (error) {
    if (error.code === 26) return [];
    throw error;
  }
}
export function sameKey(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
export const safeMessage = error => error.code === 11000 ? 'A unique-key conflict needs review. No records were deleted.' : error.message;
export function skuFor(product, variant, index) {
  return 'MIG-' + product._id + '-' + (variant._id ? String(variant._id) : digest(index + ':' + variant.size + ':' + (variant.color || product.color || '')).slice(0, 20));
}
export const skuMissing = value => value === undefined || value === null || value === '';
