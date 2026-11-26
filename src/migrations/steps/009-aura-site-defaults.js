import defaults from '../defaults/009-aura-site-defaults.json' with { type: 'json' };
import { missingPaths } from '../helpers.js';

const key = 'site';
const aura = 'Aura Jewels';
const legacyExperience = value => String(value?.home?.rental?.title || '').toLowerCase().includes('lehenga');
const legacySeo = value => String(value?.description || '').toLowerCase().includes('lehenga');

export async function plan(ctx) {
  const site = await ctx.db.collection('settings').findOne({ key });
  return { summary: {
    createAuraSite: !site,
    missingFields: site?.value?.brand === aura ? missingPaths(site.value, defaults).length : 0
  }, issues: [], warnings: [] };
}

export async function up(ctx) {
  await ctx.assertLease();
  const settings = ctx.db.collection('settings');
  const site = await settings.findOne({ key });
  if (!site) {
    await settings.updateOne({ key }, { $setOnInsert: { value: defaults } }, { upsert: true });
    return { createdAuraSite: true };
  }
  if (site.value?.brand !== aura) return { createdAuraSite: false, updatedFields: 0 };
  let updatedFields = 0;
  for (const [name, value] of missingPaths(site.value, defaults)) {
    const field = 'value.' + name;
    await ctx.assertLease();
    const result = await settings.updateOne({ _id: site._id, [field]: { $exists: false } }, { $set: { [field]: value } });
    updatedFields += result.modifiedCount;
  }
  for (const [name, legacy] of [['experience', legacyExperience], ['seo', legacySeo]]) {
    const previous = site.value[name];
    if (!legacy(previous)) continue;
    await ctx.assertLease();
    const field = 'value.' + name;
    const result = await settings.updateOne({ _id: site._id, [field]: previous }, { $set: { [field]: defaults[name] } });
    updatedFields += result.modifiedCount;
  }
  return { createdAuraSite: false, updatedFields };
}

export async function verify(ctx) {
  const result = await plan(ctx);
  if (result.summary.createAuraSite || result.summary.missingFields) result.issues.push('Aura storefront defaults are incomplete.');
  return result;
}
