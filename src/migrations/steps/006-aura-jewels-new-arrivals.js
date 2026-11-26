import catalog from '../defaults/006-aura-jewels-new-arrivals.json' with { type: 'json' };
import { ensureCatalogMetadata } from '../../modules/operations/catalog.service.js';

const brand = 'Aura Jewels';
const slugs = catalog.map(({ slug }) => slug);

export async function plan(ctx) {
  const rows = await ctx.db.collection('products').find(
    { slug: { $in: slugs } }, { projection: { slug: 1, brand: 1 } }
  ).toArray();
  const existing = new Set(rows.map(row => row.slug));
  return {
    summary: { missing: slugs.filter(slug => !existing.has(slug)) },
    issues: rows.filter(row => row.brand !== brand).map(row => 'Product slug belongs to a different brand: ' + row.slug),
    warnings: []
  };
}

export async function up(ctx) {
  const products = ctx.db.collection('products');
  let inserted = 0;
  for (const { photo, sizes, ...product } of catalog) {
    await ctx.assertLease();
    const now = new Date();
    const result = await products.updateOne({ slug: product.slug, brand }, {
      $setOnInsert: {
        ...product, brand, active: true, offerType: 'sale', featured: false, trending: false,
        badge: 'New Arrival', rating: 0, reviewCount: 0, returnEligible: true,
        audience: 'Women', rentalVersion: 0, __v: 0,
        images: ['/assets/aura/' + photo], createdAt: now, updatedAt: now,
        variants: sizes.map((size, index) => ({
          sku: 'AURA-' + product.slug.toUpperCase() + '-' + (index + 1), size, stock: 12
        }))
      }
    }, { upsert: true });
    inserted += result.upsertedCount;
  }
  for (const [field, value] of Object.entries({ audience: 'Women', subcategory: '', rentalVersion: 0, __v: 0 })) {
    await ctx.assertLease();
    await products.updateMany({ brand, [field]: { $exists: false } }, { $set: { [field]: value } });
  }
  await ctx.assertLease();
  await ensureCatalogMetadata({ brand });
  return { inserted };
}

export async function verify(ctx) {
  const result = await plan(ctx);
  if (result.summary.missing.length) result.issues.push('Missing Aura Jewels arrivals: ' + result.summary.missing.join(', '));
  return result;
}
