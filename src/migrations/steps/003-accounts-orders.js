import { own, fillMissing } from '../helpers.js';
const userDefaults = {
  guest: false,
  emailVerified: false,
  phoneVerified: false,
  disabled: false,
  sessionVersion: 0,
  permissions: []
};
const safeMoney = value => Number.isSafeInteger(value) && value >= 0;
const refundKey = r => r.key || (r.returnRequest ? 'return-' + r.returnRequest : 'order-' + r.order);
const reserved = r => typeof r.reserved === 'boolean' ? r.reserved : r.status !== 'requested';
async function financialPlan(ctx) {
  const issues = [],
    refunds = await ctx.db.collection('refunds').find({}).toArray(),
    keys = new Set(),
    byOrder = new Map();
  for (const r of refunds) {
    const key = refundKey(r);
    if (!r.order || !safeMoney(r.amount) || !r.amount) issues.push('Refund ' + r._id + ' needs a valid order and positive integer amount.');
    if (keys.has(key)) issues.push('Refund ' + r._id + ' has a duplicate derived key. Resolve records manually without deleting payment history.');
    keys.add(key);
    const list = byOrder.get(String(r.order)) || [];
    list.push(r);
    byOrder.set(String(r.order), list);
  }
  for (const [id, records] of byOrder) {
    const order = await ctx.db.collection('orders').findOne({
      _id: records[0].order
    });
    if (!order) {
      issues.push('Refunds reference missing order ' + id + '.');
      continue;
    }
    const paidBack = records.filter(r => r.status === 'succeeded').reduce((n, r) => n + r.amount, 0),
      held = records.filter(reserved).reduce((n, r) => n + r.amount, 0);
    if (!safeMoney(order.total) || paidBack > order.total || held > order.total || Math.max(order.refundedAmount || 0, order.refundReserved || 0) > order.total) issues.push('Order ' + id + ' has an inconsistent refund budget.');
    if (own(order, 'refundedAmount') && order.refundedAmount < paidBack) issues.push('Order ' + id + ' has completed refunds not reflected in its total. Reconcile these before migration.');
    if (paidBack === order.total && order.total > 0 && order.paymentStatus !== 'refunded') issues.push('Order ' + id + ' needs its confirmed full-refund status reconciled before migration.');
  }
  return {
    issues,
    byOrder
  };
}
export async function plan(ctx) {
  const finances = await financialPlan(ctx);
  let users = 0,
    missingUserFields = 0,
    orders = 0,
    missingBilling = 0;
  const issues = [...finances.issues],
    warnings = [];
  for await (const user of ctx.db.collection('users').find({})) {
    users++;
    missingUserFields += Object.keys(userDefaults).filter(k => !own(user, k)).length;
    if (own(user, 'sessionVersion') && (!Number.isSafeInteger(user.sessionVersion) || user.sessionVersion < 0)) issues.push('User ' + user._id + ' has an invalid session version.');
  }
  for await (const order of ctx.db.collection('orders').find({})) {
    orders++;
    if (!order.user) issues.push('Order ' + order._id + ' has no owner.');
    if (!own(order, 'billingAddress') && order.address) missingBilling++;
    if (!safeMoney(order.total) || own(order, 'refundedAmount') && !safeMoney(order.refundedAmount) || own(order, 'refundReserved') && !safeMoney(order.refundReserved)) issues.push('Order ' + order._id + ' has invalid monetary fields.');
    if (own(order, 'refundReserved') && order.refundReserved > order.total || own(order, 'refundedAmount') && order.refundedAmount > order.total) issues.push('Order ' + order._id + ' exceeds its refund budget.');
  }
  return {
    summary: {
      users,
      missingUserFields,
      orders,
      missingBilling,
      refunds: [...finances.byOrder.values()].reduce((n, r) => n + r.length, 0)
    },
    issues,
    warnings
  };
}
export async function up(ctx) {
  let userFieldsAdded = 0,
    ordersUpdated = 0,
    refundsUpdated = 0,
    legacyItemsUnmatched = 0;
  for await (const user of ctx.db.collection('users').find({})) userFieldsAdded += await fillMissing(ctx, 'users', user, userDefaults);
  for await (const source of ctx.db.collection('orders').find({})) {
    const result = await ctx.transaction(async session => {
      const order = await ctx.db.collection('orders').findOne({
          _id: source._id
        }, {
          session
        }),
        records = await ctx.db.collection('refunds').find({
          order: order._id
        }, {
          session
        }).toArray();
      const set = {};
      if (!own(order, 'requestId')) set.requestId = 'legacy-' + order._id;
      if (!own(order, 'billingAddress') && order.address) set.billingAddress = order.address;
      const success = records.filter(r => r.status === 'succeeded').reduce((n, r) => n + r.amount, 0),
        held = records.filter(reserved).reduce((n, r) => n + r.amount, 0),
        legacyFull = order.paymentStatus === 'refunded' ? order.total : 0;
      if (!own(order, 'refundedAmount')) set.refundedAmount = Math.max(success, legacyFull);
      if (!own(order, 'refundReserved')) set.refundReserved = Math.max(held, order.refundedAmount || 0, success, legacyFull);
      const base = (order.subtotal || 0) - (order.discount || 0) + (order.shipping || 0) + (order.depositAmount || 0);
      if (base === order.total) {
        if (!own(order, 'tax')) set.tax = 0;
        if (!own(order, 'taxRate')) set.taxRate = 0;
        if (!own(order, 'taxIncluded')) set.taxIncluded = false;
      }
      for (const [i, item] of (order.items || []).entries()) if (!item.variantSku && item.product) {
        const product = await ctx.db.collection('products').findOne({
          _id: item.product
        }, {
          session
        });
        const variants = (product?.variants || []).filter(v => v.size === item.size && (!item.color || (v.color || product.color) === item.color));
        if (variants.length === 1 && variants[0].sku) set['items.' + i + '.variantSku'] = variants[0].sku;else legacyItemsUnmatched++;
      }
      if (Object.keys(set).length) await ctx.update('orders', {
        _id: order._id
      }, {
        $set: set
      }, {
        session
      });
      let amended = 0;
      for (const record of records) {
        const values = {};
        if (!record.key) values.key = refundKey(record);
        if (!own(record, 'reserved')) values.reserved = reserved(record);
        if (!own(record, 'applied')) values.applied = record.status === 'succeeded';
        if (Object.keys(values).length) {
          await ctx.update('refunds', {
            _id: record._id
          }, {
            $set: values
          }, {
            session
          });
          amended++;
        }
      }
      return {
        changed: Object.keys(set).length > 0,
        amended
      };
    });
    if (result.changed) ordersUpdated++;
    refundsUpdated += result.amended;
  }
  return {
    userFieldsAdded,
    ordersUpdated,
    refundsUpdated,
    legacyItemsUnmatched
  };
}
export async function verify(ctx) {
  const report = await plan(ctx);
  if (report.summary.missingUserFields || report.summary.missingBilling) report.issues.push('Account/address backfill is incomplete.');
  const unfinished = (await ctx.db.collection('orders').countDocuments({
    $or: [{
      requestId: {
        $exists: false
      }
    }, {
      refundedAmount: {
        $exists: false
      }
    }, {
      refundReserved: {
        $exists: false
      }
    }]
  })) + (await ctx.db.collection('refunds').countDocuments({
    $or: [{
      key: {
        $exists: false
      }
    }, {
      reserved: {
        $exists: false
      }
    }, {
      applied: {
        $exists: false
      }
    }]
  }));
  report.summary.unfinishedBookkeeping = unfinished;
  if (unfinished) report.issues.push('Order/refund bookkeeping backfill is incomplete.');
  return report;
}
