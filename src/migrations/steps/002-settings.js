import defaults from '../defaults/002-settings.json' with { type: 'json' };
import { plain, missingPaths } from '../helpers.js';
function withMedia(value, urls) {
  if (typeof value === 'string') return urls[value] || value;
  if (Array.isArray(value)) return value.map(v => withMedia(v, urls));
  if (plain(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withMedia(v, urls)]));
  return value;
}
function validateShapes(current, fallback, prefix = 'value') {
  const issues = [];
  for (const [key, value] of Object.entries(fallback)) {
    if (current?.[key] === undefined) continue;
    const path = prefix + '.' + key;
    if (plain(value)) {
      if (!plain(current[key])) issues.push('Site ' + path + ' must be an object.');else issues.push(...validateShapes(current[key], value, path));
    } else if (Array.isArray(value) && !Array.isArray(current[key])) issues.push('Site ' + path + ' must be an array.');else if (!Array.isArray(value) && typeof current[key] !== typeof value) issues.push('Site ' + path + ' has an incompatible value type.');
  }
  return issues;
}
export async function plan(ctx) {
  const site = await ctx.db.collection('settings').findOne({
    key: 'site'
  });
  if (!site) return {
    summary: {
      siteFound: false,
      missingFields: 0
    },
    issues: [],
    warnings: ['No site settings exist. Seed a new installation separately; migrations do not invent a brand or administrator.']
  };
  const issues = plain(site.value) ? validateShapes(site.value, defaults) : [];
  if (!plain(site.value)) issues.push('Site settings value must be an object.');
  for (const key of ['commerce', 'seo', 'socialProof', 'experience']) if (site.value?.[key] !== undefined && !plain(site.value[key])) issues.push('Site ' + key + ' must be an object before defaults can be merged.');
  return {
    summary: {
      siteFound: true,
      missingFields: issues.length ? 0 : missingPaths(site.value, defaults).length
    },
    issues,
    warnings: []
  };
}
export async function up(ctx) {
  const site = await ctx.db.collection('settings').findOne({
    key: 'site'
  });
  if (!site) return {
    fieldsAdded: 0
  };
  const cache = await ctx.db.collection('settings').findOne({
    key: 'seed-cloudinary-media'
  });
  const urls = Object.fromEntries(Object.entries(cache?.value?.files || {}).filter(([, v]) => typeof v.url === 'string' && v.url.startsWith('https://')).map(([k, v]) => [k, v.url]));
  let fieldsAdded = 0;
  for (const [name, value] of missingPaths(site.value, withMedia(defaults, urls))) {
    const field = 'value.' + name;
    const result = await ctx.update('settings', {
      _id: site._id,
      [field]: {
        $exists: false
      }
    }, {
      $set: {
        [field]: value
      }
    });
    fieldsAdded += result.modifiedCount;
  }
  return {
    fieldsAdded
  };
}
export async function verify(ctx) {
  const report = await plan(ctx);
  if (report.summary.missingFields) report.issues.push('Storefront defaults backfill is incomplete.');
  return report;
}
