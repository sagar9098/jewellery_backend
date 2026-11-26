import catalog from '../defaults/005-aura-jewels.json' with { type: 'json' };

const slugs = catalog.map(product => product.slug);
const brand = 'Aura Jewels';

async function inspect(ctx) {
  const rows = await ctx.db.collection('products')
    .find({ slug: { $in: slugs } }, { projection: { slug: 1, brand: 1 } }).toArray();
  return {
    missing: slugs.filter(slug => !rows.some(row => row.slug === slug)),
    issues: rows.filter(row => row.brand !== brand)
      .map(row => 'An existing product owns Aura Jewels slug ' + row.slug + '.')
  };
}

export async function plan(ctx) {
  const { missing, issues } = await inspect(ctx);
  return { summary: { catalogProducts: slugs.length, missing }, issues, warnings: [] };
}

export async function up(ctx) {
  let inserted = 0;
  const products = ctx.db.collection('products');
  for (const [index, entry] of catalog.entries()) {
    await ctx.assertLease();
    const { photo, sizes, ...data } = entry;
    const now = new Date();
    const result = await products.updateOne({ slug: data.slug, brand }, {
      $setOnInsert: {
        ...data, brand, active: true, offerType: 'sale', featured: index < 4,
        trending: index % 2 === 0, returnEligible: true,
        images: ['/assets/aura/' + photo], createdAt: now, updatedAt: now,
        variants: sizes.map((size, i) => ({ sku: 'AURA-' + data.slug.toUpperCase() + '-' + (i + 1), size, stock: 24 }))
      }
    }, { upsert: true });
    inserted += result.upsertedCount;
  }
  return { inserted };
}

export async function verify(ctx) {
  const result = await plan(ctx);
  if (result.summary.missing.length) result.issues.push('Missing Aura Jewels products: ' + result.summary.missing.join(', '));
  return result;
}
