import mongoose from 'mongoose';
import { changeOrderStatus } from '../orders/orders.service.js';
import { Order, Product } from '../../models.js';
import { ReturnRequest, Notification, AuditLog, InventoryTransaction, Refund } from './operations.model.js';
import { storePolicy } from './catalog.service.js';
import { fail, decrypt } from '../../middlewares/auth.middleware.js';
import { integrations } from '../payments/payments.service.js';
export const audit = (actor, action, resource, resourceId, details = {}) => AuditLog.create({
  actor,
  action,
  resource,
  resourceId: String(resourceId || ''),
  details
});
export async function requestReturn(user, data) {
  const order = await Order.findOne({
    _id: data.order,
    user: user._id
  });
  if (!order) fail(404, 'Order not found.');
  const policy = await storePolicy(),
    line = order.items[data.itemIndex];
  const delivered = order.timeline.filter(t => t.status === 'Delivered').at(-1)?.date;
  if (order.status !== 'Delivered' || !delivered || Date.now() - new Date(delivered).getTime() > policy.returnDays * 86400000) fail(400, 'This order is outside the return window.');
  if (!policy.returnsEnabled || data.type === 'exchange' && !policy.exchangeEnabled) fail(400, 'This request type is unavailable.');
  const product = line && (await Product.findById(line.product));
  if (!line || line.mode === 'rent' || product?.returnEligible === false || data.quantity > line.quantity) fail(400, 'This item is not eligible for this request.');
  if (data.type === 'exchange' && !product?.variants.some(v => v.sku === data.replacementSku && v.stock >= data.quantity)) fail(409, 'The replacement variant is unavailable.');
  const net = line.price * data.quantity * (1 - order.discount / (order.subtotal || 1));
  const amount = Math.round(net + (order.taxIncluded ? 0 : net * (order.taxRate || 0) / 100));
  const record = await ReturnRequest.create({
    ...data,
    user: user._id,
    refundAmount: Math.min(amount, order.total),
    history: [{
      status: 'Requested',
      date: new Date()
    }]
  });
  await Notification.create({
    user: user._id,
    title: 'Request received',
    body: 'Your ' + data.type + ' request is awaiting studio review.',
    link: '/account/returns'
  });
  return record;
}
const transitions = {
  Requested: ['Approved', 'Rejected', 'Cancelled'],
  Approved: ['Pickup Scheduled', 'Received', 'Cancelled'],
  'Pickup Scheduled': ['Received'],
  Received: ['Quality Passed', 'Rejected'],
  'Quality Passed': ['Refund Pending', 'Replacement Shipped'],
  'Refund Pending': ['Refunded'],
  'Replacement Shipped': ['Completed'],
  Refunded: ['Completed'],
  Rejected: [],
  Completed: [],
  Cancelled: []
};
export async function updateReturn(actor, id, data) {
  let result;
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const record = await ReturnRequest.findById(id).session(session);
      if (!record) fail(404, 'Request not found.');
      if (!(transitions[record.status] || []).includes(data.status)) fail(400, 'This request status transition is unavailable.');
      const order = await Order.findById(record.order).session(session),
        line = order.items[record.itemIndex];
      if (data.status === 'Refunded') {
        const refund = await Refund.findOne({
          returnRequest: record._id,
          status: 'succeeded'
        }).session(session);
        if (!refund) fail(400, 'Confirm a successful refund before marking this request refunded.');
        record.refundReference = refund.reference;
      }
      if (data.status === 'Refund Pending' && record.type !== 'return') fail(400, 'An exchange needs a replacement.');
      if (data.status === 'Replacement Shipped') {
        if (record.type !== 'exchange' || !data.replacementTracking) fail(400, 'Provide replacement tracking for an exchange.');
        const p = await Product.findOneAndUpdate({
          _id: line.product,
          variants: {
            $elemMatch: {
              sku: record.replacementSku,
              stock: {
                $gte: record.quantity
              }
            }
          }
        }, {
          $inc: {
            'variants.$.stock': -record.quantity,
            __v: 1
          }
        }, {
          session,
          returnDocument: 'after'
        });
        if (!p) fail(409, 'Replacement is no longer in stock.');
        await InventoryTransaction.create([{
          product: line.product,
          sku: record.replacementSku,
          delta: -record.quantity,
          reason: 'exchange replacement',
          actor
        }], {
          session
        });
      }
      if (data.status === 'Quality Passed') {
        await Product.updateOne({
          _id: line.product,
          ...(line.variantSku ? {
            'variants.sku': line.variantSku
          } : {
            'variants.size': line.size
          })
        }, {
          $inc: {
            'variants.$.stock': record.quantity,
            __v: 1
          }
        }, {
          session
        });
        await InventoryTransaction.create([{
          product: line.product,
          sku: line.variantSku,
          size: line.size,
          delta: record.quantity,
          reason: 'return quality passed',
          actor
        }], {
          session
        });
      }
      Object.assign(record, data);
      record.history.push({
        status: data.status,
        date: new Date(),
        note: data.notes || ''
      });
      result = await record.save({
        session
      });
    });
  } finally {
    await session.endSession();
  }
  await audit(actor, 'return.status', 'returns', id, {
    status: data.status
  });
  await Notification.create({
    user: result.user,
    title: 'Request update',
    body: 'Your request is now ' + result.status + '.',
    link: '/account/returns'
  });
  return result;
}
export async function processRefund(actor, orderId, reason, options = {}) {
  const order = await Order.findById(orderId);
  if (!order) fail(404, 'Order not found.');
  const key = options.returnId ? 'return-' + options.returnId : 'order-' + order._id;
  const completed = await Refund.findOne({
    key,
    status: 'succeeded'
  });
  if (completed) {
    await completeRefund(completed);
    return completed;
  }
  let amount = order.total - (order.refundReserved || 0);
  if (options.returnId) {
    const request = await ReturnRequest.findOne({
      _id: options.returnId,
      order: order._id,
      type: 'return',
      status: {
        $in: ['Quality Passed', 'Refund Pending']
      }
    });
    if (!request) fail(400, 'Approve and quality-check this return before refunding.');
    amount = request.refundAmount;
  }
  if (order.paymentStatus !== 'paid' || !['Processing', 'Confirmed', 'Packed', 'Delivered', 'Cancelled'].includes(order.status)) fail(400, 'This order cannot be refunded in its current state.');
  if (order.paymentMethod !== 'cod' && !order.payment.paymentId) fail(400, 'A captured provider payment reference is required.');
  if (order.paymentMethod === 'cod' && !options.manualReference) fail(400, 'Provide the reference of a completed manual transfer.');
  if (order.paymentMethod !== 'cod' && process.env.ENABLE_PROVIDER_REFUNDS !== 'true') fail(503, 'Provider refunds are disabled. Configure ENABLE_PROVIDER_REFUNDS after verifying provider test credentials.');
  const existingRefund = await Refund.findOne({ key });
  if (!existingRefund && (!Number.isSafeInteger(amount) || amount < 1)) fail(400, 'There is no remaining refundable amount for this request.');
  let record = existingRefund || await Refund.findOneAndUpdate({
    key
  }, {
    $setOnInsert: {
      key,
      order: order._id,
      returnRequest: options.returnId,
      requestedBy: actor,
      amount,
      reason,
      provider: order.paymentMethod,
      status: 'requested'
    }
  }, {
    upsert: true,
    returnDocument: 'after'
  });
  if (record.status === 'succeeded') {
    await completeRefund(record);
    return record;
  }
  // Existing provider references must be refreshed, never recreated after an
  // idempotency key might have expired at the provider.
  if (record.reference && record.provider !== 'cod' && record.provider !== 'manual') return syncRefund(actor, record._id);
  if (record.providerAttemptedAt && Date.now() - record.providerAttemptedAt.getTime() > 12 * 3600000) fail(409, 'This refund outcome needs provider reconciliation before another attempt. Refresh its provider reference or contact the studio.');
  const claimed = await Refund.findOneAndUpdate({
    _id: record._id,
    $or: [{ status: { $in: ['requested', 'failed', 'pending'] } }, { status: 'processing', updatedAt: { $lt: new Date(Date.now() - 60000) } }]
  }, {
    $set: {
      status: 'processing'
    }
  }, {
    returnDocument: 'after'
  });
  if (!claimed) fail(409, 'A refund is already processing.');
  try {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const current = await Refund.findById(record._id).session(session);
        if (!current.reserved) {
          const updated = await Order.updateOne({
            _id: order._id,
            $expr: {
              $lte: [{
                $add: [{
                  $ifNull: ['$refundReserved', 0]
                }, current.amount]
              }, '$total']
            }
          }, {
            $inc: {
              refundReserved: current.amount
            }
          }, {
            session
          });
          if (!updated.modifiedCount) fail(409, 'This refund exceeds the remaining refundable payment.');
          current.reserved = true;
          await current.save({
            session
          });
        }
      });
    } finally {
      await session.endSession();
    }
    if (order.paymentMethod === 'cod') {
      record = await Refund.findByIdAndUpdate(record._id, {
        $set: {
          reference: options.manualReference,
          status: 'succeeded'
        }
      }, {
        returnDocument: 'after'
      });
      await completeRefund(record);
      await audit(actor, 'record.manual', 'refunds', record._id);
      return record;
    }
    const keys = await integrations();
    await Refund.updateOne({ _id: record._id, providerAttemptedAt: { $exists: false } }, { $set: { providerAttemptedAt: new Date() } });
    let response;
    if (order.paymentMethod === 'stripe') {
      if (!keys.stripeSecretKey) fail(503, 'Stripe is not configured.');
      response = await fetch('https://api.stripe.com/v1/refunds', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + decrypt(keys.stripeSecretKey),
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': 'refund-' + record._id
        },
        body: new URLSearchParams({
          payment_intent: order.payment.paymentId,
          amount: String(record.amount * 100)
        }),
        signal: AbortSignal.timeout(20000)
      });
    } else if (order.paymentMethod === 'razorpay') {
      if (!keys.razorpayKeyId || !keys.razorpayKeySecret) fail(503, 'Razorpay is not configured.');
      response = await fetch('https://api.razorpay.com/v1/payments/' + encodeURIComponent(order.payment.paymentId) + '/refund', {
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + Buffer.from(decrypt(keys.razorpayKeyId) + ':' + decrypt(keys.razorpayKeySecret)).toString('base64'),
          'Content-Type': 'application/json',
          'X-Refund-Idempotency': 'refund-' + record._id
        },
        body: JSON.stringify({
          amount: record.amount * 100
        }),
        signal: AbortSignal.timeout(20000)
      });
    } else fail(400, 'Use the manual refund workflow for this payment.');
    const data = await response.json();
    const paymentReference = order.paymentMethod === 'stripe' ? data.payment_intent : data.payment_id;
    if (!response.ok || !data.id || data.amount !== record.amount * 100 || paymentReference !== order.payment.paymentId || String(data.currency).toUpperCase() !== 'INR') fail(502, 'Provider refund confirmation did not match this payment and amount. Reconcile the existing refund before retrying.');
    record = await Refund.findByIdAndUpdate(record._id, {
      $set: {
        reference: data.id,
        status: ['succeeded', 'processed'].includes(data.status) ? 'succeeded' : 'pending'
      }
    }, {
      returnDocument: 'after'
    });
    if (record.status === 'succeeded') await completeRefund(record);
    await audit(actor, 'refund.request', 'refunds', record._id, {
      order: String(order._id),
      status: record.status
    });
    return record;
  } catch (error) {
    await Refund.updateOne({
      _id: record._id
    }, {
      $set: {
        status: record.status === 'succeeded' ? 'succeeded' : 'failed'
      }
    });
    throw error;
  }
}
export async function syncRefund(actor, id) {
  const record = await Refund.findById(id);
  if (!record) fail(404, 'Refund not found.');
  if (record.status === 'succeeded') {
    await completeRefund(record);
    return record;
  }
  if (!record.reference || record.provider === 'manual') fail(400, 'This refund has no provider reference to refresh.');
  const keys = await integrations();
  let url, headers;
  if (record.provider === 'stripe') {
    if (!keys.stripeSecretKey) fail(503, 'Stripe is not configured.');
    url = 'https://api.stripe.com/v1/refunds/' + encodeURIComponent(record.reference);
    headers = {
      Authorization: 'Bearer ' + decrypt(keys.stripeSecretKey)
    };
  } else {
    if (!keys.razorpayKeyId || !keys.razorpayKeySecret) fail(503, 'Razorpay is not configured.');
    url = 'https://api.razorpay.com/v1/refunds/' + encodeURIComponent(record.reference);
    headers = {
      Authorization: 'Basic ' + Buffer.from(decrypt(keys.razorpayKeyId) + ':' + decrypt(keys.razorpayKeySecret)).toString('base64')
    };
  }
  const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(20000)
    }),
    data = await response.json();
  if (!response.ok || data.id !== record.reference || data.amount !== record.amount * 100) fail(502, 'Provider refund confirmation did not match this record.');
  const order = await Order.findById(record.order);
  if (!order || (record.provider === 'stripe' ? data.payment_intent : data.payment_id) !== order.payment.paymentId || String(data.currency).toUpperCase() !== 'INR') fail(502, 'Provider refund confirmation does not match the original payment.');
  record.status = ['succeeded', 'processed'].includes(data.status) ? 'succeeded' : data.status === 'failed' ? 'failed' : 'pending';
  await record.save();
  if (record.status === 'succeeded') await completeRefund(record);
  await audit(actor, 'refresh', 'refunds', record._id, {
    status: record.status
  });
  return record;
}
async function completeRefund(record) {
  const session = await mongoose.startSession();
  let order;
  try {
    await session.withTransaction(async () => {
      const applied = await Refund.updateOne({
        _id: record._id,
        applied: {
          $ne: true
        },
        status: 'succeeded'
      }, {
        $set: {
          applied: true
        }
      }, {
        session
      });
      if (!applied.modifiedCount) return;
      order = await Order.findById(record.order).session(session);
      order.refundedAmount = (order.refundedAmount || 0) + record.amount;
      if (order.refundedAmount >= order.total) order.paymentStatus = 'refunded';
      order.timeline.push({
        status: 'Refund confirmed: INR ' + record.amount,
        date: new Date()
      });
      await order.save({
        session
      });
      if (record.returnRequest) await ReturnRequest.updateOne({
        _id: record.returnRequest
      }, {
        $set: {
          status: 'Refunded',
          refundReference: record.reference
        },
        $push: {
          history: {
            status: 'Refunded',
            date: new Date()
          }
        }
      }, {
        session
      });
    });
  } finally {
    await session.endSession();
  }
  // A previous process may have stopped after applying the ledger but before
  // cancelling the order and releasing inventory.
  if (!order) order = await Order.findById(record.order);
  if (order && order.paymentStatus === 'refunded' && ['Pending', 'Confirmed', 'Processing', 'Packed'].includes(order.status)) await changeOrderStatus(order._id, 'Cancelled');
}
