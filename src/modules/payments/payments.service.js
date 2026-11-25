import crypto from 'node:crypto';
import { Setting, Order } from '../../models.js';
import { decrypt, encrypt, equalHex, fail } from '../../middlewares/auth.middleware.js';
import { config } from '../../config/env.js';
export async function integrations() {
  const stored = (await Setting.findOne({
    key: 'integrations'
  }))?.value || {};
  const envKeys = {
    razorpayKeyId: 'RAZORPAY_KEY_ID',
    razorpayKeySecret: 'RAZORPAY_KEY_SECRET',
    razorpayWebhookSecret: 'RAZORPAY_WEBHOOK_SECRET',
    stripeSecretKey: 'STRIPE_SECRET_KEY',
    stripeWebhookSecret: 'STRIPE_WEBHOOK_SECRET',
    cloudinaryCloudName: 'CLOUDINARY_CLOUD_NAME',
    cloudinaryApiKey: 'CLOUDINARY_API_KEY',
    cloudinaryApiSecret: 'CLOUDINARY_API_SECRET'
  };
  for (const [key, env] of Object.entries(envKeys)) if (!stored[key] && process.env[env]) stored[key] = encrypt(process.env[env]);
  return stored;
}
export async function publicPayments() {
  const site = (await Setting.findOne({
      key: 'site'
    }))?.value || {},
    keys = await integrations();
  return {
    provider: site.paymentProvider || 'cod',
    codEnabled: site.codEnabled !== false,
    razorpayConfigured: !!(keys.razorpayKeyId && keys.razorpayKeySecret),
    stripeConfigured: !!keys.stripeSecretKey
  };
}
async function providerFetch(url, options) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(20000)
  });
  const body = await response.json();
  if (!response.ok) fail(502, 'The payment provider could not start checkout. Please try again or choose cash on delivery.');
  return body;
}
export async function beginPayment(order, user) {
  if (order.paymentMethod === 'cod') return { provider: 'cod' };
  const lock = await Order.updateOne({ _id: order._id, $or: [{ 'paymentSetupAt': null }, { 'paymentSetupAt': { $lt: new Date(Date.now() - 60000) } }] }, { $set: { 'paymentSetupAt': new Date() } });
  if (!lock.modifiedCount) fail(409, 'Payment setup is already in progress. Please wait before retrying this order.');
  try { return await setupPayment(order, user); } finally { await Order.updateOne({ _id: order._id }, { $unset: { 'paymentSetupAt': '' } }); }
}
async function setupPayment(order, user) {
  const keys = await integrations();
  if (order.paymentMethod === 'razorpay') {
    if (!keys.razorpayKeyId || !keys.razorpayKeySecret) fail(503, 'Razorpay is not configured.');
    const body = order.payment?.gatewayOrderId ? {
      id: order.payment.gatewayOrderId
    } : await providerFetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(decrypt(keys.razorpayKeyId) + ':' + decrypt(keys.razorpayKeySecret)).toString('base64'),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        amount: order.total * 100,
        currency: 'INR',
        receipt: order.number,
        notes: {
          orderId: String(order._id)
        }
      })
    });
    order.payment = {
      provider: 'razorpay',
      gatewayOrderId: body.id,
      expiresAt: order.payment?.expiresAt || new Date(Date.now() + 30 * 60000)
    };
    await order.save();
    return {
      provider: 'razorpay',
      key: decrypt(keys.razorpayKeyId),
      orderId: body.id,
      amount: order.total * 100,
      currency: 'INR',
      name: (await Setting.findOne({
        key: 'site'
      }))?.value.brand || 'Nooré',
      prefill: {
        name: user.name,
        email: user.contactEmail || user.email,
        contact: order.address.phone
      }
    };
  }
  if (order.paymentMethod === 'stripe') {
    if (!keys.stripeSecretKey) fail(503, 'Stripe is not configured.');
    const params = new URLSearchParams({
      mode: 'payment',
      success_url: config.clientUrl + '/payment/success?order=' + order._id,
      cancel_url: config.clientUrl + '/payment/cancel?order=' + order._id,
      customer_email: user.contactEmail || user.email,
      'line_items[0][price_data][currency]': 'inr',
      'line_items[0][price_data][product_data][name]': 'Nooré order ' + order.number,
      'line_items[0][price_data][unit_amount]': String(order.total * 100),
      'line_items[0][quantity]': '1',
      'metadata[orderId]': String(order._id),
      'payment_intent_data[metadata][orderId]': String(order._id),
      expires_at: String(Math.floor(Date.now() / 1000) + 1800)
    });
    const body = await providerFetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + decrypt(keys.stripeSecretKey),
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': String(order._id)
      },
      body: params
    });
    order.payment = {
      provider: 'stripe',
      sessionId: body.id,
      expiresAt: new Date(body.expires_at * 1000)
    };
    await order.save();
    return {
      provider: 'stripe',
      url: body.url
    };
  }
  return {
    provider: 'cod'
  };
}
export async function markPaid(orderId, provider, paymentId, amount, currency) {
  const order = await Order.findById(orderId);
  if (!order || order.paymentMethod !== provider) fail(400, 'Payment does not match the order.');
  if (amount !== order.total * 100 || currency.toUpperCase() !== 'INR') fail(400, 'Payment amount or currency does not match.');
  if (order.paymentStatus === 'refunded') return order;
  if (order.status === 'Cancelled') fail(409, 'This order was cancelled. Contact the studio to resolve this payment.');
  await Order.updateOne({
    _id: orderId,
    paymentStatus: 'pending'
  }, {
    $set: {
      paymentStatus: 'paid',
      'payment.paymentId': paymentId
    },
    $push: {
      timeline: {
        status: 'Payment received',
        date: new Date()
      }
    }
  });
  return Order.findById(orderId);
}
export async function verifyRazorpay(order, payload) {
  const keys = await integrations();
  if (order.paymentMethod !== 'razorpay' || payload.razorpay_order_id !== order.payment.gatewayOrderId) fail(400, 'Payment order mismatch.');
  const secret = decrypt(keys.razorpayKeySecret),
    expected = crypto.createHmac('sha256', secret).update(order.payment.gatewayOrderId + '|' + payload.razorpay_payment_id).digest('hex');
  if (!equalHex(payload.razorpay_signature, expected)) fail(400, 'Payment signature is invalid.');
  const payment = await providerFetch('https://api.razorpay.com/v1/payments/' + encodeURIComponent(payload.razorpay_payment_id), {
    headers: {
      Authorization: 'Basic ' + Buffer.from(decrypt(keys.razorpayKeyId) + ':' + secret).toString('base64')
    }
  });
  if (payment.order_id !== order.payment.gatewayOrderId || payment.status !== 'captured') fail(409, 'Payment is not captured yet. Your order will update when the provider confirms it.');
  return markPaid(order._id, 'razorpay', payment.id, payment.amount, payment.currency);
}
export async function refreshStripe(order) {
  if (order.paymentMethod !== 'stripe' || !order.payment.sessionId) return order;
  const keys = await integrations();
  const session = await providerFetch('https://api.stripe.com/v1/checkout/sessions/' + encodeURIComponent(order.payment.sessionId), {
    headers: {
      Authorization: 'Bearer ' + decrypt(keys.stripeSecretKey)
    }
  });
  if (session.payment_status === 'paid') return markPaid(order._id, 'stripe', session.payment_intent, session.amount_total, session.currency);
  return order;
}
export async function webhook(req, res) {
  const keys = await integrations(),
    raw = req.body;
  try {
    if (req.params.provider === 'stripe') {
      if (!keys.stripeWebhookSecret) fail(503, 'Webhook is not configured.');
      const signature = req.headers['stripe-signature'] || '',
        timestamp = signature.split(',').find(p => p.startsWith('t='))?.slice(2),
        signatures = signature.split(',').filter(p => p.startsWith('v1=')).map(p => p.slice(3));
      if (!timestamp || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) fail(400, 'Expired webhook.');
      const expected = crypto.createHmac('sha256', decrypt(keys.stripeWebhookSecret)).update(timestamp + '.').update(raw).digest('hex');
      if (!signatures.some(s => equalHex(s, expected))) fail(400, 'Invalid webhook signature.');
      const event = JSON.parse(raw.toString());
      if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
        const s = event.data.object;
        if (s.payment_status === 'paid') await markPaid(s.metadata.orderId, 'stripe', s.payment_intent, s.amount_total, s.currency);
      }
    } else if (req.params.provider === 'razorpay') {
      if (!keys.razorpayWebhookSecret) fail(503, 'Webhook is not configured.');
      const expected = crypto.createHmac('sha256', decrypt(keys.razorpayWebhookSecret)).update(raw).digest('hex');
      if (!equalHex(req.headers['x-razorpay-signature'], expected)) fail(400, 'Invalid webhook signature.');
      const event = JSON.parse(raw.toString());
      if (event.event === 'payment.captured') {
        const p = event.payload.payment.entity,
          o = await Order.findOne({
            'payment.gatewayOrderId': p.order_id
          });
        if (o) await markPaid(o._id, 'razorpay', p.id, p.amount, p.currency);
      }
    } else fail(404, 'Unknown provider.');
    res.json({
      received: true
    });
  } catch (error) {
    res.status(error.status || 400).json({
      error: error.message
    });
  }
}
