import defaults from '../defaults/007-aura-storefront-seo.json' with { type: 'json' };

const key = 'aura-storefront-seo';
export async function plan(ctx) {
  const site = await ctx.db.collection('settings').findOne({ key });
  return { summary: { existing: Boolean(site) }, issues: [], warnings: [] };
}

export async function up(ctx) {
  await ctx.assertLease();
  const result = await ctx.db.collection('settings').updateOne(
    { key }, { $setOnInsert: { key, value: defaults } }, { upsert: true }
  );
  return { inserted: result.upsertedCount };
}

export async function verify(ctx) {
  const result = await plan(ctx);
  if (!result.summary.existing) result.issues.push('Aura Jewels storefront metadata is missing.');
  return result;
}
