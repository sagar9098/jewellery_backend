import specs from '../defaults/004-indexes.json' with { type: 'json' };
import { listIndexes, sameKey, own, skuFor, skuMissing } from '../helpers.js';
const indexName = spec => spec.options.name || Object.entries(spec.key).map(([k, v]) => k + '_' + v).join('_');
function compatible(index, spec) {
  return Boolean(index.unique) === Boolean(spec.options.unique) && Boolean(index.sparse) === Boolean(spec.options.sparse) && (index.expireAfterSeconds === undefined ? undefined : Number(index.expireAfterSeconds)) === spec.options.expireAfterSeconds && JSON.stringify(index.partialFilterExpression) === JSON.stringify(spec.options.partialFilterExpression);
}
function value(doc, key, collection) {
  if (collection === 'orders' && key === 'requestId' && !own(doc, key)) return 'legacy-' + doc._id;
  if (collection === 'refunds' && key === 'key' && !doc.key) return doc.returnRequest ? 'return-' + doc.returnRequest : 'order-' + doc.order;
  return key.split('.').reduce((v, k) => v?.[k], doc);
}
export async function plan(ctx) {
  const issues = [],
    missing = [];
  for (const spec of specs) {
    const indexes = await listIndexes(ctx.db, spec.collection),
      found = indexes.find(i => sameKey(i.key, spec.key));
    if (found && !compatible(found, spec)) issues.push('Index ' + spec.collection + '.' + found.name + ' has conflicting options. Review it manually; migrations do not drop indexes.');
    if (!found && indexes.some(i => i.name === indexName(spec))) issues.push('Index name conflict in ' + spec.collection + '.' + indexName(spec) + '.');
    if (!found) missing.push(spec.collection + '.' + indexName(spec));
    if (spec.options.unique) {
      const seen = new Map();
      for await (const doc of ctx.db.collection(spec.collection).find({})) {
        const tuples = own(spec.key, 'variants.sku') ? (doc.variants || []).map((v, i) => [skuMissing(v.sku) ? skuFor(doc, v, i) : v.sku]) : [Object.keys(spec.key).map(k => value(doc, k, spec.collection))];
        for (const tuple of tuples) {
          if (spec.options.sparse && tuple.every(v => v === undefined)) continue;
          const key = JSON.stringify(tuple.map(v => v === undefined ? null : v));
          const previous = seen.get(key);
          if (previous && previous !== String(doc._id)) issues.push('Unique index ' + spec.collection + '.' + indexName(spec) + ' conflicts between documents ' + previous + ' and ' + doc._id + '.');else seen.set(key, String(doc._id));
        }
      }
    }
  }
  const refundIndexes = await listIndexes(ctx.db, 'refunds');
  for (const index of refundIndexes) if (index.unique && sameKey(index.key, {
    order: 1
  })) issues.push('Legacy unique refunds.order index blocks item-level refunds. Its removal needs separate review; no index was dropped.');
  return {
    summary: {
      requiredIndexes: specs.length,
      missingIndexes: missing
    },
    issues: [...new Set(issues)],
    warnings: []
  };
}
export async function up(ctx) {
  let created = 0;
  for (const spec of specs) {
    await ctx.assertLease();
    const indexes = await listIndexes(ctx.db, spec.collection);
    if (indexes.some(i => sameKey(i.key, spec.key))) continue;
    await ctx.db.collection(spec.collection).createIndex(spec.key, {
      ...spec.options,
      name: indexName(spec)
    });
    created++;
  }
  return {
    indexesCreated: created
  };
}
export async function verify(ctx) {
  const result = await plan(ctx);
  if (result.summary.missingIndexes.length) result.issues.push('Required indexes are missing: ' + result.summary.missingIndexes.join(', '));
  return result;
}
