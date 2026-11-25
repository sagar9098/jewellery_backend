import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Product, Order, Coupon, Carrier, Setting, User } from '../../models.js';
import { orderNotice } from '../operations/notification.service.js';
import { InventoryTransaction, Notification } from '../operations/operations.model.js';
import { storePolicy } from '../operations/catalog.service.js';
import { fail } from '../../middlewares/auth.middleware.js';
export function rentalPeriod(start, end, policy) {
  const a = new Date(start),
    b = new Date(end),
    today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start || '') || !/^\d{4}-\d{2}-\d{2}$/.test(end || '') || !Number.isFinite(a.getTime()) || !Number.isFinite(b.getTime()) || a < today) fail(400, 'Choose valid future rental dates.');
  if (a.toISOString().slice(0, 10) !== start || b.toISOString().slice(0, 10) !== end) fail(400, 'Choose valid calendar dates.');
  const days = Math.round((b - a) / 86400000);
  if (days < policy.minDays || days > policy.maxDays) fail(400, `Rental duration must be ${policy.minDays}-${policy.maxDays} days.`);
  return {
    startDate: a,
    endDate: b,
    rentalDays: days
  };
}
async function bookedQuantity(product, size, start, end, session, variantSku) {
  const query = {
    status: {
      $nin: ['Cancelled', 'Returned']
    },
    items: {
      $elemMatch: {
        product,
        size,
        mode: 'rent',
        ...(start ? {
          startDate: {
            $lt: end
          },
          endDate: {
            $gt: start
          }
        } : {
          endDate: {
            $gt: new Date()
          }
        })
      }
    }
  };
  let cursor = Order.find(query);
  if (session) cursor = cursor.session(session);
  const orders = await cursor;
  return orders.flatMap(o => o.items).filter(i => String(i.product) === String(product) && i.size === size && (!variantSku || !i.variantSku || i.variantSku === variantSku) && i.mode === 'rent' && (start ? i.startDate < end && i.endDate > start : i.endDate > new Date())).reduce((sum, i) => sum + i.quantity, 0);
}
export async function calculateCart(items, couponCode, carrierId, pincode) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 30) fail(400, 'Your bag must contain between 1 and 30 items.');
  let subtotal = 0,
    depositAmount = 0;
  const result = [];
  for (const item of items) {
    if (!mongoose.isValidObjectId(item.product) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10) fail(400, 'Invalid product or quantity.');
    const p = await Product.findOne({
      _id: item.product,
      active: true
    });
    if (!p) fail(400, 'An item is no longer available.');
    const mode = item.mode || 'sale';
    if (p.offerType !== mode && p.offerType !== 'both') fail(400, `${p.name} is not available for ${mode === 'rent' ? 'rent' : 'sale'}.`);
    const v = p.variants.find(v => item.variantSku ? v.sku === item.variantSku && v.size === item.size : v.size === item.size);
    if (!v) fail(409, 'This size is unavailable.');
    const period = mode === 'rent' ? rentalPeriod(item.startDate, item.endDate, p.rental) : {};
    const booked = await bookedQuantity(p._id, item.size, period.startDate, period.endDate, undefined, item.variantSku);
    if (v.stock - booked < item.quantity) fail(409, `${p.name} in size ${item.size} is unavailable${mode === 'rent' ? ' for these dates' : ''}.`);
    const price = mode === 'rent' ? p.rental.price : v.price || p.price,
      deposit = mode === 'rent' ? p.rental.deposit : 0;
    result.push({
      product: p._id,
      name: p.name,
      slug: p.slug,
      image: v.images?.[0] || p.images[0],
      size: item.size, variantSku: v.sku, color: v.color || p.color,
      quantity: item.quantity,
      price,
      mode,
      ...period,
      deposit
    });
    subtotal += price * item.quantity * (period.rentalDays || 1);
    depositAmount += deposit * item.quantity;
  }
  let discount = 0,
    coupon = '';
  if (couponCode) {
    const c = await Coupon.findOne({
      code: couponCode.trim().toUpperCase(),
      active: true
    });
    if (!c || c.expiresAt && c.expiresAt < Date.now()) fail(400, 'This coupon is invalid or has expired.');
    if (subtotal < c.minimum) fail(400, `This coupon requires a minimum of INR ${c.minimum}.`);
    discount = Math.min(Math.round(subtotal * c.percent / 100), c.maxDiscount || subtotal);
    coupon = c.code;
  }
  const all = await Carrier.find({
      enabled: true
    }),
    valid = all.filter(c => !c.pincodePrefixes.length || c.pincodePrefixes.some(p => String(pincode || '').startsWith(p)));
  if (!valid.length) fail(400, 'No delivery service is available for this address.');
  const carrier = carrierId ? valid.find(c => String(c._id) === carrierId) : valid[0];
  if (!carrier) fail(400, 'The selected delivery service is unavailable.');
  const policy = await storePolicy();
  if (policy.maintenance) fail(503, policy.maintenanceMessage);
  const taxBase = subtotal - discount;
  const tax = Math.round(policy.taxIncluded ? taxBase - taxBase / (1 + policy.taxRate / 100) : taxBase * policy.taxRate / 100);
  const shipping = carrier.freeAbove > 0 && subtotal - discount >= carrier.freeAbove ? 0 : carrier.fee;
  return {
    items: result,
    subtotal, tax, taxRate: policy.taxRate, taxIncluded: policy.taxIncluded,
    discount,
    coupon,
    depositAmount,
    depositStatus: depositAmount ? 'held' : 'none',
    shipping,
    total: subtotal - discount + shipping + depositAmount + (policy.taxIncluded ? 0 : tax),
    carrier: carrier._id,
    carrierName: carrier.name,
    trackingUrl: carrier.trackingUrl,
    carrierCod: carrier.cod
  };
}
export async function createOrder(user, payload) {
  const existing = await Order.findOne({
    user: user._id,
    requestId: payload.requestId
  });
  if (existing) {
    if (existing.status === 'Cancelled') fail(409, 'This checkout was cancelled or expired. Refresh checkout to place a new order.');
    if (payload.expectedTotal !== undefined && payload.expectedTotal !== existing.total) fail(409, 'This order was already created with a different total. Review it in My Orders.');
    return existing;
  }
  const quote = await calculateCart(payload.items, payload.coupon, payload.carrierId, payload.address.pincode);
  if (payload.expectedTotal !== undefined && payload.expectedTotal !== quote.total) fail(409, 'Your order total changed. Please review checkout again.');
  if (payload.paymentMethod === 'cod' && !quote.carrierCod) fail(400, 'This delivery service does not offer cash on delivery.');
  const {
    carrierCod,
    ...snapshot
  } = quote;
  const site = (await Setting.findOne({ key: 'site' }))?.value || {};
  const seller = { brand: site.brand, contact: site.contact, commerce: { gstin: site.commerce?.gstin || '' } };
  const newOrderId = new mongoose.Types.ObjectId();
  let order;
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const reservedHere = [];
      for (const line of snapshot.items) {
        const p = await Product.findOne({
            _id: line.product,
            active: true
          }).session(session),
          v = p?.variants.find(v => line.variantSku ? v.sku === line.variantSku : v.size === line.size);
        const reserved = await bookedQuantity(line.product, line.size, line.mode === 'rent' ? line.startDate : undefined, line.endDate, session, line.variantSku);
        const own = reservedHere.filter(i => String(i.product) === String(line.product) && i.size === line.size && (!line.variantSku || !i.variantSku || i.variantSku === line.variantSku) && (line.mode === 'sale' || i.mode === 'rent' && i.startDate < line.endDate && i.endDate > line.startDate)).reduce((n, i) => n + i.quantity, 0);
        if (v && (line.mode === 'rent' ? p.rental.price : v.price || p.price) !== line.price) fail(409, 'The product price changed. Please review checkout.');
        if (!v || v.stock - reserved - own < line.quantity) fail(409, 'Availability changed. Please choose another size or rental period.');
        const update = line.mode === 'rent' ? {
          $inc: {
            rentalVersion: 1, __v: 1
          }
        } : {
          $inc: {
            'variants.$.stock': -line.quantity, __v: 1
          }
        };
        const updated = await Product.updateOne({
          _id: line.product,
          active: true,
          variants: {
            $elemMatch: {
              ...(line.variantSku ? { sku: line.variantSku } : { size: line.size }),
              stock: {
                $gte: line.quantity
              }
            }
          }
        }, update, {
          session
        });
        if (updated.modifiedCount !== 1) fail(409, 'This product is no longer available.');
        await InventoryTransaction.create([{ product: line.product, sku: line.variantSku, size: line.size, delta: line.mode === 'rent' ? 0 : -line.quantity, reason: line.mode === 'rent' ? 'rental reserved' : 'order reserved', order: newOrderId, actor: user._id }], { session });
        if (line.mode === 'rent') reservedHere.push(line);
      }
      [order] = await Order.create([{
        _id: newOrderId, ...snapshot, seller,
        address: payload.address, billingAddress: payload.billingAddress || payload.address,
        user: user._id,
        number: 'NOOR' + Date.now().toString().slice(-9) + crypto.randomInt(100, 999),
        requestId: payload.requestId,
        paymentMethod: payload.paymentMethod,
        payment: {
          provider: payload.paymentMethod,
          expiresAt: payload.paymentMethod === 'cod' ? undefined : new Date(Date.now() + 30 * 60000)
        },
        timeline: [{
          status: 'Processing',
          date: new Date()
        }]
      }], {
        session
      });
    });
  } catch (error) {
    if (error.code === 11000) {
      const found = await Order.findOne({
        user: user._id,
        requestId: payload.requestId
      });
      if (found) return found;
    }
    throw error;
  } finally {
    await session.endSession();
  }
  await orderNotice(user,order,'Your order has been received by the studio.');
  return order;
}
export async function changeOrderStatus(id, status, extra = {}) {
  let output;
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const order = await Order.findById(id).session(session);
      if (!order) fail(404, 'Order not found.');
      const next = {
        Pending: ['Confirmed', 'Processing', 'Cancelled'],
        Confirmed: ['Processing', 'Packed', 'Shipped', 'Cancelled'],
        Processing: ['Packed', 'Shipped', 'Cancelled'],
        Packed: ['Shipped', 'Cancelled'],
        'Out for Delivery': ['Delivered'],
        Shipped: ['Out for Delivery', 'Delivered'],
        Delivered: order.items.some(i => i.mode === 'rent') ? ['Returned'] : [],
        Returned: [],
        Cancelled: []
      };
      if (status !== order.status && !(next[order.status] || []).includes(status)) fail(400, 'This order status transition is not available.');
      if (['Shipped', 'Out for Delivery', 'Delivered'].includes(status) && order.paymentMethod !== 'cod' && order.paymentStatus !== 'paid') fail(400, 'Payment must be confirmed before shipping.');
      if (status === 'Cancelled' && order.paymentStatus === 'paid') fail(400, 'A paid order needs a provider refund before cancellation.');
      if(status==='Cancelled'&&order.status!=='Cancelled')for(const line of order.items)if(line.mode!=='rent'){
        await Product.updateOne({_id:line.product,...(line.variantSku?{'variants.sku':line.variantSku}:{'variants.size':line.size})},{$inc:{'variants.$.stock':line.quantity,__v:1}},{session});
        await InventoryTransaction.create([{product:line.product,sku:line.variantSku,size:line.size,delta:line.quantity,reason:'order cancelled',order:order._id}],{session});
      }      if (status !== order.status) order.timeline.push({
        status,
        date: new Date()
      });
      order.status = status;
      if (status === 'Delivered' && order.paymentMethod === 'cod') order.paymentStatus = 'paid';
      if (status === 'Returned' && order.depositAmount) order.depositStatus = 'refund_pending';
      Object.assign(order, extra);
      output = await order.save({
        session
      });
    });
  } finally {
    await session.endSession();
  }
  const recipient = await User.findById(output.user);
  if (recipient) await orderNotice(recipient,output,'Your order is now '+output.status+'.');
  return output;
}
export async function expireReservations() {
  const stale = await Order.find({
    status: 'Processing',
    paymentMethod: {
      $ne: 'cod'
    },
    paymentStatus: 'pending',
    'payment.expiresAt': {
      $lt: new Date()
    }
  });
  for (const order of stale) await changeOrderStatus(order._id, 'Cancelled', {
    notes: 'Payment window expired; stock released.'
  });
}
