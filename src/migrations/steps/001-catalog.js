import mongoose from 'mongoose';
const {
  ObjectId
} = mongoose.Types;
import { digest, own, fillMissing, skuFor, skuMissing } from '../helpers.js';
const productDefaults = {
  brand: '',
  audience: 'Women',
  subcategory: '',
  trending: false,
  returnEligible: true,
  rentalVersion: 0,
  offerType: 'sale'
};
const idFor = identity => new ObjectId(digest(identity).slice(0, 24));
const identity = (name, audience, parent = null) => JSON.stringify([name, audience, String(parent || '')]);
const slugFor = (name, key) => name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'category-' + digest(key).slice(0, 12);
export async function plan(ctx) {
  const issues = [],
    warnings = [],
    skuOwners = new Map();
  let products = 0,
    missingSkus = 0,
    missingDefaults = 0, missingVersions = 0;
  for await (const p of ctx.db.collection('products').find({})) {
    products++;
    if (!own(p, '__v')) missingVersions++;
    else if (!Number.isSafeInteger(p.__v) || p.__v < 0) issues.push('Product ' + p._id + ' has an invalid edit version.');
    if (!Number.isSafeInteger(p.price) || p.price < 1) issues.push('Product ' + p._id + ' has an invalid selling price.');
    if (typeof p.category !== 'string' || !p.category.trim()) issues.push('Product ' + p._id + ' needs a category.');
    if (!Array.isArray(p.variants) || !p.variants.length) {
      issues.push('Product ' + p._id + ' needs at least one variant.');
      continue;
    }
    const combos = new Set();
    for (const [i, v] of p.variants.entries()) {
      if (typeof v.size !== 'string' || !v.size.trim() || !Number.isSafeInteger(v.stock) || v.stock < 0) issues.push('Product ' + p._id + ' has invalid variant ' + i + '.');
      const combo = JSON.stringify([v.size, v.color || p.color || '']);
      if (combos.has(combo)) issues.push('Product ' + p._id + ' has duplicate size/color variants.');
      combos.add(combo);
      const sku = skuMissing(v.sku) ? skuFor(p, v, i) : v.sku;
      if (skuMissing(v.sku)) missingSkus++;
      if (typeof sku !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(sku)) issues.push('Product ' + p._id + ' has an invalid SKU in variant ' + i + '.');
      if (skuOwners.has(sku)) issues.push('SKU collision between products ' + skuOwners.get(sku) + ' and ' + p._id + '.');else skuOwners.set(sku, String(p._id));
    }
    missingDefaults += Object.keys(productDefaults).filter(k => !own(p, k)).length;
  }
  const categories = await ctx.db.collection('categories').countDocuments(),
    attributes = await ctx.db.collection('attributes').countDocuments();
  return {
    summary: {
      products,
      missingSkus,
      missingVersions,
      missingProductDefaults: missingDefaults,
      existingCategories: categories,
      existingAttributes: attributes
    },
    issues,
    warnings
  };
}
export async function up(ctx) {
  let productsUpdated = 0,
    categoriesInserted = 0,
    attributesInserted = 0;
  for await (const p of ctx.db.collection('products').find({})) {
    const defaults = await fillMissing(ctx, 'products', p, productDefaults);
    const set = {};
    for (const [i, v] of p.variants.entries()) if (skuMissing(v.sku)) set['variants.' + i + '.sku'] = skuFor(p, v, i);
    if (Object.keys(set).length) {
      const filter = {
        _id: p._id,
        variants: p.variants,
        __v: own(p, '__v') ? p.__v : {
          $exists: false
        }
      };
      const update = {
        $set: {
          ...set,
          __v: Number.isSafeInteger(p.__v) ? p.__v + 1 : 1
        }
      };
      const result = await ctx.update('products', filter, update);
      if (!result.modifiedCount) throw new Error('Product ' + p._id + ' changed during SKU backfill. Rerun the migration.');
    }
    if (!Object.keys(set).length && !own(p, '__v')) await ctx.update('products', { _id: p._id, __v: { $exists: false } }, { $set: { __v: 0 } });
    if (defaults || Object.keys(set).length || !own(p, '__v')) productsUpdated++;
  }
  for await (const c of ctx.db.collection('categories').find({})) await fillMissing(ctx, 'categories', c, {
    parent: null,
    audience: 'Women',
    active: true,
    sort: 0,
    image: '',
    description: ''
  });
  const existing = await ctx.db.collection('categories').find({}).toArray(),
    byIdentity = new Map(existing.map(c => [identity(c.name, c.audience, c.parent), c])),
    slugs = new Set(existing.map(c => c.slug));
  async function category(name, audience, parent, active) {
    const key = identity(name, audience, parent),
      found = byIdentity.get(key);
    if (found) return found;
    let slug = slugFor(name, key);
    if (slugs.has(slug)) slug = slug.slice(0, 70) + '-' + digest(key).slice(0, 12);
    const document = {
      _id: idFor('category:' + key),
      name,
      slug,
      parent,
      audience,
      active,
      sort: 0,
      image: '',
      description: '',
      createdAt: new Date(),
      updatedAt: new Date()
    };
    const result = await ctx.update('categories', {
      name,
      audience,
      parent
    }, {
      $setOnInsert: document
    }, {
      upsert: true
    });
    categoriesInserted += result.upsertedCount;
    const saved = await ctx.db.collection('categories').findOne({
      name,
      audience,
      parent
    });
    byIdentity.set(key, saved);
    slugs.add(saved.slug);
    return saved;
  }
  // Active products are visited first so derived categories aren't accidentally archived.
  for await (const p of ctx.db.collection('products').find({}).sort({
    active: -1,
    _id: 1
  })) {
    const audience = p.audience || 'Women',
      parent = await category(p.category, audience, null, p.active !== false);
    if (p.subcategory) await category(p.subcategory, audience, parent._id, p.active !== false);
    const entries = [['color', p.color, p.colorHex], ['fabric', p.fabric, ''], ['brand', p.brand, ''], ...p.variants.map(v => ['size', v.size, '']), ...p.variants.filter(v => v.color).map(v => ['color', v.color, v.color === p.color ? p.colorHex : ''])];
    for (const [kind, name, value] of entries) if (name) {
      const now = new Date();
      const result = await ctx.update('attributes', {
        kind,
        name
      }, {
        $setOnInsert: {
          kind,
          name,
          value: value || '',
          active: true,
          sort: 0,
          createdAt: now,
          updatedAt: now
        }
      }, {
        upsert: true
      });
      attributesInserted += result.upsertedCount;
    }
  }
  return {
    productsUpdated,
    categoriesInserted,
    attributesInserted
  };
}
export async function verify(ctx) {
  const report = await plan(ctx);
  if (report.summary.missingSkus || report.summary.missingVersions || report.summary.missingProductDefaults) report.issues.push('Catalog SKU/default backfill is incomplete.');
  let missingMetadata = 0;
  for await (const p of ctx.db.collection('products').find({})) {
    const parent = await ctx.db.collection('categories').findOne({
      name: p.category,
      audience: p.audience || 'Women',
      parent: null
    });
    if (!parent) missingMetadata++;else if (p.subcategory && !(await ctx.db.collection('categories').findOne({
      name: p.subcategory,
      audience: p.audience || 'Women',
      parent: parent._id
    }))) missingMetadata++;
    for (const [kind, name] of [['color', p.color], ['fabric', p.fabric], ['brand', p.brand], ...(p.variants || []).map(v => ['size', v.size])]) if (name && !(await ctx.db.collection('attributes').findOne({
      kind,
      name
    }))) missingMetadata++;
  }
  report.summary.missingMetadata = missingMetadata;
  if (missingMetadata) report.issues.push('Managed catalog metadata backfill is incomplete.');
  return report;
}
