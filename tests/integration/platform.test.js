import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import crypto from 'node:crypto';
import { app } from '../../src/app.js';
import { connectDatabase, closeDatabase } from '../../src/config/database.js';
import { seedDatabase } from '../../src/shared/seeds/catalog.seed.js';
import { Product, User, Order, Setting } from '../../src/models.js';
import { AuthToken, InventoryTransaction, Notification, ReturnRequest } from '../../src/modules/operations/operations.model.js';
const admin = request.agent(app),
  customer = request.agent(app);
let product, carrier, customerId;
const address = {
  name: 'Sagar Patel',
  phone: '9876543210',
  line1: '123 Green Park',
  line2: '',
  city: 'Mumbai',
  state: 'Maharashtra',
  pincode: '400053'
};
before(async () => {
  await connectDatabase({
    test: true
  });
  await seedDatabase();
  await Promise.all([Product.init(), User.init(), AuthToken.init(), ReturnRequest.init()]);
  assert.equal((await admin.post('/api/auth/login').send({
    email: 'admin@noore.local',
    password: 'NooreStudio!2026'
  })).status, 200);
  const user = await customer.post('/api/auth/login').send({
    email: 'sagar@example.com',
    password: 'Sagar@1234'
  });
  customerId = user.body.id;
  carrier = (await request(app).get('/api/carriers')).body[0];
  const p = (await admin.get('/api/admin/products')).body[0];
  const {
    _id,
    __v,
    createdAt,
    updatedAt,
    ...template
  } = p;
  const result = await admin.post('/api/admin/products').send({
    ...template,
    name: 'Variant test outfit',
    slug: 'variant-test-outfit',
    brand: 'Studio Test',
    audience: 'Kids',
    price: 1000,
    compareAt: 2000,
    variants: [{
      size: 'M',
      color: 'Red',
      sku: 'TEST-RED-M',
      stock: 2,
      price: 1200
    }, {
      size: 'M',
      color: 'Blue',
      sku: 'TEST-BLUE-M',
      stock: 3,
      price: 1500
    }]
  });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  product = result.body;
}, {
  timeout: 120000
});
after(closeDatabase);
const orderBody = (sku = 'TEST-BLUE-M') => ({
  items: [{
    product: product._id,
    size: 'M',
    variantSku: sku,
    quantity: 1
  }],
  address,
  carrierId: carrier._id,
  paymentMethod: 'cod',
  requestId: crypto.randomUUID()
});
test('guest checkout never takes over an existing email account, snapshots billing and server tax', async () => {
  const guest = request.agent(app);
  const before = await User.findOne({
    email: 'sagar@example.com'
  });
  const response = await guest.post('/api/auth/guest').send({
    name: 'Guest shopper',
    email: 'sagar@example.com'
  });
  assert.equal(response.status, 201);
  assert.notEqual(response.body.id, String(before._id));
  assert.equal(response.body.guest, true);
  assert.equal((await guest.get('/api/orders')).body.length, 0);
  const old = (await Setting.findOne({
    key: 'site'
  })).value;
  await Setting.updateOne({
    key: 'site'
  }, {
    $set: {
      'value.commerce': {
        taxRate: 10,
        taxIncluded: false
      }
    }
  });
  try {
    const result = await guest.post('/api/orders').send({
      ...orderBody(),
      billingAddress: {
        ...address,
        name: 'Billing buyer'
      },
      expectedTotal: 1650
    });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    assert.equal(result.body.order.items[0].price, 1500);
    assert.equal(result.body.order.tax, 150);
    assert.equal(result.body.order.total, 1650);
    assert.equal(result.body.order.billingAddress.name, 'Billing buyer');
    assert.equal((await customer.get('/api/orders/' + result.body.order._id)).status, 404);
  } finally {
    await Setting.updateOne({
      key: 'site'
    }, {
      $set: {
        value: old
      }
    });
  }
});
test('SKU variants drive search facets, size/brand/stock filters and deterministic sort modes', async () => {
  const facets = (await request(app).get('/api/catalog/facets')).body;
  assert.ok(facets.brands.includes('Studio Test'));
  const result = await request(app).get('/api/products?brand=Studio%20Test&size=M&inStock=true&audience=Kids&sort=discount');
  assert.equal(result.status, 200);
  assert.equal(result.body.products.length, 1);
  assert.equal(result.body.products[0].slug, product.slug);
  assert.equal((await request(app).get('/api/products?rating=invalid')).status, 400);
  assert.equal((await request(app).get('/api/search/suggestions?q=Variant')).body[0].slug, product.slug);
});
test('category hierarchy rejects cycles and attributes remain archived instead of deleted', async () => {
  const a = (await admin.post('/api/admin/categories').send({
    name: 'Children',
    slug: 'children',
    audience: 'Kids'
  })).body;
  const b = (await admin.post('/api/admin/categories').send({
    name: 'Occasion',
    slug: 'children-occasion',
    audience: 'Kids',
    parent: a._id
  })).body;
  assert.ok(b._id);
  assert.equal((await admin.put('/api/admin/categories/' + a._id).send({
    ...a,
    parent: b._id
  })).status, 400);
  const attribute = await admin.post('/api/admin/attributes').send({
    kind: 'size',
    name: 'Age 6',
    value: '6 years'
  });
  assert.equal(attribute.status, 201);
  assert.equal((await admin.delete('/api/admin/attributes/' + attribute.body._id)).status, 200);
  assert.equal((await request(app).get('/api/catalog/facets')).body.attributes.some(a => a.name === 'Age 6'), false);
});
test('inventory changes are atomic, logged and reject negative stock; stale product edits conflict', async () => {
  const current = (await admin.get('/api/admin/products')).body.find(p => p._id === product._id);
  const response = await admin.post('/api/admin/inventory').send({
    product: product._id,
    sku: 'TEST-RED-M',
    delta: 2,
    reason: 'Incoming stock received'
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.variants.find(v => v.sku === 'TEST-RED-M').stock, 4);
  assert.equal((await admin.post('/api/admin/inventory').send({
    product: product._id,
    sku: 'TEST-RED-M',
    delta: -100,
    reason: 'Invalid stock adjustment'
  })).status, 409);
  assert.equal((await admin.put('/api/admin/products/' + product._id).send(current)).status, 409);
  assert.ok(await InventoryTransaction.exists({
    product: product._id,
    reason: 'Incoming stock received'
  }));
});
test('concurrent SKU checkout prevents overselling and repeated request IDs preserve stock', async () => {
  await Product.updateOne({
    _id: product._id,
    'variants.sku': 'TEST-BLUE-M'
  }, {
    $set: {
      'variants.$.stock': 1
    }
  });
  const a = orderBody(),
    b = orderBody();
  const results = await Promise.all([customer.post('/api/orders').send(a), customer.post('/api/orders').send(b)]);
  assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
  const first = results[0].status === 201 ? a : b;
  const repeat = await customer.post('/api/orders').send(first);
  assert.equal(repeat.status, 201);
  assert.equal((await Product.findById(product._id)).variants.find(v => v.sku === 'TEST-BLUE-M').stock, 0);
});
test('only a delivered purchaser can review; moderation controls the public aggregate', async () => {
  const result = await customer.post('/api/orders').send(orderBody('TEST-RED-M'));
  assert.equal(result.status, 201);
  const order = result.body.order;
  assert.equal((await customer.post('/api/products/' + product._id + '/reviews').send({
    rating: 4,
    title: 'Beautiful outfit',
    body: 'A lovely celebration outfit.'
  })).status, 403);
  await admin.put('/api/admin/orders/' + order._id).send({
    status: 'Shipped'
  });
  await admin.put('/api/admin/orders/' + order._id).send({
    status: 'Delivered'
  });
  const review = await customer.post('/api/products/' + product._id + '/reviews').send({
    rating: 4,
    title: 'Beautiful outfit',
    body: 'A lovely celebration outfit.'
  });
  assert.equal(review.status, 201);
  assert.equal((await request(app).get('/api/products/' + product._id + '/reviews')).body.length, 0);
  assert.equal((await admin.put('/api/admin/reviews/' + review.body._id).send({
    status: 'approved'
  })).status, 200);
  assert.equal((await request(app).get('/api/products/' + product._id + '/reviews')).body.length, 1);
  assert.equal((await Product.findById(product._id)).rating, 4);
});
test('return/exchange eligibility, owner checks, status transitions and stock effects are enforced', async () => {
  const order = await Order.findOne({
    user: customerId,
    status: 'Delivered',
    'items.product': product._id
  });
  const body = {
    order: String(order._id),
    itemIndex: 0,
    quantity: 1,
    type: 'exchange',
    reason: 'Please exchange the size and color',
    replacementSku: 'TEST-BLUE-M'
  };
  assert.equal((await customer.post('/api/account/returns').send(body)).status, 409);
  await admin.post('/api/admin/inventory').send({
    product: product._id,
    sku: 'TEST-BLUE-M',
    delta: 2,
    reason: 'Exchange stock replenished'
  });
  const result = await customer.post('/api/account/returns').send(body);
  assert.equal(result.status, 201, JSON.stringify(result.body));
  assert.equal((await customer.post('/api/account/returns').send(body)).status, 409);
  const url = '/api/admin/returns/' + result.body._id;
  assert.equal((await admin.put(url).send({
    status: 'Replacement Shipped',
    replacementTracking: 'TRACK123'
  })).status, 400);
  for (const status of ['Approved', 'Received', 'Quality Passed']) assert.equal((await admin.put(url).send({
    status
  })).status, 200);
  const stock = (await Product.findById(product._id)).variants.find(v => v.sku === 'TEST-BLUE-M').stock;
  assert.equal((await admin.put(url).send({
    status: 'Replacement Shipped',
    replacementTracking: 'TRACK123'
  })).status, 200);
  assert.equal((await Product.findById(product._id)).variants.find(v => v.sku === 'TEST-BLUE-M').stock, stock - 1);
  assert.equal((await admin.put(url).send({
    status: 'Quality Passed'
  })).status, 400);
  const other = request.agent(app);
  await other.post('/api/auth/guest').send({
    name: 'Other shopper',
    email: 'other@example.com'
  });
  assert.equal((await other.post('/api/account/returns/' + result.body._id + '/cancel')).status, 400);
});
test('invoice and notifications enforce ownership; new fulfilment statuses reach the customer', async () => {
  const order = await Order.findOne({
    user: customerId,
    status: 'Processing'
  });
  assert.ok(order);
  const invoice = await customer.get('/api/orders/' + order._id + '/invoice');
  assert.equal(invoice.status, 200);
  assert.ok(invoice.text.includes(order.number));
  assert.ok(!invoice.text.includes('passwordHash'));
  assert.equal((await request(app).get('/api/orders/' + order._id + '/invoice')).status, 401);
  assert.ok((await customer.get('/api/account/notifications')).body.items.length > 0);
  const record = await Notification.findOne({
    user: customerId
  });
  assert.equal((await customer.put('/api/account/notifications/' + record._id)).status, 200);
  for (const status of ['Packed', 'Shipped', 'Out for Delivery', 'Delivered']) assert.equal((await admin.put('/api/admin/orders/' + order._id).send({
    status
  })).status, 200);
});
test('email reset tokens are hashed, single-use and revoke existing sessions; OTP has attempt limits', async () => {
  const agent = request.agent(app),
    mail = [];
  await agent.post('/api/auth/register').send({
    name: 'Recovery shopper',
    email: 'recovery@example.com',
    password: 'OriginalPassword123'
  });
  const originalFetch = globalThis.fetch;
  process.env.RESEND_API_KEY = 'test-only';
  process.env.MAIL_FROM = 'test@example.com';
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    mail.push(JSON.parse(options.body));
    return new Response(JSON.stringify({
      id: 'mock-mail'
    }), {
      status: 200
    });
  };
  try {
    const forgot = await request(app).post('/api/auth/forgot-password').send({
      email: 'recovery@example.com'
    });
    assert.equal(forgot.status, 200);
    assert.equal((await request(app).post('/api/auth/forgot-password').send({
      email: 'unknown@example.com'
    })).body.message, forgot.body.message);
    const token = mail[0].text.match(/token=([a-f0-9]{64})/)[1];
    assert.ok(!JSON.stringify(await AuthToken.find()).includes(token));
    assert.equal((await request(app).post('/api/auth/reset-password').send({
      token,
      password: 'NewPassword123!'
    })).status, 200);
    assert.equal((await agent.get('/api/auth/me')).status, 401);
    assert.equal((await request(app).post('/api/auth/reset-password').send({
      token,
      password: 'AnotherPassword123!'
    })).status, 400);
    assert.equal((await agent.post('/api/auth/login').send({
      email: 'recovery@example.com',
      password: 'NewPassword123!'
    })).status, 200);
    await agent.post('/api/auth/verification');
    const first = mail.at(-1).text.match(/\b\d{6}\b/)[0];
    for (let i = 0; i < 5; i++) assert.equal((await agent.post('/api/auth/verify-email').send({
      code: first === '111111' ? '222222' : '111111'
    })).status, 400);
    assert.equal((await agent.post('/api/auth/verify-email').send({
      code: first
    })).status, 400);
    await agent.post('/api/auth/verification');
    const code = mail.at(-1).text.match(/\b\d{6}\b/)[0];
    const verified = await agent.post('/api/auth/verify-email').send({
      code
    });
    assert.equal(verified.status, 200);
    assert.equal(verified.body.emailVerified, true);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.RESEND_API_KEY;
    delete process.env.MAIL_FROM;
  }
});
test('staff access is scoped, cannot manage staff or integration secrets and can be revoked', async () => {
  const created = await admin.post('/api/admin/staff').send({
    name: 'Inventory colleague',
    email: 'staff@example.com',
    password: 'StaffPassword123!',
    permissions: ['inventory', 'products']
  });
  assert.equal(created.status, 201);
  const staff = request.agent(app);
  await staff.post('/api/auth/login').send({
    email: 'staff@example.com',
    password: 'StaffPassword123!'
  });
  assert.equal((await staff.get('/api/admin/products')).status, 200);
  assert.equal((await staff.get('/api/admin/orders')).status, 403);
  assert.equal((await staff.get('/api/admin/staff')).status, 403);
  assert.equal((await staff.put('/api/admin/integrations').send({
    stripeSecretKey: 'never-store'
  })).status, 403);
  await admin.put('/api/admin/staff/' + created.body.id).send({
    disabled: true,
    permissions: []
  });
  assert.equal((await staff.get('/api/auth/me')).status, 401);
});
test('maintenance stops checkout and reports use selected date ranges', async () => {
  const original = (await Setting.findOne({
    key: 'site'
  })).value;
  await Setting.updateOne({
    key: 'site'
  }, {
    $set: {
      'value.commerce': {
        maintenance: true,
        maintenanceMessage: 'Back soon'
      }
    }
  });
  try {
    assert.equal((await customer.post('/api/checkout/quote').send({
      items: orderBody('TEST-RED-M').items
    })).status, 503);
  } finally {
    await Setting.updateOne({
      key: 'site'
    }, {
      $set: {
        value: original
      }
    });
  }
  const report = await admin.get('/api/admin/reports?from=2020-01-01&to=2099-01-01');
  assert.equal(report.status, 200);
  assert.ok(report.body.orders > 0);
  assert.ok(report.body.bestSellers.length > 0);
  assert.equal((await admin.get('/api/admin/reports?from=2099-01-01&to=2020-01-01')).status, 400);
});
test('provider refunds are disabled by default, use stable idempotency keys and only complete on confirmation', async () => {
  const placed = await customer.post('/api/orders').send(orderBody('TEST-RED-M'));
  assert.equal(placed.status, 201);
  const order = await Order.findById(placed.body.order._id);
  order.paymentMethod = 'stripe';
  order.paymentStatus = 'paid';
  order.payment.paymentId = 'pi_test_refund';
  await order.save();
  const payload = {
    order: String(order._id),
    reason: 'Customer requested cancellation before dispatch'
  };
  assert.equal((await customer.post('/api/orders/' + order._id + '/cancellation-request').send({
    reason: payload.reason
  })).status, 201);
  assert.equal((await admin.post('/api/admin/refunds').send(payload)).status, 503);
  await admin.put('/api/admin/integrations').send({
    stripeSecretKey: 'sk_test_mock_only'
  });
  const originalFetch = globalThis.fetch;
  let calls = 0,
    key;
  process.env.ENABLE_PROVIDER_REFUNDS = 'true';
  globalThis.fetch = async (url, options) => {
    calls++;
    if (options.method === 'POST') {
      assert.equal(url, 'https://api.stripe.com/v1/refunds');
      assert.equal(options.body.get('amount'), String(order.total * 100));
      key = options.headers['Idempotency-Key'];
      assert.match(key, /^refund-/);
      return new Response(JSON.stringify({
        id: 're_mock_test', amount: order.total * 100, payment_intent: 'pi_test_refund', currency: 'inr',
        status: 'pending'
      }), {
        status: 200
      });
    }
    assert.equal(url, 'https://api.stripe.com/v1/refunds/re_mock_test');
    return new Response(JSON.stringify({
      id: 're_mock_test', amount: order.total * 100, payment_intent: 'pi_test_refund', currency: 'inr',
      amount: order.total * 100,
      status: 'succeeded'
    }), {
      status: 200
    });
  };
  try {
    const response = await admin.post('/api/admin/refunds').send(payload);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.status, 'pending');
    assert.equal((await Order.findById(order._id)).paymentStatus, 'paid');
    const sync = await admin.post('/api/admin/refunds/' + response.body._id + '/refresh');
    assert.equal(sync.status, 200);
    assert.equal(sync.body.status, 'succeeded');
    const refunded = await Order.findById(order._id);
    assert.equal(refunded.paymentStatus, 'refunded');
    assert.equal(refunded.status, 'Cancelled');
    assert.equal((await admin.post('/api/admin/refunds').send(payload)).status, 200);
    assert.equal(calls, 2);
    const {
      markPaid
    } = await import('../../src/modules/payments/payments.service.js');
    assert.equal((await markPaid(order._id, 'stripe', 'pi_test_refund', order.total * 100, 'INR')).paymentStatus, 'refunded');
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.ENABLE_PROVIDER_REFUNDS;
  }
});
test('payment retry reuses the same provider session and rejects expired or unowned orders', async () => {
  const placed = await customer.post('/api/orders').send(orderBody('TEST-RED-M'));
  assert.equal(placed.status, 201);
  const order = await Order.findById(placed.body.order._id);
  order.paymentMethod = 'stripe';
  order.payment = {
    provider: 'stripe',
    expiresAt: new Date(Date.now() + 20 * 60000)
  };
  await order.save();
  const originalFetch = globalThis.fetch;
  let previousKey;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions');
    if (previousKey) assert.equal(options.headers['Idempotency-Key'], previousKey);
    previousKey = options.headers['Idempotency-Key'];
    return new Response(JSON.stringify({
      id: 'cs_retry_mock',
      url: 'https://checkout.stripe.com/mock-only',
      expires_at: Math.floor(Date.now() / 1000) + 1200
    }), {
      status: 200
    });
  };
  try {
    assert.equal((await customer.post('/api/orders/' + order._id + '/retry')).status, 200);
    assert.equal((await customer.post('/api/orders/' + order._id + '/retry')).status, 200);
    assert.equal((await request(app).post('/api/orders/' + order._id + '/retry')).status, 401);
    await Order.updateOne({
      _id: order._id
    }, {
      $set: {
        'payment.expiresAt': new Date(Date.now() - 60000)
      }
    });
    assert.equal((await customer.post('/api/orders/' + order._id + '/retry')).status, 400);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
test('returned-item refunds reserve only the item amount and cumulative refunds cannot exceed payment', async () => {
  const body = orderBody('TEST-RED-M');
  body.items.push({
    product: product._id,
    size: 'M',
    variantSku: 'TEST-BLUE-M',
    quantity: 1
  });
  const created = await customer.post('/api/orders').send(body);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const order = created.body.order;
  for (const status of ['Shipped', 'Delivered']) assert.equal((await admin.put('/api/admin/orders/' + order._id).send({
    status
  })).status, 200);
  const requested = await customer.post('/api/account/returns').send({
    order: order._id,
    itemIndex: 0,
    quantity: 1,
    type: 'return',
    reason: 'The first item did not fit as expected'
  });
  assert.equal(requested.status, 201);
  for (const status of ['Approved', 'Received', 'Quality Passed']) assert.equal((await admin.put('/api/admin/returns/' + requested.body._id).send({
    status
  })).status, 200);
  const response = await admin.post('/api/admin/returns/' + requested.body._id + '/refund').send({
    reference: 'TEST-MANUAL-TRANSFER-001'
  });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.amount, 1200);
  const partial = await Order.findById(order._id);
  assert.equal(partial.refundedAmount, 1200);
  assert.equal(partial.paymentStatus, 'paid');
  assert.equal((await ReturnRequest.findById(requested.body._id)).status, 'Refunded');
  assert.equal((await admin.post('/api/admin/returns/' + requested.body._id + '/refund').send({
    reference: 'TEST-MANUAL-TRANSFER-001'
  })).status, 200);
  assert.equal((await Order.findById(order._id)).refundedAmount, 1200);
  const remaining = await admin.post('/api/admin/refunds/manual').send({
    order: order._id,
    reference: 'TEST-MANUAL-BALANCE-002',
    reason: 'Remaining balance transferred to customer'
  });
  assert.equal(remaining.status, 200);
  assert.equal(remaining.body.amount, 1500);
  const complete = await Order.findById(order._id);
  assert.equal(complete.refundedAmount, 2700);
  assert.equal(complete.refundReserved, 2700);
  assert.equal(complete.paymentStatus, 'refunded');
});
test('price filters consider variant prices and malformed inputs remain validated', async () => {
  const result = await request(app).get('/api/products?brand=Studio%20Test&min=1400&max=1600&sort=price-asc');
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.products[0].slug, product.slug);
  assert.equal((await request(app).get('/api/products?min=NaN')).status, 400);
});
test('mobile verification requires configured Twilio Verify and only trusts approved provider checks', async () => {
  assert.equal((await customer.post('/api/auth/mobile/verification')).status, 503);
  const originalFetch = globalThis.fetch;
  process.env.TWILIO_ACCOUNT_SID = 'AC' + 'a'.repeat(32);
  process.env.TWILIO_AUTH_TOKEN = 'test-only';
  process.env.TWILIO_VERIFY_SERVICE_SID = 'VA' + 'b'.repeat(32);
  let approved = false;
  globalThis.fetch = async (url, options) => {
    assert.ok(url.startsWith('https://verify.twilio.com/v2/Services/VA'));
    assert.equal(options.body.get('To'), '+919876543210');
    if (url.endsWith('/Verifications')) assert.equal(options.body.get('Channel'), 'sms');
    return new Response(JSON.stringify({
      status: approved ? 'approved' : 'pending'
    }), {
      status: 200
    });
  };
  try {
    assert.equal((await customer.post('/api/auth/mobile/verification')).status, 200);
    assert.equal((await customer.post('/api/auth/verify-mobile').send({
      code: '123456'
    })).status, 400);
    approved = true;
    const response = await customer.post('/api/auth/verify-mobile').send({
      code: '123456'
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.phoneVerified, true);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_VERIFY_SERVICE_SID;
  }
});
test('cancelled checkout IDs cannot produce a false order confirmation and invalid calendar dates are rejected', async () => {
  const p = (await Product.findById(product._id)).variants.find(v => v.sku === 'TEST-RED-M');
  if (p.stock < 1) await admin.post('/api/admin/inventory').send({
    product: product._id,
    sku: p.sku,
    delta: 1,
    reason: 'Test checkout replenishment'
  });
  const body = orderBody('TEST-RED-M'),
    first = await customer.post('/api/orders').send(body);
  assert.equal(first.status, 201);
  assert.equal((await customer.post('/api/orders/' + first.body.order._id + '/cancel')).status, 200);
  assert.equal((await customer.post('/api/orders').send(body)).status, 409);
  const {
    rentalPeriod
  } = await import('../../src/modules/orders/orders.service.js');
  assert.throws(() => rentalPeriod('2028-02-30', '2028-03-04', {
    minDays: 1,
    maxDays: 20
  }));
});
test('guest order access uses single-use emailed tokens without revealing order existence', async () => {
  const guestUser = await User.findOne({
      guest: true,
      contactEmail: 'sagar@example.com'
    }),
    order = await Order.findOne({
      user: guestUser._id
    });
  const originalFetch = globalThis.fetch,
    mail = [];
  process.env.RESEND_API_KEY = 'test-only';
  process.env.MAIL_FROM = 'test@example.com';
  globalThis.fetch = async (url, options) => {
    mail.push(JSON.parse(options.body));
    return new Response(JSON.stringify({
      id: 'mail-test'
    }), {
      status: 200
    });
  };
  try {
    const known = await request(app).post('/api/auth/guest-access/request').send({
      email: 'sagar@example.com',
      number: order.number
    });
    assert.equal(known.status, 200);
    const unknown = await request(app).post('/api/auth/guest-access/request').send({
      email: 'unknown@example.com',
      number: order.number
    });
    assert.deepEqual(unknown.body, known.body);
    assert.equal(mail.length, 1);
    const token = mail[0].text.match(/token=([a-f0-9]{64})/)[1],
      guest = request.agent(app);
    const opened = await guest.post('/api/auth/guest-access').send({
      token
    });
    assert.equal(opened.status, 200);
    assert.equal(opened.body.id, String(guestUser._id));
    assert.equal((await guest.get('/api/orders/' + order._id)).status, 200);
    assert.equal((await guest.post('/api/auth/guest-access').send({
      token
    })).status, 400);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.RESEND_API_KEY;
    delete process.env.MAIL_FROM;
  }
});
test('managed storefront content is persisted, validated and unsafe navigation paths are rejected', async () => {
  const original = (await admin.get('/api/admin/settings')).body.site;
  const updated = structuredClone(original);
  updated.experience.home.bestsellersTitle = 'A managed collection';
  const saved = await admin.put('/api/admin/settings').send(updated);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await request(app).get('/api/site')).body.experience.home.bestsellersTitle, 'A managed collection');
  updated.experience.footer.groups[0].links[0].to = '//malicious.example';
  assert.equal((await admin.put('/api/admin/settings').send(updated)).status, 400);
  await admin.put('/api/admin/settings').send(original);
});

test('variant color, size and price filters match one variant and generated SKUs stay valid for long slugs',async()=>{
 const blue=await request(app).get('/api/products?brand=Studio%20Test&color=Blue&size=M&min=1400&max=1600');assert.equal(blue.status,200);assert.equal(blue.body.products.length,1);
 assert.equal((await request(app).get('/api/products?brand=Studio%20Test&color=Red&min=1400')).body.total,0);
 const facets=(await request(app).get('/api/catalog/facets')).body;assert.ok(facets.colors.some(c=>c.name==='Blue'));
 const original=(await admin.get('/api/admin/products')).body.find(p=>p._id===product._id),{_id,__v,...body}=original;
 const created=await admin.post('/api/admin/products').send({...body,name:'Long slug product',brand:'Long SKU test',slug:'a'.repeat(140),variants:[{size:'Age 12 / Tall',color:'Ocean Blue',stock:3}]});assert.equal(created.status,201,JSON.stringify(created.body));assert.match(created.body.variants[0].sku,/^[A-Za-z0-9_-]{1,100}$/);
});
test('completed refund recovery finishes cancellation after an interrupted local side effect',async()=>{
 await admin.post('/api/admin/inventory').send({product:product._id,sku:'TEST-RED-M',delta:2,reason:'Recovery test stock'});
 const placed=await customer.post('/api/orders').send(orderBody('TEST-RED-M'));assert.equal(placed.status,201);const order=await Order.findById(placed.body.order._id);order.paymentMethod='stripe';order.paymentStatus='refunded';order.refundedAmount=order.total;order.refundReserved=order.total;order.payment.paymentId='pi_recovery_test';await order.save();
 const {Refund}=await import('../../src/modules/operations/operations.model.js');await Refund.create({key:'order-'+order._id,order:order._id,requestedBy:customerId,amount:order.total,provider:'stripe',reference:'re_confirmed',status:'succeeded',reserved:true,applied:true});
 const stock=(await Product.findById(product._id)).variants.find(v=>v.sku==='TEST-RED-M').stock;
 const result=await admin.post('/api/admin/refunds').send({order:String(order._id),reason:'Finish interrupted local cancellation'});assert.equal(result.status,200);assert.equal((await Order.findById(order._id)).status,'Cancelled');assert.equal((await Product.findById(product._id)).variants.find(v=>v.sku==='TEST-RED-M').stock,stock+1);
 await admin.post('/api/admin/refunds').send({order:String(order._id),reason:'Finish interrupted local cancellation'});assert.equal((await Product.findById(product._id)).variants.find(v=>v.sku==='TEST-RED-M').stock,stock+1);
});

test('refund confirmations reject wrong amounts and retry the same idempotent record safely',async()=>{
 const placed=await customer.post('/api/orders').send(orderBody('TEST-RED-M'));assert.equal(placed.status,201);const order=await Order.findById(placed.body.order._id);order.paymentMethod='stripe';order.paymentStatus='paid';order.payment.paymentId='pi_amount_guard';await order.save();
 const originalFetch=globalThis.fetch;process.env.ENABLE_PROVIDER_REFUNDS='true';let wrong=true,key;
 globalThis.fetch=async(url,options)=>{assert.equal(url,'https://api.stripe.com/v1/refunds');if(key)assert.equal(options.headers['Idempotency-Key'],key);key=options.headers['Idempotency-Key'];return new Response(JSON.stringify({id:'re_amount_guard',amount:order.total*100+(wrong?1:0),currency:'inr',payment_intent:'pi_amount_guard',status:'succeeded'}),{status:200});};
 try{const payload={order:String(order._id),reason:'Validate captured payment amount before refund'};assert.equal((await admin.post('/api/admin/refunds').send(payload)).status,502);assert.equal((await Order.findById(order._id)).paymentStatus,'paid');wrong=false;const result=await admin.post('/api/admin/refunds').send(payload);assert.equal(result.status,200,JSON.stringify(result.body));assert.equal((await Order.findById(order._id)).refundedAmount,order.total);}finally{globalThis.fetch=originalFetch;delete process.env.ENABLE_PROVIDER_REFUNDS;}
});
test('stale processing refunds resume with their original record and unknown old attempts require reconciliation',async()=>{
 await admin.post('/api/admin/inventory').send({product:product._id,sku:'TEST-RED-M',delta:2,reason:'Stale refund test stock'});
 const {Refund}=await import('../../src/modules/operations/operations.model.js'),originalFetch=globalThis.fetch;process.env.ENABLE_PROVIDER_REFUNDS='true';let calls=0;
 globalThis.fetch=async(url,options)=>{calls++;const orderId=options.headers['Idempotency-Key'].slice(7),record=await Refund.findById(orderId),order=await Order.findById(record.order);return new Response(JSON.stringify({id:'re_stale_recovered',amount:record.amount*100,currency:'inr',payment_intent:order.payment.paymentId,status:'succeeded'}),{status:200});};
 try{for(const hours of [2/60,13]){const placed=await customer.post('/api/orders').send(orderBody('TEST-RED-M'));assert.equal(placed.status,201);const order=await Order.findById(placed.body.order._id);order.paymentMethod='stripe';order.paymentStatus='paid';order.payment.paymentId='pi_stale_'+hours;order.refundReserved=order.total;await order.save();const record=await Refund.create({key:'order-'+order._id,order:order._id,amount:order.total,reason:'Recover an interrupted refund request',provider:'stripe',status:'processing',reserved:true,providerAttemptedAt:new Date(Date.now()-hours*3600000)});await Refund.collection.updateOne({_id:record._id},{$set:{updatedAt:new Date(Date.now()-120000)}});const result=await admin.post('/api/admin/refunds').send({order:String(order._id),reason:'Recover an interrupted refund request'});assert.equal(result.status,hours<1?200:409,JSON.stringify(result.body));}assert.equal(calls,1);}finally{globalThis.fetch=originalFetch;delete process.env.ENABLE_PROVIDER_REFUNDS;}
});

test('staff dependency reads do not grant product writes or unrelated customer orders',async()=>{
 const person=await User.findOne({email:'staff@example.com'});await admin.put('/api/admin/staff/'+person._id).send({disabled:false,permissions:['inventory']});
 const inventory=request.agent(app);assert.equal((await inventory.post('/api/auth/login').send({email:'staff@example.com',password:'StaffPassword123!'})).status,200);assert.equal((await inventory.get('/api/admin/products')).status,200);assert.equal((await inventory.get('/api/admin/inventory')).status,200);assert.equal((await inventory.post('/api/admin/products').send({})).status,403);assert.equal((await inventory.get('/api/admin/orders')).status,403);
});
